import { requireConversation } from "../../services/access.js";
import * as conversations from "../../services/conversation.service.js";
import * as groups from "../../services/group.service.js";
import { sendAnnouncement } from "../../services/message.service.js";
import { setViewing } from "../../services/presence.service.js";
import { LIMITS, on } from "../handle.js";

export default function conversationHandlers(socket) {
  const { userId } = socket.data;
  const chat = (name, handler) =>
    on(socket, name, "conversation:error", handler);
  const group = (name, handler, limit) =>
    on(socket, name, "group:error", handler, limit);

  // "Join" means the chat is open on screen: no notifications for it.
  chat("conversation:join", async ({ conversationId }) => {
    await requireConversation(conversationId, userId);
    setViewing(userId, socket.id, conversationId, true);
  });
  chat("conversation:leave", async ({ conversationId }) => {
    setViewing(userId, socket.id, conversationId, false);
  });

  chat("conversation:mute", async ({ conversationId }) => ({
    conversation: await conversations.setMuted(userId, conversationId, true),
  }));
  chat("conversation:unmute", async ({ conversationId }) => ({
    conversation: await conversations.setMuted(userId, conversationId, false),
  }));
  chat("conversation:archive", async ({ conversationId }) => ({
    conversation: await conversations.setArchived(userId, conversationId, true),
  }));
  chat("conversation:unarchive", async ({ conversationId }) => ({
    conversation: await conversations.setArchived(userId, conversationId, false),
  }));
  chat("conversation:clear", async ({ conversationId }) => {
    await conversations.clearConversation(userId, conversationId);
  });
  chat("conversation:delete", async ({ conversationId }) => {
    await conversations.deleteConversation(userId, conversationId);
  });

  group("group:create", async (data) => ({
    conversation: await groups.createGroup(userId, data),
  }));
  group("group:join", async ({ inviteCode }) => ({
    conversation: await groups.joinByInvite(userId, inviteCode),
  }));
  group("group:leave", async ({ conversationId }) => {
    await groups.removeMember(userId, conversationId, userId);
  });
  group("group:update", async ({ conversationId, name, description }) => ({
    conversation: await groups.updateGroup(userId, conversationId, {
      name,
      description,
    }),
  }));
  group("group:delete", async ({ conversationId }) => {
    await groups.deleteGroup(userId, conversationId);
  });
  group("group:add-member", async ({ conversationId, userIds }) => ({
    conversation: await groups.addMembers(userId, conversationId, userIds),
  }));
  group("group:remove-member", async ({ conversationId, userId: memberId }) => {
    await groups.removeMember(userId, conversationId, String(memberId));
  });
  group("group:admin-promote", async ({ conversationId, userId: memberId }) => ({
    conversation: await groups.promoteAdmin(
      userId,
      conversationId,
      String(memberId),
    ),
  }));
  group("group:admin-demote", async ({ conversationId, userId: memberId }) => ({
    conversation: await groups.demoteAdmin(
      userId,
      conversationId,
      String(memberId),
    ),
  }));
  group("group:invite-link", async ({ conversationId, reset }) => ({
    inviteCode: await groups.inviteCode(userId, conversationId, { reset }),
  }));
  group(
    "group:announcement",
    async (data) => ({ message: await sendAnnouncement(userId, data) }),
    LIMITS.send,
  );
}
