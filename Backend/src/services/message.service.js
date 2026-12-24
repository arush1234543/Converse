// Everything that happens to messages: send, read, edit, delete, react, forward,
// pin, poll, search and sync.
import crypto from "crypto";
import mongoose from "mongoose";

import Conversation from "../models/Conversation.model.js";
import Message, { REACTIONS } from "../models/Message.model.js";
import User from "../models/User.model.js";
import {
  checkRecipientFilters,
  clearedAt,
  isAdmin,
  isId,
  isVisibleTo,
  participantIds,
  requireConversation,
  requireGroupAdmin,
  requireMessage,
  visibleFilter,
} from "./access.js";
import { MESSAGE_POPULATE } from "./populate.js";
import { isConnected } from "./presence.service.js";
import {
  notify,
  readConversationNotifications,
  redactNotifications,
} from "./notification.service.js";
import { removeFileIfUnused, takeUpload } from "./media.service.js";
import { broadcastConversation } from "./conversation.service.js";
import { replyInAiChat, replyToMention } from "./ai.service.js";
import { emitToUsers } from "../socket/emitter.js";
import { HttpError } from "../utils/http.js";
import { serializeMessage, toId } from "../utils/serialize.js";
import { escapeRegex } from "../utils/validate.js";

export const MAX_MESSAGE_LENGTH = 4000; // the moderation service's limit
const PAGE_SIZE = 30;
const MAX_PINS = 5;
const TEXTUAL = ["text", "code", "link"];
const FORWARDABLE = [...TEXTUAL, "media", "voice", "announcement"];

const objectId = (value) => new mongoose.Types.ObjectId(value);
const isLink = (text) => /^https?:\/\/\S+$/i.test(text);

// One line describing a message, for lists and notifications.
export const previewOf = (message) => {
  if (message.deleted) return "This message was deleted";
  const file = message.attachment;
  switch (message.type) {
    case "media":
      return (
        message.content ||
        (file?.mime?.startsWith("image/") ? "Photo" : file?.name || "File")
      );
    case "voice":
      return "Voice message";
    case "poll":
      return `Poll: ${message.content}`;
    case "call": {
      const kind = message.call?.video ? "video" : "voice";
      return message.call?.outcome === "ended"
        ? `${kind === "video" ? "Video" : "Voice"} call`
        : `Missed ${kind} call`;
    }
    default:
      return message.content;
  }
};

/* ------------------------------- unread ------------------------------- */

export async function unreadCounts(conversations, userId) {
  if (!conversations.length) return new Map();
  const me = objectId(userId);
  const scope = [];
  const untouched = [];
  for (const conversation of conversations) {
    const since = clearedAt(conversation, userId);
    if (since) {
      scope.push({ conversation: conversation._id, createdAt: { $gt: since } });
    } else {
      untouched.push(conversation._id);
    }
  }
  if (untouched.length) scope.push({ conversation: { $in: untouched } });

  const rows = await Message.aggregate([
    {
      $match: {
        $or: scope,
        senderType: { $in: ["user", "ai"] },
        sender: { $ne: me },
        readBy: { $ne: me },
        deletedFor: { $ne: me },
        deleted: false,
      },
    },
    { $group: { _id: "$conversation", count: { $sum: 1 } } },
  ]);
  return new Map(rows.map((row) => [toId(row._id), row.count]));
}

export async function emitUnread(conversation, userIds) {
  for (const userId of userIds.filter(isConnected)) {
    const counts = await unreadCounts([conversation], userId);
    emitToUsers([userId], "conversation:unread-count", {
      conversationId: toId(conversation),
      unreadCount: counts.get(toId(conversation)) ?? 0,
    });
  }
}

/* ------------------------------ publishing ---------------------------- */

