// State for the chat screen. Server events and local actions all go through here.

export const initialState = {
  conversations: {}, // id -> conversation
  ready: false, // the conversation list has loaded
  threads: {}, // conversation id -> { messages, hasMore, loaded }
  activity: {}, // conversation id -> { user id: "typing"|"recording"|"uploading" }
  assistant: {}, // conversation id -> { thinking, text }
  pinsVersion: {}, // conversation id -> bumped when pins change
  notifications: { items: [], unread: 0 },
};

const emptyThread = { messages: [], hasMore: false, loaded: false };

const time = (value) => Date.parse(value);

const isUnsent = (message) => Boolean(message.status);

// Same message: same id, or the saved copy of one that is still sending.
const matches = (a, b) =>
  a.id === b.id ||
  (isUnsent(a) &&
    a.clientMessageId === b.clientMessageId &&
    a.sender?.id === b.sender?.id);

const byId = (list) => Object.fromEntries(list.map((item) => [item.id, item]));

// Saved messages in time order, unsent ones after them.
const insert = (list, message) => {
  const at = list.findIndex(
    (m) => isUnsent(m) || time(m.createdAt) > time(message.createdAt),
  );
  return at === -1
    ? [...list, message]
    : [...list.slice(0, at), message, ...list.slice(at)];
};

const updateConversation = (state, id, change) => {
  const current = state.conversations[id];
  if (!current) return state;
  return {
    ...state,
    conversations: {
      ...state.conversations,
      [id]: { ...current, ...change(current) },
    },
  };
};

const updateThread = (state, id, change) => {
  const current = state.threads[id] ?? emptyThread;
  return {
    ...state,
    threads: { ...state.threads, [id]: { ...current, ...change(current) } },
  };
};

// Changes messages that are already on screen, without creating a thread.
const mapMessages = (state, id, change) =>
  state.threads[id]
    ? updateThread(state, id, (thread) => ({
        messages: thread.messages.map(change),
      }))
    : state;

const setActivity = (state, conversationId, userId, kind) => {
  const current = state.activity[conversationId] ?? {};
  if ((current[userId] ?? null) === kind) return state;
  const next = { ...current };
  if (kind) next[userId] = kind;
  else delete next[userId];
  return { ...state, activity: { ...state.activity, [conversationId]: next } };
};

const bumpPins = (state, id) => ({
  ...state,
  pinsVersion: {
    ...state.pinsVersion,
    [id]: (state.pinsVersion[id] ?? 0) + 1,
  },
});

const addMessage = (state, message) => {
  const { conversationId, sender } = message;
  let next = state;

  if (state.threads[conversationId]) {
    next = updateThread(next, conversationId, (thread) => {
      const known = thread.messages.find((m) => matches(m, message));
      if (known && !isUnsent(known)) {
        return {
          messages: thread.messages.map((m) => (m === known ? message : m)),
        };
      }
      return {
        messages: insert(
          thread.messages.filter((m) => m !== known),
          message,
        ),
      };
    });
  }
  next = updateConversation(next, conversationId, ({ lastMessage: last }) =>
    !last || last.id === message.id || time(message.createdAt) >= time(last.createdAt)
      ? { lastMessage: message }
      : {},
  );
  if (sender) next = setActivity(next, conversationId, sender.id, null);
  if (message.senderType === "ai" && next.assistant[conversationId]) {
    next = {
      ...next,
      assistant: {
        ...next.assistant,
        [conversationId]: { thinking: false, text: "" },
      },
    };
  }
  return next;
};

const replaceMessage = (state, message) => {
  const { conversationId } = message;
  const next = updateConversation(state, conversationId, (c) =>
    c.lastMessage?.id === message.id ? { lastMessage: message } : {},
  );
  return mapMessages(next, conversationId, (m) => {
    if (m.id === message.id) return message;
    if (m.replyTo?.id !== message.id) return m;
    // Keep quotes of this message up to date.
    return {
      ...m,
      replyTo: {
        ...m.replyTo,
        content: message.content.slice(0, 200),
        deleted: message.deleted,
      },
    };
  });
};

