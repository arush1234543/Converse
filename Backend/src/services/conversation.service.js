// Chats themselves: listing them, opening them, and each person's own choices
// (mute, archive, clear, delete).
import Conversation from "../models/Conversation.model.js";
import Message from "../models/Message.model.js";
import User from "../models/User.model.js";
import {
  isAdmin,
  isVisibleTo,
  requireConversation,
  visibleFilter,
} from "./access.js";
import { CONVERSATION_POPULATE, MESSAGE_POPULATE } from "./populate.js";
import { emitUnread, unreadCounts } from "./message.service.js";
import {
  forgetConversation,
  readConversationNotifications,
} from "./notification.service.js";
import { emitToUsers } from "../socket/emitter.js";
import { HttpError } from "../utils/http.js";
import {
  publicUser,
  serializeConversation,
  serializeMessage,
  toId,
} from "../utils/serialize.js";

// A conversation as one member sees it.
export function viewFor(doc, userId) {
  const has = (list) => list.some((id) => toId(id) === userId);
  const view = {
    ...serializeConversation(doc),
    muted: has(doc.mutedBy),
    archived: has(doc.archivedBy),
    inviteCode:
      doc.type === "group" && isAdmin(doc, userId)
        ? (doc.inviteCode ?? null)
        : null,
  };
  if (doc.lastMessage && !isVisibleTo(doc.lastMessage, doc, userId)) {
    view.lastMessage = null;
  }
  return view;
}

export const loadConversation = (conversationId) =>
  Conversation.findById(conversationId).populate(CONVERSATION_POPULATE);

// Sends the latest state of a conversation to (some of) its members.
export async function broadcastConversation(
  conversationId,
  event = "conversation:updated",
  { only } = {},
) {
  const doc = await loadConversation(conversationId);
  if (!doc) return;
  for (const userId of only ?? doc.participants.map(toId)) {
    const conversation = viewFor(doc, userId);
    // Hidden from this person: let their app keep what it already shows.
    if (!conversation.lastMessage && doc.lastMessage) {
      delete conversation.lastMessage;
    }
    emitToUsers([userId], event, { conversation });
  }
}

async function latestVisible(doc, userId) {
  const message = await Message.findOne(visibleFilter(doc, userId))
    .sort({ createdAt: -1, _id: -1 })
    .populate(MESSAGE_POPULATE);
  return message ? serializeMessage(message) : null;
}

async function fullView(doc, userId, unreadCount) {
  const view = viewFor(doc, userId);
  if (!view.lastMessage && doc.lastMessage) {
    view.lastMessage = await latestVisible(doc, userId);
  }
  return { ...view, unreadCount };
}

export async function getConversation(userId, conversationId) {
  const { _id } = await requireConversation(conversationId, userId);
  const doc = await loadConversation(_id);
  const unread = await unreadCounts([doc], userId);
  return fullView(doc, userId, unread.get(toId(doc)) ?? 0);
}

export async function listConversations(userId) {
  const docs = await Conversation.find({
    participants: userId,
    hiddenFor: { $ne: userId },
    // An empty direct chat only shows for the person who opened it.
    $or: [
      { type: { $ne: "direct" } },
      { lastMessage: { $ne: null } },
      { createdBy: userId },
    ],
  })
    .sort({ updatedAt: -1 })
    .limit(200)
    .populate(CONVERSATION_POPULATE);

  const unread = await unreadCounts(docs, userId);
  const views = await Promise.all(
    docs.map((doc) => fullView(doc, userId, unread.get(toId(doc)) ?? 0)),
  );
  const activity = (c) =>
    new Date(c.lastMessage?.createdAt ?? c.createdAt).getTime();
  return views.sort((a, b) => activity(b) - activity(a));
}

export async function createDirect(userId, otherId) {
  if (typeof otherId !== "string" || otherId === userId) {
    throw new HttpError(400, "Choose someone else to chat with.");
  }
  const other = await User.exists({
    _id: /^[a-f\d]{24}$/i.test(otherId) ? otherId : null,
    isEmailVerified: true,
  });
  if (!other) throw new HttpError(404, "User not found.");

  // Unique per pair of people, so there is only ever one direct chat.
  const directKey = [userId, otherId].sort().join(":");
  let conversation = await Conversation.findOne({ directKey });

  if (!conversation) {
    try {
      conversation = await Conversation.create({
        type: "direct",
        participants: [userId, otherId],
        createdBy: userId,
        directKey,
      });
    } catch (error) {
      if (error.code !== 11000) throw error;
      conversation = await Conversation.findOne({ directKey });
    }
  }
  await Conversation.updateOne(
    { _id: conversation._id },
    { $pull: { hiddenFor: userId } },
    { timestamps: false },
  );

  return getConversation(userId, toId(conversation));
}