async function notifyAbout(conversation, message, recipients) {
  const sender = message.sender;
  const senderName = sender?.displayName ?? "Converse AI";
  const where = conversation.type === "group" ? conversation.name : senderName;
  const preview = previewOf(message);
  const base = {
    sender: sender ? toId(sender) : null,
    conversation,
    messageRef: message._id,
  };

  if (message.type === "announcement") {
    return notify(recipients, {
      ...base,
      type: "announcement",
      title: `Announcement in ${conversation.name}`,
      body: preview,
    });
  }
  if (message.type === "poll") {
    return notify(recipients, {
      ...base,
      type: "poll",
      title: `New poll in ${where}`,
      body: preview,
    });
  }
  if (message.type === "call") {
    if (message.call.outcome === "ended") return;
    return notify(recipients, {
      ...base,
      type: "missed_call",
      title: where,
      body: `${preview} from ${senderName}`,
      ignoreMute: true,
    });
  }

  const mentioned = recipients.filter((id) =>
    message.mentions.some((mention) => toId(mention) === id),
  );
  await notify(mentioned, {
    ...base,
    type: "mention",
    title: `${senderName} mentioned you`,
    body: preview,
    ignoreMute: true,
  });
  await notify(
    recipients.filter((id) => !mentioned.includes(id)),
    {
      ...base,
      type: "message",
      title: where,
      body:
        conversation.type === "group" ? `${senderName}: ${preview}` : preview,
    },
  );
}

const EVENT_FOR_TYPE = {
  media: "media:message",
  voice: "voice:message",
  announcement: "group:announcement",
};

// Makes a saved message real for everyone: updates the chat, pushes it to the
// members and notifies the ones who aren't looking.
export async function publish(conversation, message) {
  const first = !conversation.lastMessage;
  await Conversation.updateOne(
    { _id: conversation._id },
    { lastMessage: message._id, hiddenFor: [] },
  );
  await message.populate(MESSAGE_POPULATE);
  const payload = serializeMessage(message);
  const everyone = participantIds(conversation);
  const sender = message.sender ? toId(message.sender) : null;
  const recipients = everyone.filter((id) => id !== sender);

  // The other person hasn't been told about this chat yet.
  if (first && conversation.type === "direct") {
    await broadcastConversation(conversation._id, "conversation:created");
  }

  const event = EVENT_FOR_TYPE[message.type];
  if (event) {
    emitToUsers(everyone, event, { message: payload });
  } else {
    emitToUsers(recipients, "message:receive", { message: payload });
    if (sender) emitToUsers([sender], "message:new", { message: payload });
  }

  if (message.senderType !== "system") {
    emitUnread(conversation, recipients)
      .then(() => notifyAbout(conversation, message, recipients))
      .catch((error) => console.error("Notify failed:", error.message));
  }
  return payload;
}

// Pushes a change to an existing message.
export async function publishUpdate(message, conversation, event, extra = {}) {
  await message.populate(MESSAGE_POPULATE);
  const payload = serializeMessage(message);
  emitToUsers(participantIds(conversation), event, {
    ...extra,
    message: payload,
  });
  return payload;
}

/* ------------------------------ creating ------------------------------ */

const messageContent = (value, { optional = false } = {}) => {
  const content = typeof value === "string" ? value.trim() : "";
  if (!content && !optional) throw new HttpError(400, "Message is empty.");
  if (content.length > MAX_MESSAGE_LENGTH) {
    throw new HttpError(
      400,
      `Messages can be up to ${MAX_MESSAGE_LENGTH} characters.`,
    );
  }
  return content;
};

const assertClientId = (id) => {
  if (typeof id !== "string" || !id || id.length > 64) {
    throw new HttpError(400, "Missing message id.");
  }
};

// Retrying a message that was already saved returns the saved copy.
async function findSaved(conversation, userId, clientMessageId) {
  const saved = await Message.findOne({
    conversation: conversation._id,
    sender: userId,
    clientMessageId,
  }).populate(MESSAGE_POPULATE);
  return saved && serializeMessage(saved);
}

async function createAndPublish(conversation, userId, clientMessageId, fields) {
  let message;
  try {
    message = await Message.create({
      conversation: conversation._id,
      sender: userId,
      clientMessageId,
      readBy: [userId],
      ...fields,
    });
  } catch (error) {
    if (error.code !== 11000) throw error;
    return { payload: await findSaved(conversation, userId, clientMessageId) };
  }
  return { payload: await publish(conversation, message), message };
}

async function findMentions(conversation, content) {
  if (conversation.type !== "group") return [];
  const names = [
    ...content.matchAll(/(?:^|[^A-Za-z0-9_@])@([A-Za-z0-9_]{3,20})/g),
  ].map((match) => new RegExp(`^${match[1]}$`, "i"));
  if (!names.length) return [];
  const users = await User.find({
    _id: { $in: conversation.participants },
    username: { $in: names },
  }).select("_id");
  return users.map((user) => user._id);
}