export function chatReducer(state, action) {
  switch (action.type) {
    case "listLoaded":
      return { ...state, ready: true, conversations: byId(action.conversations) };

    case "upsert": {
      const { conversation } = action;
      const current = state.conversations[conversation.id];
      return {
        ...state,
        conversations: {
          ...state.conversations,
          [conversation.id]: {
            ...current,
            ...conversation,
            // Broadcasts don't carry a per-person count, so keep ours.
            unreadCount:
              conversation.unreadCount ?? current?.unreadCount ?? 0,
          },
        },
      };
    }

    case "removed": {
      const conversations = { ...state.conversations };
      const threads = { ...state.threads };
      delete conversations[action.conversationId];
      delete threads[action.conversationId];
      return { ...state, conversations, threads };
    }

    case "cleared": {
      const next = updateThread(state, action.conversationId, () => ({
        messages: [],
        hasMore: false,
      }));
      return bumpPins(
        updateConversation(next, action.conversationId, () => ({
          lastMessage: null,
          unreadCount: 0,
        })),
        action.conversationId,
      );
    }

    case "threadLoaded": {
      const { conversationId, messages, hasMore } = action;
      const newest = messages.length ? time(messages.at(-1).createdAt) : 0;
      return updateThread(state, conversationId, (thread) => ({
        loaded: true,
        hasMore,
        messages: [
          ...messages,
          // Keep anything unsent, or that arrived while we were loading.
          ...thread.messages.filter(
            (local) =>
              !messages.some((m) => matches(local, m)) &&
              (isUnsent(local) || time(local.createdAt) > newest),
          ),
        ],
      }));
    }

    case "olderLoaded":
      return updateThread(state, action.conversationId, (thread) => ({
        hasMore: action.hasMore,
        messages: [
          ...action.messages.filter(
            (older) => !thread.messages.some((m) => m.id === older.id),
          ),
          ...thread.messages,
        ],
      }));

    // After a reconnect, other threads may have missed messages: reload later.
    case "invalidateThreads":
      return {
        ...state,
        threads: state.threads[action.keep]
          ? { [action.keep]: state.threads[action.keep] }
          : {},
      };

    case "message":
      return addMessage(state, action.message);

    case "messageUpdated": {
      const next = replaceMessage(state, action.message);
      return action.pins ? bumpPins(next, action.message.conversationId) : next;
    }

    // "Delete for me": it disappears from this person's screen only.
    case "messageRemoved": {
      const { conversationId, messageId } = action;
      let next = state.threads[conversationId]
        ? updateThread(state, conversationId, (thread) => ({
            messages: thread.messages.filter((m) => m.id !== messageId),
          }))
        : state;
      next = updateConversation(next, conversationId, (c) =>
        c.lastMessage?.id === messageId
          ? { lastMessage: next.threads[conversationId]?.messages.at(-1) ?? null }
          : {},
      );
      return bumpPins(next, conversationId);
    }

    case "pending":
      return updateThread(state, action.message.conversationId, (thread) => ({
        messages: [
          ...thread.messages.filter(
            (m) => m.clientMessageId !== action.message.clientMessageId,
          ),
          action.message,
        ],
      }));

    case "progress":
      return mapMessages(state, action.conversationId, (m) =>
        isUnsent(m) && m.clientMessageId === action.clientMessageId
          ? { ...m, progress: action.progress }
          : m,
      );

    case "failed":
      return mapMessages(state, action.conversationId, (m) =>
        isUnsent(m) && m.clientMessageId === action.clientMessageId
          ? { ...m, status: "failed", error: action.error }
          : m,
      );

    case "discard":
      return state.threads[action.conversationId]
        ? updateThread(state, action.conversationId, (thread) => ({
            messages: thread.messages.filter(
              (m) =>
                !isUnsent(m) || m.clientMessageId !== action.clientMessageId,
            ),
          }))
        : state;

    // Delivered (and maybe read) up to a moment in time.
    case "receipts": {
      const { conversationId, userId, upTo, read } = action;
      const add = (list) => (list.includes(userId) ? list : [...list, userId]);
      const mark = (m) =>
        !m.status && m.sender?.id !== userId && time(m.createdAt) <= time(upTo)
          ? {
              ...m,
              deliveredTo: add(m.deliveredTo ?? []),
              readBy: read ? add(m.readBy) : m.readBy,
            }
          : m;
      return updateConversation(
        mapMessages(state, conversationId, mark),
        conversationId,
        (c) => (c.lastMessage ? { lastMessage: mark(c.lastMessage) } : {}),
      );
    }

    case "unread":
      return updateConversation(state, action.conversationId, () => ({
        unreadCount: action.unreadCount,
      }));

    case "activity":
      return setActivity(
        state,
        action.conversationId,
        action.userId,
        action.kind,
      );

    // Presence or profile changes for someone we chat with.
    case "user": {
      const { user } = action;
      const conversations = Object.values(state.conversations).map((c) =>
        c.participants.some((p) => p.id === user.id)
          ? {
              ...c,
              participants: c.participants.map((p) =>
                p.id === user.id ? { ...p, ...user } : p,
              ),
            }
          : c,
      );
      return { ...state, conversations: byId(conversations) };
    }

    case "assistantThinking":
      return {
        ...state,
        assistant: {
          ...state.assistant,
          [action.conversationId]: { thinking: action.active, text: "" },
        },
      };

    case "assistantDelta": {
      const current = state.assistant[action.conversationId];
      return {
        ...state,
        assistant: {
          ...state.assistant,
          [action.conversationId]: {
            thinking: true,
            text: (current?.text ?? "") + action.delta,
          },
        },
      };
    }

    case "transcript":
      return mapMessages(state, action.conversationId, (m) =>
        m.id === action.messageId ? { ...m, transcript: action.transcript } : m,
      );

    case "notificationsLoaded":
      return {
        ...state,
        notifications: { items: action.items, unread: action.unread },
      };

    case "notification":
      return {
        ...state,
        notifications: {
          unread: action.unread,
          items: [
            action.notification,
            ...state.notifications.items.filter(
              (n) => n.id !== action.notification.id,
            ),
          ].slice(0, 50),
        },
      };

    case "notificationsRead":
      return {
        ...state,
        notifications: {
          unread: action.unread,
          items: state.notifications.items.map((n) =>
            (!action.id && !action.conversationId) ||
            n.id === action.id ||
            (action.conversationId && n.conversationId === action.conversationId)
              ? { ...n, isRead: true }
              : n,
          ),
        },
      };

    case "notificationRemoved":
      return {
        ...state,
        notifications: {
          unread: action.unread,
          items: state.notifications.items.filter((n) => n.id !== action.id),
        },
      };

    default:
      return state;
  }
}
