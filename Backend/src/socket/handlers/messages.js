import Conversation from "../../models/Conversation.model.js";
import { isId } from "../../services/access.js";
import * as messages from "../../services/message.service.js";
import { emitToUsers } from "../emitter.js";
import { LIMITS, on } from "../handle.js";
import { HttpError } from "../../utils/http.js";

export default function messageHandlers(socket) {
  const { userId } = socket.data;
  const event = (name, handler, limit) =>
    on(socket, name, "message:error", handler, limit);

  event(
    "message:send",
    async (data) => ({ message: await messages.sendMessage(userId, data) }),
    LIMITS.send,
  );
  event(
    "message:reply",
    async (data) => {
      if (!data.replyTo) throw new HttpError(400, "Choose a message to reply to.");
      return { message: await messages.sendMessage(userId, data) };
    },
    LIMITS.send,
  );
  event(
    "message:forward",
    async ({ messageId, conversationIds }) => ({
      messages: await messages.forwardMessage(userId, messageId, conversationIds),
    }),
    LIMITS.send,
  );

  event("message:delivered", async ({ conversationId }) => {
    await messages.markDelivered(userId, conversationId);
  });
  event("message:read", async ({ conversationId }) => {
    await messages.markRead(userId, conversationId);
  });

  event("message:edit", async ({ messageId, content }) => ({
    message: await messages.editMessage(userId, messageId, content),
  }));
  event("message:delete", async ({ messageId }) => {
    await messages.deleteForMe(userId, messageId);
  });
  event("message:delete-for-everyone", async ({ messageId }) => ({
    message: await messages.deleteForEveryone(userId, messageId),
  }));

  event("message:reaction", async ({ messageId, kind }) => ({
    message: await messages.setReaction(userId, messageId, kind, {
      toggle: true,
    }),
  }));
  event("reaction:add", async ({ messageId, kind }) => ({
    message: await messages.setReaction(userId, messageId, kind),
  }));
  event("reaction:remove", async ({ messageId }) => ({
    message: await messages.setReaction(userId, messageId, null),
  }));

  event("message:pin", async ({ messageId }) => {
    await messages.setPinned(userId, messageId, true);
  });
  event("message:unpin", async ({ messageId }) => {
    await messages.setPinned(userId, messageId, false);
  });

  event(
    "poll:create",
    async (data) => ({ message: await messages.createPoll(userId, data) }),
    LIMITS.send,
  );
  event("poll:vote", async ({ messageId, optionIds }) => ({
    message: await messages.votePoll(userId, messageId, optionIds),
  }));
  event("poll:close", async ({ messageId }) => {
    await messages.closePoll(userId, messageId);
  });

  // Direct chats use message:typing / message:stop-typing; groups group:typing.
  const typing = async (conversationId, isTyping) => {
    if (!isId(conversationId)) return;
    const conversation = await Conversation.findOne({
      _id: conversationId,
      participants: userId,
    }).select("participants type");
    if (!conversation) return;

    const others = conversation.participants
      .map(String)
      .filter((id) => id !== userId);
    const name =
      conversation.type === "group"
        ? "group:typing"
        : isTyping
          ? "message:typing"
          : "message:stop-typing";
    emitToUsers(others, name, { conversationId, userId, isTyping });
  };
  event(
    "message:typing",
    async ({ conversationId }) => typing(conversationId, true),
    LIMITS.typing,
  );
  event(
    "message:stop-typing",
    async ({ conversationId }) => typing(conversationId, false),
    LIMITS.typing,
  );
  event(
    "group:typing",
    async ({ conversationId, isTyping }) =>
      typing(conversationId, isTyping !== false),
    LIMITS.typing,
  );
}