async function replyTarget(conversation, userId, replyTo) {
  if (!replyTo) return null;
  const message =
    isId(replyTo) &&
    (await Message.findOne({
      ...visibleFilter(conversation, userId),
      _id: replyTo,
    }));
  if (!message || message.senderType === "system") {
    throw new HttpError(400, "You can't reply to that message.");
  }
  return message._id;
}

export async function sendMessage(userId, data) {
  const { conversationId, content, replyTo, clientMessageId } = data;
  const conversation = await requireConversation(conversationId, userId);
  assertClientId(clientMessageId);
  const existing = await findSaved(conversation, userId, clientMessageId);
  if (existing) return existing;

  const text = messageContent(content);
  const fields = {
    content: text,
    type: data.type === "code" ? "code" : isLink(text) ? "link" : "text",
    replyTo: await replyTarget(conversation, userId, replyTo),
    mentions: await findMentions(conversation, text),
  };
  await checkRecipientFilters(conversation, userId, text);

  const { payload, message } = await createAndPublish(
    conversation,
    userId,
    clientMessageId,
    fields,
  );

  // The assistant answers in its own chats, and wherever it's mentioned.
  if (message && conversation.type === "ai") {
    replyInAiChat(userId, conversation._id);
  } else if (message && /(^|\s)@ai\b/i.test(text)) {
    replyToMention(userId, conversation._id, message);
  }
  return payload;
}

const bounded = (value, max) =>
  Number.isFinite(value) && value > 0 && value <= max ? value : undefined;

// A message that carries an uploaded file: kind is "media" or "voice".
export async function sendFile(userId, data, kind) {
  const { conversationId, uploadId, replyTo, clientMessageId } = data;
  const conversation = await requireConversation(conversationId, userId);
  assertClientId(clientMessageId);
  const existing = await findSaved(conversation, userId, clientMessageId);
  if (existing) return existing;

  const text =
    kind === "voice" ? "" : messageContent(data.caption, { optional: true });
  const reply = await replyTarget(conversation, userId, replyTo);
  await checkRecipientFilters(conversation, userId, text);

  const file = takeUpload(userId, uploadId, conversationId);
  if (kind === "voice" && !file.mime.startsWith("audio/")) {
    await removeFileIfUnused(file.fileId);
    throw new HttpError(400, "Voice messages must be audio.");
  }

  const { payload } = await createAndPublish(
    conversation,
    userId,
    clientMessageId,
    {
      type: kind,
      content: text,
      replyTo: reply,
      mentions: await findMentions(conversation, text),
      attachment: {
        ...file,
        width: bounded(data.width, 20_000),
        height: bounded(data.height, 20_000),
        duration: bounded(data.duration, 3600),
        waveform: Array.isArray(data.waveform)
          ? data.waveform.slice(0, 64).map((v) => Math.min(Math.max(+v || 0, 0), 1))
          : undefined,
      },
    },
  );
  return payload;
}

export async function sendAnnouncement(userId, data) {
  const { conversationId, content, clientMessageId } = data;
  const conversation = await requireGroupAdmin(conversationId, userId);
  assertClientId(clientMessageId);
  const existing = await findSaved(conversation, userId, clientMessageId);
  if (existing) return existing;

  const text = messageContent(content);
  await checkRecipientFilters(conversation, userId, text);
  const { payload } = await createAndPublish(
    conversation,
    userId,
    clientMessageId,
    { type: "announcement", content: text },
  );
  return payload;
}

// "Asha added Ravi"
export async function postSystemMessage(conversation, actorId, content) {
  const message = await Message.create({
    conversation: conversation._id,
    sender: actorId,
    senderType: "system",
    type: "system",
    content,
    readBy: [actorId],
    clientMessageId: crypto.randomUUID(),
  });
  return publish(conversation, message);
}

export async function postAiMessage(conversation, content, replyTo = null) {
  const message = await Message.create({
    conversation: conversation._id,
    senderType: "ai",
    content: content.slice(0, 10_000),
    replyTo,
    clientMessageId: crypto.randomUUID(),
  });
  return publish(conversation, message);
}

export async function postCallMessage(conversation, call) {
  const { initiator, attended, video, outcome, duration } = call;
  const message = await Message.create({
    conversation: conversation._id,
    sender: initiator,
    type: "call",
    call: { video, outcome, duration },
    readBy: attended,
    deliveredTo: attended.filter((id) => id !== initiator),
    clientMessageId: crypto.randomUUID(),
  });
  return publish(conversation, message);
}

