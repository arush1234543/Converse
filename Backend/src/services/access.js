// Who may see and do what. Every chat service goes through these.
import mongoose from "mongoose";

import Conversation from "../models/Conversation.model.js";
import Message from "../models/Message.model.js";
import User from "../models/User.model.js";
import { moderateContent } from "./moderation.service.js";
import { HttpError } from "../utils/http.js";
import { toId } from "../utils/serialize.js";

export const isId = (value) =>
  typeof value === "string" && mongoose.isObjectIdOrHexString(value);

export const assertId = (value, what) => {
  if (!isId(value)) throw new HttpError(404, `${what} not found.`);
};

export const participantIds = (conversation) =>
  conversation.participants.map(toId);

export const isAdmin = (conversation, userId) =>
  conversation.admins.some((id) => toId(id) === userId);

export async function requireConversation(conversationId, userId) {
  assertId(conversationId, "Conversation");
  const conversation = await Conversation.findOne({
    _id: conversationId,
    participants: userId,
  });
  // 404 rather than 403, so outsiders can't probe which chats exist.
  if (!conversation) throw new HttpError(404, "Conversation not found.");
  return conversation;
}

export async function requireGroup(conversationId, userId) {
  const conversation = await requireConversation(conversationId, userId);
  if (conversation.type !== "group") {
    throw new HttpError(400, "This only applies to group chats.");
  }
  return conversation;
}

export async function requireGroupAdmin(conversationId, userId) {
  const conversation = await requireGroup(conversationId, userId);
  if (!isAdmin(conversation, userId)) {
    throw new HttpError(403, "Only group admins can do that.");
  }
  return conversation;
}

export const clearedAt = (conversation, userId) =>
  conversation.clearedAt?.get(userId) ?? null;

// The messages this person still has in this conversation.
export const visibleFilter = (conversation, userId) => {
  const since = clearedAt(conversation, userId);
  return {
    conversation: conversation._id,
    deletedFor: { $ne: userId },
    ...(since && { createdAt: { $gt: since } }),
  };
};

export const isVisibleTo = (message, conversation, userId) => {
  const since = clearedAt(conversation, userId);
  return (
    !message.deletedFor?.some((id) => toId(id) === userId) &&
    !(since && message.createdAt <= since)
  );
};

export async function requireMessage(messageId, userId) {
  assertId(messageId, "Message");
  const message = await Message.findById(messageId);
  const conversation =
    message &&
    (await Conversation.findOne({
      _id: message.conversation,
      participants: userId,
    }));
  if (!conversation || !isVisibleTo(message, conversation, userId)) {
    throw new HttpError(404, "Message not found.");
  }
  return { message, conversation };
}

export async function assertAppropriate(text, type, label) {
  const result = await moderateContent(text, type);
  if (!result.success) {
    throw new HttpError(
      503,
      `We couldn't check the ${label} right now. Please try again.`,
    );
  }
  if (result.status === "inappropriate") {
    throw new HttpError(400, `That ${label} breaks the community guidelines.`);
  }
}

// Anyone can ask to have abusive messages filtered (settings.messageModeration).
// If somebody in the chat has, text is checked before it is saved.
export async function checkRecipientFilters(conversation, senderId, content) {
  if (!content) return;
  const wantsFilter = await User.exists({
    _id: { $in: conversation.participants, $ne: senderId },
    "settings.messageModeration": true,
  });
  if (!wantsFilter) return;

  const result = await moderateContent(content.slice(0, 4000), "message");
  if (!result.success) {
    throw new HttpError(503, "Couldn't check your message. Please try again.");
  }
  if (result.status === "inappropriate") {
    throw new HttpError(400, "Not sent: this chat filters abusive messages.");
  }
}

export async function displayNames(userIds) {
  const users = await User.find({ _id: { $in: userIds } }).select("displayName");
  return users.map((user) => user.displayName).join(", ");
}

// Everyone who shares a conversation with this person.
export async function contactIds(userId) {
  const ids = await Conversation.distinct("participants", {
    participants: userId,
  });
  return ids.map(String).filter((id) => id !== userId);
}
