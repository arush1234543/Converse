import Notification from "../models/Notification.model.js";
import { isViewing } from "./presence.service.js";
import { isId } from "./access.js";
import { emitToUsers } from "../socket/emitter.js";
import { HttpError } from "../utils/http.js";
import { PUBLIC_USER_FIELDS, publicUser, toId } from "../utils/serialize.js";

const clip = (text, max) =>
  text.length > max ? `${text.slice(0, max - 1)}…` : text;

export const serializeNotification = (n) => ({
  id: toId(n),
  type: n.type,
  title: n.title,
  message: n.message,
  conversationId: n.conversation ? toId(n.conversation) : null,
  messageId: n.messageRef ? toId(n.messageRef) : null,
  sender: n.sender?.username ? publicUser(n.sender) : null,
  count: n.count,
  isRead: n.isRead,
  createdAt: n.updatedAt,
});

const unreadTotal = (userId) =>
  Notification.countDocuments({ recipient: userId, isRead: false });

// Tells people about something, unless they muted the chat or are looking at it.
export async function notify(recipients, details) {
  const { type, title, body, sender, conversation, messageRef, ignoreMute } =
    details;

  for (const userId of recipients) {
    if (userId === sender) continue;
    if (conversation) {
      const muted = conversation.mutedBy.some((id) => toId(id) === userId);
      if (muted && !ignoreMute) continue;
      if (isViewing(userId, toId(conversation))) continue;
    }

    const fields = {
      title: clip(title, 100),
      message: clip(body || title, 300),
      sender: sender ?? null,
      messageRef: messageRef ?? null,
    };

    let doc;
    if (type === "message") {
      // One unread notification per chat, with a running count.
      doc = await Notification.findOneAndUpdate(
        {
          recipient: userId,
          conversation: conversation._id,
          type,
          isRead: false,
        },
        { $set: fields, $inc: { count: 1 } },
        { upsert: true, returnDocument: "after" },
      );
    } else {
      doc = await Notification.create({
        ...fields,
        recipient: userId,
        type,
        conversation: conversation?._id ?? null,
      });
    }

    await doc.populate("sender", PUBLIC_USER_FIELDS);
    emitToUsers([userId], "notification:new", {
      notification: serializeNotification(doc),
      unreadCount: await unreadTotal(userId),
    });
  }
}

export async function listNotifications(userId) {
  const docs = await Notification.find({ recipient: userId })
    .sort({ updatedAt: -1 })
    .limit(50)
    .populate("sender", PUBLIC_USER_FIELDS);
  return {
    notifications: docs.map(serializeNotification),
    unreadCount: await unreadTotal(userId),
  };
}

async function requireOwn(userId, id) {
  const doc =
    isId(id) && (await Notification.findOne({ _id: id, recipient: userId }));
  if (!doc) throw new HttpError(404, "Notification not found.");
  return doc;
}

export async function readNotification(userId, id) {
  const doc = await requireOwn(userId, id);
  await Notification.updateOne(
    { _id: doc._id },
    { isRead: true, readAt: new Date() },
  );
  const result = { id, unreadCount: await unreadTotal(userId) };
  emitToUsers([userId], "notification:read", result);
  return result;
}

export async function readAllNotifications(userId) {
  await Notification.updateMany(
    { recipient: userId, isRead: false },
    { isRead: true, readAt: new Date() },
  );
  emitToUsers([userId], "notification:read-all", { unreadCount: 0 });
  return { unreadCount: 0 };
}

export async function deleteNotification(userId, id) {
  const doc = await requireOwn(userId, id);
  await doc.deleteOne();
  const result = { id, unreadCount: await unreadTotal(userId) };
  emitToUsers([userId], "notification:delete", result);
  return result;
}

// Opening a chat clears what it was notifying about.
export async function readConversationNotifications(userId, conversationId) {
  const { modifiedCount } = await Notification.updateMany(
    { recipient: userId, conversation: conversationId, isRead: false },
    { isRead: true, readAt: new Date() },
  );
  if (modifiedCount) {
    emitToUsers([userId], "notification:read", {
      conversationId,
      unreadCount: await unreadTotal(userId),
    });
  }
}

// A deleted message must not live on in someone's notification list.
export const redactNotifications = (messageId) =>
  Notification.updateMany(
    { messageRef: messageId },
    { message: "This message was deleted" },
  );

export const forgetConversation = (conversationId) =>
  Notification.deleteMany({ conversation: conversationId });
