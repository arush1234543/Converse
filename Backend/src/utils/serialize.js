// Shapes database documents into what the client receives, over HTTP and sockets.
// Every id is converted to a string.

export const PUBLIC_USER_FIELDS =
  "username displayName bio status lastSeen availability statusText";

export const toId = (value) => String(value?._id ?? value);

// What other people see: "invisible" looks exactly like offline.
export const presenceOf = (user) => {
  if (user.status !== "online" || user.availability === "invisible") {
    return "offline";
  }
  return user.availability === "away" || user.availability === "busy"
    ? user.availability
    : "online";
};

export const publicUser = (user) =>
  user && {
    id: toId(user),
    username: user.username,
    displayName: user.displayName,
    bio: user.bio ?? "",
    status: presenceOf(user),
    statusText: user.statusText ?? "",
    lastSeen: user.lastSeen,
  };

export const selfUser = (user) => ({
  ...publicUser(user),
  _id: toId(user),
  name: user.name,
  email: user.email,
  isEmailVerified: user.isEmailVerified,
  availability: user.availability ?? "available",
  settings: {
    theme: user.settings?.theme ?? "light",
    messageModeration: user.settings?.messageModeration ?? false,
  },
});

const ids = (list) => (list ?? []).map(toId);

// Expects `sender` and `replyTo.sender` to be populated.
export const serializeMessage = (message) => {
  const reply = message.replyTo?.content === undefined ? null : message.replyTo;
  const gone = message.deleted;
  const file = message.attachment?.fileId ? message.attachment : null;

  return {
    id: toId(message),
    conversationId: toId(message.conversation),
    sender: message.sender ? publicUser(message.sender) : null,
    senderType: message.senderType,
    type: message.type,
    content: gone ? "" : message.content,
    deleted: gone,
    edited: message.edited,
    forwarded: message.forwarded,
    replyTo: reply && {
      id: toId(reply),
      senderName:
        reply.sender?.displayName ??
        (reply.senderType === "ai" ? "Converse AI" : null),
      content: reply.deleted ? "" : reply.content.slice(0, 200),
      type: reply.type,
      deleted: reply.deleted,
    },
    reactions: gone
      ? []
      : message.reactions
          .filter((r) => r.kind)
          .map((r) => ({ userId: toId(r.user), kind: r.kind })),
    attachment:
      gone || !file
        ? null
        : {
            name: file.name,
            mime: file.mime,
            size: file.size,
            width: file.width ?? null,
            height: file.height ?? null,
            duration: file.duration ?? null,
            waveform: file.waveform?.length ? [...file.waveform] : null,
          },
    poll:
      gone || !message.poll
        ? null
        : {
            question: message.poll.question,
            multiple: message.poll.multiple,
            closed: message.poll.closed,
            options: message.poll.options.map((option) => ({
              id: toId(option),
              text: option.text,
              votes: ids(option.votes),
            })),
          },
    call: message.call
      ? {
          video: message.call.video,
          outcome: message.call.outcome,
          duration: message.call.duration ?? 0,
        }
      : null,
    transcript: gone ? "" : (message.transcript ?? ""),
    mentions: ids(message.mentions),
    readBy: ids(message.readBy),
    deliveredTo: ids(message.deliveredTo),
    pinned: message.pinnedAt
      ? { at: message.pinnedAt, by: toId(message.pinnedBy) }
      : null,
    clientMessageId: message.clientMessageId,
    createdAt: message.createdAt,
  };
};

// Expects `participants` and `lastMessage` to be populated.
export const serializeConversation = (conversation) => ({
  id: toId(conversation),
  type: conversation.type,
  name: conversation.name,
  description: conversation.description,
  participants: conversation.participants.map(publicUser),
  admins: conversation.admins.map(toId),
  createdBy: toId(conversation.createdBy),
  lastMessage: conversation.lastMessage
    ? serializeMessage(conversation.lastMessage)
    : null,
  createdAt: conversation.createdAt,
});