/* ------------------------------- reading ------------------------------ */

const before = (message) => ({
  $or: [
    { createdAt: { $lt: message.createdAt } },
    { createdAt: message.createdAt, _id: { $lt: message._id } },
  ],
});

export async function listMessages(userId, conversationId, query) {
  const conversation = await requireConversation(conversationId, userId);
  const size = Math.min(Math.max(Number(query.limit) || PAGE_SIZE, 1), 100);
  const visible = visibleFilter(conversation, userId);

  const find = async (messageId) => {
    const found =
      isId(messageId) &&
      (await Message.findOne({ ...visible, _id: messageId }));
    if (!found) throw new HttpError(404, "Message not found.");
    return found;
  };

  // Jumping to an old message: everything from just before it until now.
  if (query.from) {
    const target = await find(query.from);
    const earlier = await Message.find({ ...visible, $and: [before(target)] })
      .sort({ createdAt: -1, _id: -1 })
      .limit(15);
    const start = earlier.at(-1) ?? target;
    const docs = await Message.find({
      ...visible,
      $and: [{ createdAt: { $gte: start.createdAt } }],
    })
      .sort({ createdAt: -1, _id: -1 })
      .limit(500)
      .populate(MESSAGE_POPULATE);
    const hasMore = await Message.exists({ ...visible, $and: [before(start)] });
    return {
      messages: docs.reverse().map(serializeMessage),
      hasMore: Boolean(hasMore),
    };
  }

  const filter = query.before
    ? { ...visible, $and: [before(await find(query.before))] }
    : visible;
  const docs = await Message.find(filter)
    .sort({ createdAt: -1, _id: -1 })
    .limit(size + 1)
    .populate(MESSAGE_POPULATE);

  return {
    messages: docs.slice(0, size).reverse().map(serializeMessage),
    hasMore: docs.length > size,
  };
}

export async function markRead(userId, conversationId) {
  const conversation = await requireConversation(conversationId, userId);
  const upTo = new Date();
  const { modifiedCount } = await Message.updateMany(
    {
      conversation: conversation._id,
      sender: { $ne: userId },
      readBy: { $ne: userId },
      createdAt: { $lte: upTo },
    },
    { $addToSet: { readBy: userId, deliveredTo: userId } },
    { timestamps: false },
  );

  if (modifiedCount) {
    const conversationKey = toId(conversation);
    emitToUsers(participantIds(conversation), "message:read-receipt", {
      conversationId: conversationKey,
      userId,
      upTo,
    });
    emitToUsers([userId], "conversation:unread-count", {
      conversationId: conversationKey,
      unreadCount: 0,
    });
  }
  await readConversationNotifications(userId, conversation._id);
}

// Without a conversation id, covers everything that arrived while offline.
export async function markDelivered(userId, conversationId) {
  const conversations = conversationId
    ? [await requireConversation(conversationId, userId)]
    : await Conversation.find({ participants: userId }).select("participants");
  if (!conversations.length) return;

  const filter = {
    conversation: { $in: conversations.map((c) => c._id) },
    senderType: { $in: ["user", "ai"] },
    sender: { $ne: userId },
    deliveredTo: { $ne: userId },
  };
  const pending = (await Message.distinct("conversation", filter)).map(toId);
  if (!pending.length) return;

  const upTo = new Date();
  await Message.updateMany(
    { ...filter, createdAt: { $lte: upTo } },
    { $addToSet: { deliveredTo: userId } },
    { timestamps: false },
  );
  for (const conversation of conversations) {
    if (!pending.includes(toId(conversation))) continue;
    emitToUsers(
      participantIds(conversation).filter((id) => id !== userId),
      "message:delivered",
      { conversationId: toId(conversation), userId, upTo },
    );
  }
}

/* ------------------------------ changing ------------------------------ */