/* ----------------------------- assistant ------------------------------ */

export const AI_CHAT_TITLE = "Converse AI";

export async function createAiChat(userId) {
  // An unused chat is reused rather than piling up empty ones.
  const conversation =
    (await Conversation.findOne({
      type: "ai",
      participants: userId,
      lastMessage: null,
    })) ??
    (await Conversation.create({
      type: "ai",
      name: AI_CHAT_TITLE,
      participants: [userId],
      createdBy: userId,
    }));
  await broadcastConversation(conversation._id, "conversation:created");
  return getConversation(userId, toId(conversation));
}

export async function renameAiChat(userId, conversationId, name) {
  const conversation = await requireConversation(conversationId, userId);
  const title = typeof name === "string" ? name.trim() : "";
  if (conversation.type !== "ai") {
    throw new HttpError(400, "Only assistant chats can be renamed here.");
  }
  if (!title || title.length > 80) {
    throw new HttpError(400, "Name must be 1–80 characters.");
  }
  await Conversation.updateOne({ _id: conversation._id }, { name: title });
  await broadcastConversation(conversation._id);
  return getConversation(userId, conversationId);
}

/* --------------------------- personal choices ------------------------- */

async function setFlag(userId, conversationId, field, on, event) {
  const conversation = await requireConversation(conversationId, userId);
  await Conversation.updateOne(
    { _id: conversation._id },
    on ? { $addToSet: { [field]: userId } } : { $pull: { [field]: userId } },
    { timestamps: false },
  );
  emitToUsers([userId], event, { conversationId });
  await broadcastConversation(conversation._id, "conversation:updated", {
    only: [userId],
  });
  return getConversation(userId, conversationId);
}

export const setMuted = (userId, id, muted) =>
  setFlag(
    userId,
    id,
    "mutedBy",
    muted,
    muted ? "conversation:mute" : "conversation:unmute",
  );

export const setArchived = (userId, id, archived) =>
  setFlag(
    userId,
    id,
    "archivedBy",
    archived,
    archived ? "conversation:archive" : "conversation:unarchive",
  );

async function forgetHistory(userId, conversation, extra = {}) {
  const at = new Date();
  await Conversation.updateOne(
    { _id: conversation._id },
    { $set: { [`clearedAt.${userId}`]: at }, ...extra },
    { timestamps: false },
  );
  await readConversationNotifications(userId, conversation._id);
  return at;
}

export async function clearConversation(userId, conversationId) {
  const conversation = await requireConversation(conversationId, userId);
  const at = await forgetHistory(userId, conversation);
  emitToUsers([userId], "conversation:cleared", { conversationId, at });
  await emitUnread(await Conversation.findById(conversation._id), [userId]);
}

export async function deleteConversation(userId, conversationId) {
  const conversation = await requireConversation(conversationId, userId);
  if (conversation.type === "group") {
    throw new HttpError(400, "Leave the group to remove it from your list.");
  }
  if (conversation.type === "ai") {
    await Message.deleteMany({ conversation: conversation._id });
    await conversation.deleteOne();
    await forgetConversation(conversation._id);
  } else {
    await forgetHistory(userId, conversation, {
      $addToSet: { hiddenFor: userId },
    });
  }
  emitToUsers([userId], "conversation:deleted", { conversationId });
}

/* -------------------------------- sync -------------------------------- */

export async function unreadOverview(userId) {
  const docs = await Conversation.find({
    participants: userId,
    hiddenFor: { $ne: userId },
  }).select("clearedAt");
  const counts = await unreadCounts(docs, userId);
  return {
    counts: Object.fromEntries(counts),
    total: [...counts.values()].reduce((sum, n) => sum + n, 0),
  };
}

export async function groupMembers(userId, conversationId) {
  const { _id } = await requireConversation(conversationId, userId);
  const doc = await loadConversation(_id);
  return {
    conversationId,
    participants: doc.participants.map(publicUser),
    admins: doc.admins.map(toId),
  };
}
