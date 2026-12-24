// Presence, notifications and catching up after being away.
import * as conversations from "../../services/conversation.service.js";
import * as messages from "../../services/message.service.js";
import * as notifications from "../../services/notification.service.js";
import * as presence from "../../services/presence.service.js";
import { on } from "../handle.js";

export default function accountHandlers(socket) {
  const { userId } = socket.data;
  const event = (name, handler) => on(socket, name, "chat:error", handler);

  event("user:status-update", async (data) => ({
    status: await presence.setStatus(userId, data),
  }));
  event("user:last-seen", async ({ userId: target }) =>
    presence.lastSeenOf(userId, String(target)),
  );
  event("user:online-users", async () => ({
    users: await presence.onlineContacts(userId),
  }));

  event("notification:read", async ({ id }) =>
    notifications.readNotification(userId, id),
  );
  event("notification:read-all", async () =>
    notifications.readAllNotifications(userId),
  );
  event("notification:delete", async ({ id }) =>
    notifications.deleteNotification(userId, id),
  );

  event("sync:conversations", async () => ({
    conversations: await conversations.listConversations(userId),
  }));
  event("sync:messages", async ({ conversationId, since }) => ({
    messages: await messages.syncMessages(userId, conversationId, since),
  }));
  event("sync:unread-count", async () => conversations.unreadOverview(userId));
  event("sync:message-status", async ({ messageIds }) => ({
    statuses: await messages.messageStatus(userId, messageIds),
  }));
  event("sync:group-members", async ({ conversationId }) =>
    conversations.groupMembers(userId, conversationId),
  );

  // Sent by the app after a dropped connection comes back.
  event("socket:reconnect", async () => {
    await messages.markDelivered(userId);
    const at = new Date();
    socket.emit("socket:reconnect", { at });
    return { at, ...(await conversations.unreadOverview(userId)) };
  });
}