export async function editMessage(userId, messageId, content) {
  const { message, conversation } = await requireMessage(messageId, userId);
  if (message.senderType !== "user" || toId(message.sender) !== userId) {
    throw new HttpError(403, "You can only edit your own messages.");
  }
  if (message.deleted) throw new HttpError(400, "That message was deleted.");
  if (![...TEXTUAL, "media", "announcement"].includes(message.type)) {
    throw new HttpError(400, "That message can't be edited.");
  }

  const text = messageContent(content, { optional: message.type === "media" });
  if (text !== message.content) {
    await checkRecipientFilters(conversation, userId, text);
    message.content = text;
    if (message.type === "text" || message.type === "link") {
      message.type = isLink(text) ? "link" : "text";
    }
    message.mentions = await findMentions(conversation, text);
    message.edited = true;
    message.editedAt = new Date();
    await message.save();
  }
  return publishUpdate(message, conversation, "message:edited");
}

export async function deleteForEveryone(userId, messageId) {
  const { message, conversation } = await requireMessage(messageId, userId);
  const own = message.sender && toId(message.sender) === userId;
  const moderates =
    conversation.type === "group" && isAdmin(conversation, userId);
  const assistant = message.senderType === "ai" && conversation.type !== "group";

  if (
    message.senderType === "system" ||
    message.type === "call" ||
    !(own || moderates || assistant)
  ) {
    throw new HttpError(403, "You can't delete that message for everyone.");
  }

  const fileId = message.attachment?.fileId;
  // The content is removed from the database, not just hidden.
  message.set({
    deleted: true,
    content: "",
    attachment: null,
    poll: null,
    reactions: [],
    mentions: [],
    transcript: "",
    pinnedAt: null,
  });
  await message.save();
  if (fileId) await removeFileIfUnused(fileId);
  await redactNotifications(message._id);

  const payload = await publishUpdate(message, conversation, "message:deleted", {
    conversationId: toId(conversation),
    messageId,
    forEveryone: true,
  });
  await emitUnread(conversation, participantIds(conversation));
  return payload;
}

export async function deleteForMe(userId, messageId) {
  const { message, conversation } = await requireMessage(messageId, userId);
  await Message.updateOne(
    { _id: message._id },
    { $addToSet: { deletedFor: userId, readBy: userId } },
    { timestamps: false },
  );
  emitToUsers([userId], "message:deleted", {
    conversationId: toId(conversation),
    messageId,
    forEveryone: false,
  });
  await emitUnread(conversation, [userId]);
}

// One reaction per person. kind null removes it; toggle removes a repeat.
export async function setReaction(userId, messageId, kind, { toggle } = {}) {
  if (kind !== null && !REACTIONS.includes(kind)) {
    throw new HttpError(400, "Unknown reaction.");
  }
  const { message, conversation } = await requireMessage(messageId, userId);
  if (message.deleted || ["system", "call"].includes(message.type)) {
    throw new HttpError(400, "You can't react to that message.");
  }

  const previous =
    message.reactions.find((r) => toId(r.user) === userId)?.kind ?? null;
  const next = toggle && previous === kind ? null : kind;
  if (next === previous) {
    await message.populate(MESSAGE_POPULATE);
    return serializeMessage(message);
  }

  await Message.updateOne(
    { _id: message._id },
    { $pull: { reactions: { user: userId } } },
  );
  if (next) {
    await Message.updateOne(
      { _id: message._id, "reactions.user": { $ne: userId } },
      { $push: { reactions: { user: userId, kind: next } } },
    );
  }

  const fresh = await Message.findById(message._id);
  const payload = await publishUpdate(
    fresh,
    conversation,
    "message:reaction-update",
  );
  const delta = !previous
    ? "reaction:add"
    : !next
      ? "reaction:remove"
      : "reaction:update";
  emitToUsers(participantIds(conversation), delta, {
    conversationId: toId(conversation),
    messageId,
    userId,
    kind: next,
    previous,
  });

  const author = message.sender && toId(message.sender);
  if (!previous && author && author !== userId) {
    const me = await User.findById(userId).select("displayName");
    await notify([author], {
      type: "reaction",
      title: `${me.displayName} reacted to your message`,
      body: previewOf(message),
      sender: userId,
      conversation,
      messageRef: message._id,
    });
  }
  return payload;
}

