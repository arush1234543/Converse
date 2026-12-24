import { requireConversation, participantIds } from "../../services/access.js";
import * as media from "../../services/media.service.js";
import { sendFile } from "../../services/message.service.js";
import { transcribe } from "../../services/ai.service.js";
import { emitToUsers } from "../emitter.js";
import { LIMITS, on } from "../handle.js";

export default function mediaHandlers(socket) {
  const { userId } = socket.data;
  const event = (name, handler, limit) =>
    on(socket, name, "message:error", handler, limit);

  // Progress goes to the uploader, and tells the others something is coming.
  const progress = (upload, name) => {
    const payload = {
      uploadId: upload.id,
      conversationId: String(upload.conversation._id),
      userId,
      name: upload.name,
      received: upload.received,
      size: upload.size,
    };
    emitToUsers(participantIds(upload.conversation), name, payload);
  };

  event(
    "media:upload-start",
    async (data) => {
      const upload = await media.startUpload(userId, socket.id, data);
      progress(upload, "media:upload-progress");
      return { uploadId: upload.id, chunkSize: media.CHUNK_SIZE };
    },
    LIMITS.upload,
  );
  // Chunks are paced by their acknowledgements, so they aren't rate limited.
  event(
    "media:upload-chunk",
    async (data) => {
      const upload = await media.addChunk(userId, data);
      progress(upload, "media:upload-progress");
      return { received: upload.received };
    },
    { name: "chunk", max: 0 },
  );
  event("media:upload-complete", async ({ uploadId }) => {
    const upload = await media.finishUpload(userId, uploadId);
    progress(upload, "media:upload-complete");
  });
  // Sent by the uploader to cancel.
  event("media:upload-failed", async ({ uploadId }) => {
    await media.cancelUpload(userId, uploadId);
  });

  event(
    "media:message",
    async (data) => ({ message: await sendFile(userId, data, "media") }),
    LIMITS.send,
  );
  event("media:download", async ({ messageId }) =>
    media.noteDownload(userId, messageId),
  );

  event(
    "voice:message",
    async (data) => ({ message: await sendFile(userId, data, "voice") }),
    LIMITS.send,
  );
  const recording = (name) => async ({ conversationId }) => {
    const conversation = await requireConversation(conversationId, userId);
    emitToUsers(
      participantIds(conversation).filter((id) => id !== userId),
      name,
      { conversationId, userId },
    );
  };
  event(
    "voice:recording-start",
    recording("voice:recording-start"),
    LIMITS.typing,
  );
  event(
    "voice:recording-stop",
    recording("voice:recording-stop"),
    LIMITS.typing,
  );
  event(
    "voice:transcription",
    async ({ messageId }) => ({
      transcript: await transcribe(userId, messageId),
    }),
    LIMITS.ai,
  );
}
