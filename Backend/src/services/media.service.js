// Files travel over the socket in chunks and are stored in MongoDB (GridFS),
// so no extra storage service is needed.
import crypto from "crypto";
import mongoose from "mongoose";

import Message from "../models/Message.model.js";
import { requireConversation, requireMessage } from "./access.js";
import { emitToUsers } from "../socket/emitter.js";
import { HttpError } from "../utils/http.js";
import { toId } from "../utils/serialize.js";

export const CHUNK_SIZE = 256 * 1024;
export const maxUploadMb = () => Number(process.env.MAX_UPLOAD_MB) || 15;

const IDLE_MS = 60_000; // no new chunk for this long: give up
const UNSENT_MS = 10 * 60_000; // finished but never sent: delete
const uploads = new Map(); // uploadId -> upload

// Types a browser can show without running anything inside them. Everything
// else (HTML, SVG, ...) is only ever offered as a download.
const INLINE_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
  "audio/webm",
  "audio/ogg",
  "audio/mpeg",
  "audio/mp4",
  "audio/wav",
  "video/mp4",
  "video/webm",
]);

export const baseType = (mime) =>
  String(mime ?? "").split(";")[0].trim().toLowerCase().slice(0, 100) ||
  "application/octet-stream";

export const isInlineType = (mime) => INLINE_TYPES.has(baseType(mime));

const bucket = () =>
  new mongoose.mongo.GridFSBucket(mongoose.connection.db, {
    bucketName: "uploads",
  });

const cleanName = (name) =>
  String(name ?? "")
    // eslint-disable-next-line no-control-regex
    .replace(/[\\/\u0000-\u001f\u007f]/g, "")
    .trim()
    .slice(-120) || "file";

async function abandon(upload, reason) {
  if (!uploads.delete(upload.id)) return;
  clearTimeout(upload.timer);
  try {
    if (upload.fileId) await bucket().delete(upload.fileId);
    else await upload.stream.abort();
  } catch (error) {
    console.error("Upload cleanup failed:", error.message);
  }
  if (reason) {
    emitToUsers([upload.userId], "media:upload-failed", {
      uploadId: upload.id,
      conversationId: toId(upload.conversation),
      reason,
    });
  }
}

const arm = (upload, delay, reason) => {
  clearTimeout(upload.timer);
  upload.timer = setTimeout(() => abandon(upload, reason), delay);
  upload.timer.unref();
};

function requireUpload(userId, uploadId) {
  const upload = uploads.get(uploadId);
  if (!upload || upload.userId !== userId) {
    throw new HttpError(404, "Upload not found.");
  }
  return upload;
}

export async function startUpload(userId, socketId, data) {
  const { conversationId, name, mime, size } = data;
  const conversation = await requireConversation(conversationId, userId);
  if (conversation.type === "ai") {
    throw new HttpError(400, "The assistant can't read files yet.");
  }
  if (!Number.isInteger(size) || size <= 0) {
    throw new HttpError(400, "That file is empty.");
  }
  if (size > maxUploadMb() * 1024 * 1024) {
    throw new HttpError(413, `Files can be up to ${maxUploadMb()} MB.`);
  }
  // Finished-but-unsent files count too, so storage can't be filled quietly.
  const pending = [...uploads.values()].filter((u) => u.userId === userId);
  if (pending.length >= 5) {
    throw new HttpError(429, "Send or cancel your other uploads first.");
  }

  const upload = {
    id: crypto.randomUUID(),
    userId,
    socketId,
    conversation,
    name: cleanName(name),
    mime: baseType(mime),
    size,
    received: 0,
    nextIndex: 0,
    fileId: null,
  };
  upload.stream = bucket().openUploadStream(upload.name, {
    metadata: { owner: userId, mime: upload.mime },
  });
  uploads.set(upload.id, upload);
  arm(upload, IDLE_MS, "The upload stalled.");
  return upload;
}

export async function addChunk(userId, { uploadId, index, data }) {
  const upload = requireUpload(userId, uploadId);
  if (upload.fileId) throw new HttpError(400, "Upload already finished.");

  if (
    !Buffer.isBuffer(data) ||
    index !== upload.nextIndex ||
    data.length > CHUNK_SIZE ||
    upload.received + data.length > upload.size
  ) {
    await abandon(upload, "The file didn't arrive intact.");
    throw new HttpError(400, "The file didn't arrive intact. Please retry.");
  }

  // Counted before awaiting, so overlapping chunks stay in order.
  upload.nextIndex += 1;
  upload.received += data.length;
  await new Promise((resolve, reject) =>
    upload.stream.write(data, (error) => (error ? reject(error) : resolve())),
  );
  arm(upload, IDLE_MS, "The upload stalled.");
  return upload;
}

export async function finishUpload(userId, uploadId) {
  const upload = requireUpload(userId, uploadId);
  if (upload.received !== upload.size) {
    await abandon(upload, "Some of the file didn't arrive.");
    throw new HttpError(400, "Some of the file didn't arrive. Please retry.");
  }
  await new Promise((resolve, reject) =>
    upload.stream.end((error) => (error ? reject(error) : resolve())),
  );
  upload.fileId = upload.stream.id;
  arm(upload, UNSENT_MS, "The upload expired.");
  return upload;
}

export async function cancelUpload(userId, uploadId) {
  await abandon(requireUpload(userId, uploadId), null);
}

export function abortSocketUploads(socketId) {
  for (const upload of uploads.values()) {
    if (upload.socketId === socketId && !upload.fileId) abandon(upload, null);
  }
}

// Hands a finished upload over to the message that will carry it.
export function takeUpload(userId, uploadId, conversationId) {
  const upload = requireUpload(userId, uploadId);
  if (!upload.fileId) {
    throw new HttpError(400, "The upload hasn't finished.");
  }
  if (toId(upload.conversation) !== conversationId) {
    throw new HttpError(400, "That file was uploaded for another chat.");
  }
  clearTimeout(upload.timer);
  uploads.delete(upload.id);
  const { fileId, name, mime, size } = upload;
  return { fileId, name, mime, size };
}

export async function removeFileIfUnused(fileId) {
  if (await Message.exists({ "attachment.fileId": fileId, deleted: false })) {
    return;
  }
  await bucket()
    .delete(fileId)
    .catch((error) => console.error("File delete failed:", error.message));
}

async function requireAttachment(userId, messageId) {
  const { message, conversation } = await requireMessage(messageId, userId);
  if (message.deleted || !message.attachment?.fileId) {
    throw new HttpError(404, "File not found.");
  }
  return { message, conversation, file: message.attachment };
}

export async function openFile(userId, messageId) {
  const { file } = await requireAttachment(userId, messageId);
  return { file, stream: bucket().openDownloadStream(file.fileId) };
}

export async function readFile(fileId) {
  const chunks = [];
  for await (const chunk of bucket().openDownloadStream(fileId)) {
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

// Records a download and tells the sender about it.
export async function noteDownload(userId, messageId) {
  const { message, file } = await requireAttachment(userId, messageId);
  const sender = message.sender && toId(message.sender);
  if (sender && sender !== userId) {
    const { modifiedCount } = await Message.updateOne(
      { _id: message._id },
      { $addToSet: { downloadedBy: userId } },
      { timestamps: false },
    );
    if (modifiedCount) {
      emitToUsers([sender], "media:download", {
        conversationId: toId(message.conversation),
        messageId,
        userId,
      });
    }
  }
  return {
    url: `/messages/${messageId}/file`,
    name: file.name,
    mime: file.mime,
    size: file.size,
  };
}