export async function forwardMessage(userId, messageId, conversationIds) {
  const ids = Array.isArray(conversationIds)
    ? [...new Set(conversationIds.map(String))]
    : [];
  if (!ids.length || ids.length > 5) {
    throw new HttpError(400, "Choose 1 to 5 chats to forward to.");
  }
  const { message } = await requireMessage(messageId, userId);
  if (
    message.deleted ||
    message.senderType === "system" ||
    !FORWARDABLE.includes(message.type)
  ) {
    throw new HttpError(400, "That message can't be forwarded.");
  }

  // Check every destination before sending to any of them.
  const targets = [];
  for (const id of ids) {
    const target = await requireConversation(id, userId);
    if (target.type === "ai") {
      throw new HttpError(400, "Messages can't be forwarded to the assistant.");
    }
    await checkRecipientFilters(target, userId, message.content);
    targets.push(target);
  }

  const sent = [];
  for (const target of targets) {
    const { payload } = await createAndPublish(
      target,
      userId,
      crypto.randomUUID(),
      {
        type: message.type === "announcement" ? "text" : message.type,
        content: message.content,
        attachment: message.attachment?.toObject() ?? null,
        transcript: message.transcript,
        forwarded: true,
      },
    );
    sent.push(payload);
  }
  return sent;
}

export async function setPinned(userId, messageId, pinned) {
  const { message, conversation } = await requireMessage(messageId, userId);
  if (message.deleted || message.senderType === "system") {
    throw new HttpError(400, "That message can't be pinned.");
  }
  if (Boolean(message.pinnedAt) === pinned) return;

  if (pinned) {
    const count = await Message.countDocuments({
      conversation: conversation._id,
      pinnedAt: { $ne: null },
    });
    if (count >= MAX_PINS) {
      throw new HttpError(400, `Up to ${MAX_PINS} messages can be pinned.`);
    }
  }
  await Message.updateOne(
    { _id: message._id },
    pinned
      ? { pinnedAt: new Date(), pinnedBy: userId }
      : { pinnedAt: null, $unset: { pinnedBy: 1 } },
  );
  await publishUpdate(
    await Message.findById(message._id),
    conversation,
    pinned ? "message:pin" : "message:unpin",
    { conversationId: toId(conversation), messageId },
  );
}

export async function listPins(userId, conversationId) {
  const conversation = await requireConversation(conversationId, userId);
  const docs = await Message.find({
    ...visibleFilter(conversation, userId),
    pinnedAt: { $ne: null },
  })
    .sort({ pinnedAt: -1 })
    .populate(MESSAGE_POPULATE);
  return docs.map(serializeMessage);
}

/* -------------------------------- polls ------------------------------- */

export async function createPoll(userId, data) {
  const { conversationId, question, options, multiple, clientMessageId } = data;
  const conversation = await requireConversation(conversationId, userId);
  if (conversation.type === "ai") {
    throw new HttpError(400, "Polls are for chats with people.");
  }
  assertClientId(clientMessageId);
  const existing = await findSaved(conversation, userId, clientMessageId);
  if (existing) return existing;

  const title = typeof question === "string" ? question.trim() : "";
  if (!title || title.length > 300) {
    throw new HttpError(400, "Ask a question of up to 300 characters.");
  }
  const choices = Array.isArray(options)
    ? options.map((o) => (typeof o === "string" ? o.trim() : "")).filter(Boolean)
    : [];
  if (choices.length < 2 || choices.length > 10) {
    throw new HttpError(400, "A poll needs 2 to 10 options.");
  }
  if (choices.some((choice) => choice.length > 100)) {
    throw new HttpError(400, "Options can be up to 100 characters.");
  }
  if (new Set(choices.map((c) => c.toLowerCase())).size !== choices.length) {
    throw new HttpError(400, "Each option must be different.");
  }
  await checkRecipientFilters(
    conversation,
    userId,
    [title, ...choices].join("\n"),
  );

  const { payload } = await createAndPublish(
    conversation,
    userId,
    clientMessageId,
    {
      type: "poll",
      content: title,
      poll: {
        question: title,
        multiple: multiple === true,
        options: choices.map((text) => ({ text, votes: [] })),
      },
    },
  );
  return payload;
}

async function requirePoll(userId, messageId) {
  const found = await requireMessage(messageId, userId);
  if (!found.message.poll || found.message.deleted) {
    throw new HttpError(400, "That isn't a poll.");
  }
  return found;
}

export async function votePoll(userId, messageId, optionIds) {
  const { message, conversation } = await requirePoll(userId, messageId);
  if (message.poll.closed) throw new HttpError(400, "This poll is closed.");

  const valid = message.poll.options.map(toId);
  const chosen = Array.isArray(optionIds)
    ? [...new Set(optionIds.map(String))]
    : [];
  if (!chosen.every((id) => valid.includes(id))) {
    throw new HttpError(400, "Unknown option.");
  }
  if (!message.poll.multiple && chosen.length > 1) {
    throw new HttpError(400, "Pick one option.");
  }

  // One atomic update, so quick repeated votes can't leave two choices behind.
  const me = objectId(userId);
  await Message.collection.updateOne({ _id: message._id }, [
    {
      $set: {
        updatedAt: new Date(),
        "poll.options": {
          $map: {
            input: "$poll.options",
            as: "option",
            in: {
              $mergeObjects: [
                "$$option",
                {
                  votes: {
                    $cond: [
                      { $in: ["$$option._id", chosen.map(objectId)] },
                      { $setUnion: ["$$option.votes", [me]] },
                      { $setDifference: ["$$option.votes", [me]] },
                    ],
                  },
                },
              ],
            },
          },
        },
      },
    },
  ]);
  return publishUpdate(
    await Message.findById(message._id),
    conversation,
    "poll:updated",
  );
}

export async function closePoll(userId, messageId) {
  const { message, conversation } = await requirePoll(userId, messageId);
  const moderates =
    conversation.type === "group" && isAdmin(conversation, userId);
  if (toId(message.sender) !== userId && !moderates) {
    throw new HttpError(403, "Only the poll's creator can close it.");
  }
  if (message.poll.closed) return;

  await Message.updateOne({ _id: message._id }, { "poll.closed": true });
  emitToUsers(participantIds(conversation), "poll:close", {
    conversationId: toId(conversation),
    messageId,
  });
  await publishUpdate(
    await Message.findById(message._id),
    conversation,
    "poll:updated",
  );
}

/* ---------------------------- search & sync --------------------------- */

export async function conversationsOf(userId, conversationId) {
  if (conversationId) {
    return [await requireConversation(conversationId, userId)];
  }
  return Conversation.find({
    participants: userId,
    hiddenFor: { $ne: userId },
  }).select("participants clearedAt type name");
}

export async function findMatches(userId, conversations, patterns, limit) {
  if (!conversations.length || !patterns.length) return [];
  const docs = await Message.find({
    deleted: false,
    senderType: { $ne: "system" },
    $and: [
      { $or: conversations.map((c) => visibleFilter(c, userId)) },
      {
        $or: patterns.flatMap((pattern) => [
          { content: pattern },
          { transcript: pattern },
          { "attachment.name": pattern },
        ]),
      },
    ],
  })
    .sort({ createdAt: -1 })
    .limit(limit)
    .populate(MESSAGE_POPULATE);
  return docs.map(serializeMessage);
}

export async function searchMessages(userId, query, conversationId) {
  const text = typeof query === "string" ? query.trim() : "";
  if (text.length < 2 || text.length > 100) return [];
  return findMatches(
    userId,
    await conversationsOf(userId, conversationId),
    [new RegExp(escapeRegex(text), "i")],
    30,
  );
}

export async function syncMessages(userId, conversationId, since) {
  const conversation = await requireConversation(conversationId, userId);
  const from = new Date(since);
  if (Number.isNaN(from.getTime())) {
    throw new HttpError(400, "Missing sync time.");
  }
  const docs = await Message.find({
    ...visibleFilter(conversation, userId),
    $and: [{ updatedAt: { $gt: from } }],
  })
    .sort({ createdAt: 1 })
    .limit(200)
    .populate(MESSAGE_POPULATE);
  return docs.map(serializeMessage);
}

export async function messageStatus(userId, messageIds) {
  const ids = Array.isArray(messageIds)
    ? messageIds.filter(isId).slice(0, 100)
    : [];
  const docs = await Message.find({ _id: { $in: ids } }).select(
    "conversation readBy deliveredTo createdAt deletedFor",
  );
  const mine = await Conversation.find({
    _id: { $in: docs.map((doc) => doc.conversation) },
    participants: userId,
  });
  const byId = new Map(mine.map((c) => [toId(c), c]));

  return docs
    .filter((doc) => {
      const conversation = byId.get(toId(doc.conversation));
      return conversation && isVisibleTo(doc, conversation, userId);
    })
    .map((doc) => ({
      id: toId(doc),
      conversationId: toId(doc.conversation),
      readBy: doc.readBy.map(toId),
      deliveredTo: doc.deliveredTo.map(toId),
    }));
}
