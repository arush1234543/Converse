import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { api } from "../api/client.js";
import { connectSocket, getSocket, request } from "../socket/socket.js";
import { chatReducer, initialState } from "./chatReducer.js";
import { rememberFile } from "./files.js";
import { mediaDetails, uploadFile } from "./upload.js";

const newId = () =>
  crypto.randomUUID?.() ??
  `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

const lastActivity = (c) =>
  Date.parse(c.lastMessage?.createdAt ?? c.createdAt);

const subscribeToConnection = (notify) => {
  const socket = connectSocket();
  socket.on("connect", notify);
  socket.on("disconnect", notify);
  return () => {
    socket.off("connect", notify);
    socket.off("disconnect", notify);
  };
};

const subscribeToVisibility = (notify) => {
  document.addEventListener("visibilitychange", notify);
  return () => document.removeEventListener("visibilitychange", notify);
};

// How long an "is typing" style hint survives without news.
const HINT_MS = { typing: 6000, recording: 60_000, uploading: 15_000 };

// Loads conversations and messages, keeps them live over the socket, and
// exposes every chat action. `events` lets the page react to things like
// notifications without this hook knowing about the UI.
export default function useChat(me, activeId, events) {
  const [state, dispatch] = useReducer(chatReducer, initialState);
  const [loadError, setLoadError] = useState("");
  const [config, setConfig] = useState({
    ai: false,
    maxUploadMb: 15,
    iceServers: [],
  });
  const connected = useSyncExternalStore(
    subscribeToConnection,
    () => getSocket()?.connected ?? false,
  );
  const visible = useSyncExternalStore(
    subscribeToVisibility,
    () => document.visibilityState === "visible",
  );

  // Latest values for socket handlers, without re-subscribing.
  const latest = useRef({});
  useEffect(() => {
    latest.current = {
      activeId,
      conversations: state.conversations,
      events,
    };
  });

  const loadConversations = useCallback(
    () =>
      api.get("/conversations").then(
        ({ data }) => {
          dispatch({ type: "listLoaded", conversations: data.conversations });
          setLoadError("");
        },
        (error) => setLoadError(error.message),
      ),
    [],
  );

  const loadThread = useCallback(
    (conversationId) =>
      api.get(`/conversations/${conversationId}/messages`).then(
        ({ data }) =>
          dispatch({ type: "threadLoaded", conversationId, ...data }),
        (error) => setLoadError(error.message),
      ),
    [],
  );

  const loadNotifications = useCallback(
    () =>
      api.get("/notifications").then(
        ({ data }) =>
          dispatch({
            type: "notificationsLoaded",
            items: data.notifications,
            unread: data.unreadCount,
          }),
        () => {},
      ),
    [],
  );

  useEffect(() => {
    api
      .get("/config")
      .then(({ data }) => setConfig(data))
      .catch(() => {});
  }, []);

  /* ------------------------------ live events ----------------------------- */

  useEffect(() => {
    const socket = connectSocket();
    const timers = new Map();
    const undelivered = new Set();
    let deliveredTimer = null;
    let wasConnected = socket.connected;

    const notice = (text) => latest.current.events.onNotice?.(text);

    const hint = (conversationId, userId, kind) => {
      if (userId === me.id) return;
      const key = `${conversationId}:${userId}`;
      clearTimeout(timers.get(key));
      dispatch({ type: "activity", conversationId, userId, kind });
      if (kind) {
        timers.set(
          key,
          setTimeout(
            () =>
              dispatch({
                type: "activity",
                conversationId,
                userId,
                kind: null,
              }),
            HINT_MS[kind],
          ),
        );
      }
    };

    // Confirms delivery, batching bursts into one event per chat.
    const delivered = (conversationId) => {
      undelivered.add(conversationId);
      clearTimeout(deliveredTimer);
      deliveredTimer = setTimeout(() => {
        for (const id of undelivered) {
          socket.emit("message:delivered", { conversationId: id });
        }
        undelivered.clear();
      }, 300);
    };

    const incoming = ({ message }) => {
      dispatch({ type: "message", message });
      if (!latest.current.conversations[message.conversationId]) {
        loadConversations();
      }
      if (message.senderType !== "system" && message.sender?.id !== me.id) {
        delivered(message.conversationId);
      }
    };
    const updated = ({ message }) =>
      dispatch({ type: "messageUpdated", message });
    const pinned = ({ message }) =>
      dispatch({ type: "messageUpdated", message, pins: true });
    const upsert = ({ conversation }) =>
      dispatch({ type: "upsert", conversation });
    const presence = (user) => dispatch({ type: "user", user });

    const handlers = {
      // After a reconnect, catch up on anything missed.
      connect: () => {
        if (!wasConnected) {
          wasConnected = true;
          return;
        }
        socket.emit("socket:reconnect", {});
        loadConversations();
        loadNotifications();
        const { activeId: open } = latest.current;
        dispatch({ type: "invalidateThreads", keep: open });
        if (open) loadThread(open);
      },

      "message:receive": incoming,
      "message:new": incoming,
      "media:message": incoming,
      "voice:message": incoming,
      "group:announcement": incoming,
      "message:edited": updated,
      "message:reaction-update": updated,
      "poll:updated": updated,
      "message:pin": pinned,
      "message:unpin": pinned,
      "message:deleted": (event) =>
        event.forEveryone
          ? pinned(event)
          : dispatch({ type: "messageRemoved", ...event }),
      "message:delivered": (event) =>
        dispatch({ type: "receipts", ...event, read: false }),
      "message:read-receipt": (event) =>
        dispatch({ type: "receipts", ...event, read: true }),

      "conversation:created": upsert,
      "conversation:updated": upsert,
      "conversation:deleted": ({ conversationId }) =>
        dispatch({ type: "removed", conversationId }),
      "conversation:cleared": ({ conversationId }) =>
        dispatch({ type: "cleared", conversationId }),
      "conversation:unread-count": (event) =>
        dispatch({ type: "unread", ...event }),

      "message:typing": ({ conversationId, userId }) =>
        hint(conversationId, userId, "typing"),
      "message:stop-typing": ({ conversationId, userId }) =>
        hint(conversationId, userId, null),
      "group:typing": ({ conversationId, userId, isTyping }) =>
        hint(conversationId, userId, isTyping ? "typing" : null),
      "voice:recording-start": ({ conversationId, userId }) =>
        hint(conversationId, userId, "recording"),
      "voice:recording-stop": ({ conversationId, userId }) =>
        hint(conversationId, userId, null),
      "media:upload-progress": ({ conversationId, userId }) =>
        hint(conversationId, userId, "uploading"),
      "media:upload-complete": ({ conversationId, userId }) =>
        hint(conversationId, userId, null),
      "media:download": ({ conversationId, userId }) => {
        const who = latest.current.conversations[
          conversationId
        ]?.participants.find((p) => p.id === userId)?.displayName;
        if (who) notice(`${who} downloaded your file.`);
      },

      "group:delete": ({ name, by }) => {
        if (by !== me.id) notice(`The group “${name}” was deleted.`);
      },
      "group:member-removed": ({ conversationId, userId, by }) => {
        if (userId === me.id && by !== me.id) {
          const name = latest.current.conversations[conversationId]?.name;
          notice(`You were removed from “${name ?? "a group"}”.`);
        }
      },

      "user:online": ({ userId, status, statusText }) =>
        presence({ id: userId, status, statusText }),
      "user:offline": ({ userId, lastSeen }) =>
        presence({ id: userId, status: "offline", lastSeen }),
      "user:status": ({ userId, status, statusText, lastSeen, availability }) => {
        presence({ id: userId, status, statusText, lastSeen });
        if (userId === me.id) {
          latest.current.events.onOwnStatus?.({
            status,
            statusText,
            availability,
          });
        }
      },
      "user:online-users": ({ users }) =>
        users.forEach(({ userId, status, statusText }) =>
          presence({ id: userId, status, statusText }),
        ),
      "user:updated": ({ user }) => presence(user),

      "notification:new": ({ notification, unreadCount }) => {
        dispatch({ type: "notification", notification, unread: unreadCount });
        latest.current.events.onNotification?.(notification);
      },
      "notification:read": ({ id, conversationId, unreadCount }) =>
        dispatch({
          type: "notificationsRead",
          id,
          conversationId,
          unread: unreadCount,
        }),
      "notification:read-all": () =>
        dispatch({ type: "notificationsRead", unread: 0 }),
      "notification:delete": ({ id, unreadCount }) =>
        dispatch({ type: "notificationRemoved", id, unread: unreadCount }),

      "ai:thinking": (event) =>
        dispatch({ type: "assistantThinking", ...event }),
      "ai:stream": (event) => dispatch({ type: "assistantDelta", ...event }),
      "voice:transcription": (event) =>
        dispatch({ type: "transcript", ...event }),
      // Other errors are already reported by the request that caused them.
      "chat:error": ({ event, message }) => {
        if (event === "ai:reply") notice(message);
      },
    };

    const entries = Object.entries(handlers);
    entries.forEach(([event, handler]) => socket.on(event, handler));
    loadConversations();
    loadNotifications();

    return () => {
      entries.forEach(([event, handler]) => socket.off(event, handler));
      timers.forEach(clearTimeout);
      clearTimeout(deliveredTimer);
    };
  }, [me.id, loadConversations, loadThread, loadNotifications]);

  const needsThread = Boolean(
    activeId &&
      state.conversations[activeId] &&
      !state.threads[activeId]?.loaded,
  );
  useEffect(() => {
    if (needsThread) loadThread(activeId);
  }, [needsThread, activeId, loadThread]);

  // While a chat is on screen the server doesn't notify us about it.
  useEffect(() => {
    if (!activeId || !visible || !connected) return;
    getSocket()?.emit("conversation:join", { conversationId: activeId });
    return () => {
      getSocket()?.emit("conversation:leave", { conversationId: activeId });
    };
  }, [activeId, visible, connected]);

  // Mark the open conversation as read, but only while the tab is visible.
  const unread = state.conversations[activeId]?.unreadCount ?? 0;
  const pendingNotes = state.notifications.items.some(
    (n) => !n.isRead && n.conversationId === activeId,
  );
  useEffect(() => {
    if (!activeId || !visible || !connected) return;
    if (!unread && !pendingNotes) return;
    getSocket()?.emit("message:read", { conversationId: activeId });
    dispatch({ type: "unread", conversationId: activeId, unreadCount: 0 });
  }, [activeId, visible, connected, unread, pendingNotes]);

  /* ------------------------------- typing ------------------------------- */

  const typingState = useRef({ conversation: null, sentAt: 0, timer: null });

  const stopTyping = useCallback(() => {
    const { conversation, timer } = typingState.current;
    clearTimeout(timer);
    if (conversation) {
      const id = conversation.id;
      if (conversation.type === "group") {
        getSocket()?.emit("group:typing", {
          conversationId: id,
          isTyping: false,
        });
      } else {
        getSocket()?.emit("message:stop-typing", { conversationId: id });
      }
    }
    typingState.current = { conversation: null, sentAt: 0, timer: null };
  }, []);

  const notifyTyping = useCallback(
    (conversation) => {
      if (conversation.type === "ai") return;
      const current = typingState.current;
      const now = Date.now();
      if (
        current.conversation?.id !== conversation.id ||
        now - current.sentAt > 2500
      ) {
        getSocket()?.emit(
          conversation.type === "group" ? "group:typing" : "message:typing",
          { conversationId: conversation.id, isTyping: true },
        );
        current.conversation = conversation;
        current.sentAt = now;
      }
      clearTimeout(current.timer);
      current.timer = setTimeout(stopTyping, 3000);
    },
    [stopTyping],
  );

  /* ------------------------------- sending ------------------------------ */

  const aborters = useRef(new Map());

  // Shows the message right away, then sends it with its `job`.
  const deliver = useCallback(async (message) => {
    const { conversationId, clientMessageId } = message;
    dispatch({
      type: "pending",
      message: { ...message, status: "sending", error: "", progress: 0 },
    });
    try {
      dispatch({ type: "message", message: await message.job(message) });
    } catch (error) {
      dispatch({
        type: "failed",
        conversationId,
        clientMessageId,
        error: error.message,
      });
    }
  }, []);

  const draft = useCallback(
    (conversationId, extra) => {
      const clientMessageId = newId(); // makes retrying safe: saved only once
      return {
        id: `pending-${clientMessageId}`,
        clientMessageId,
        conversationId,
        sender: me,
        senderType: "user",
        type: "text",
        content: "",
        replyTo: null,
        reactions: [],
        readBy: [me.id],
        deliveredTo: [],
        mentions: [],
        createdAt: new Date().toISOString(),
        ...extra,
      };
    },
    [me],
  );

  const actions = useMemo(() => {
    const apply = async (event, payload) => {
      const { message } = await request(event, payload);
      if (message) dispatch({ type: "messageUpdated", message });
      return message;
    };
    const keep = (conversation) => {
      dispatch({ type: "upsert", conversation });
      return conversation;
    };
    const changed = async (event, payload) =>
      keep((await request(event, payload)).conversation);

    return {
      notifyTyping,
      stopTyping,
      recording: (conversationId, active) =>
        getSocket()?.emit(
          active ? "voice:recording-start" : "voice:recording-stop",
          { conversationId },
        ),

      send(conversationId, content, { replyTo, announcement } = {}) {
        const event = announcement
          ? "group:announcement"
          : replyTo
            ? "message:reply"
            : "message:send";
        return deliver(
          draft(conversationId, {
            content,
            type: announcement ? "announcement" : "text",
            replyTo: replyTo ?? null,
            job: async (m) =>
              (
                await request(event, {
                  conversationId,
                  content,
                  replyTo: replyTo?.id,
                  clientMessageId: m.clientMessageId,
                })
              ).message,
          }),
        );
      },

      // kind is "media" or "voice".
      sendFile(conversationId, file, options = {}) {
        const { caption = "", replyTo, kind = "media", waveform } = options;
        const localUrl = URL.createObjectURL(file);
        return deliver(
          draft(conversationId, {
            type: kind,
            content: caption,
            replyTo: replyTo ?? null,
            localUrl,
            attachment: {
              name: file.name,
              mime: file.type || "application/octet-stream",
              size: file.size,
              duration: options.duration,
              waveform,
            },
            job: async (m) => {
              const { clientMessageId } = m;
              const abort = new AbortController();
              aborters.current.set(clientMessageId, abort);
              try {
                const details =
                  kind === "voice"
                    ? { duration: options.duration, waveform }
                    : await mediaDetails(file, localUrl);
                rememberFile(clientMessageId, localUrl);
                const uploadId = await uploadFile(conversationId, file, {
                  signal: abort.signal,
                  onProgress: (progress) =>
                    dispatch({
                      type: "progress",
                      conversationId,
                      clientMessageId,
                      progress,
                    }),
                });
                const { message } = await request(
                  kind === "voice" ? "voice:message" : "media:message",
                  {
                    conversationId,
                    uploadId,
                    caption,
                    replyTo: replyTo?.id,
                    clientMessageId,
                    ...details,
                  },
                );
                return message;
              } finally {
                aborters.current.delete(clientMessageId);
              }
            },
          }),
        );
      },

      retry: (message) => deliver(message),
      discard({ conversationId, clientMessageId }) {
        aborters.current.get(clientMessageId)?.abort();
        dispatch({ type: "discard", conversationId, clientMessageId });
      },

      async createPoll(conversationId, poll) {
        const { message } = await request("poll:create", {
          conversationId,
          ...poll,
          clientMessageId: newId(),
        });
        dispatch({ type: "message", message });
      },
      vote: (messageId, optionIds) =>
        apply("poll:vote", { messageId, optionIds }),
      closePoll: (messageId) => apply("poll:close", { messageId }),

      async loadOlder(conversationId, before) {
        const { data } = await api.get(
          `/conversations/${conversationId}/messages`,
          { params: { before } },
        );
        dispatch({ type: "olderLoaded", conversationId, ...data });
      },
      // Loads far enough back to show an older message.
      async loadAround(conversationId, messageId) {
        const { data } = await api.get(
          `/conversations/${conversationId}/messages`,
          { params: { from: messageId } },
        );
        dispatch({ type: "threadLoaded", conversationId, ...data });
      },

      edit: (messageId, content) =>
        apply("message:edit", { messageId, content }),
      deleteForMe: (messageId) => request("message:delete", { messageId }),
      deleteForEveryone: (messageId) =>
        apply("message:delete-for-everyone", { messageId }),
      react: (messageId, kind) =>
        apply("message:reaction", { messageId, kind }),
      pin: (messageId) => request("message:pin", { messageId }),
      unpin: (messageId) => request("message:unpin", { messageId }),
      forward: (messageId, conversationIds) =>
        request("message:forward", { messageId, conversationIds }),
      transcribe: (messageId) =>
        request("voice:transcription", { messageId }, 90_000),

      openDirect: async (userId) =>
        keep(
          (await api.post("/conversations/direct", { userId })).data
            .conversation,
        ),
      createAiChat: async () =>
        keep((await api.post("/conversations/ai")).data.conversation),
      renameAiChat: async (id, name) =>
        keep(
          (await api.patch(`/conversations/${id}`, { name })).data.conversation,
        ),
      createGroup: (values) => changed("group:create", values),
      joinGroup: (inviteCode) => changed("group:join", { inviteCode }),
      updateGroup: (conversationId, values) =>
        changed("group:update", { conversationId, ...values }),
      addMembers: (conversationId, userIds) =>
        changed("group:add-member", { conversationId, userIds }),
      removeMember: (conversationId, userId) =>
        userId === me.id
          ? request("group:leave", { conversationId })
          : request("group:remove-member", { conversationId, userId }),
      promote: (conversationId, userId) =>
        changed("group:admin-promote", { conversationId, userId }),
      demote: (conversationId, userId) =>
        changed("group:admin-demote", { conversationId, userId }),
      deleteGroup: (conversationId) =>
        request("group:delete", { conversationId }),
      inviteCode: async (conversationId, reset) =>
        (await request("group:invite-link", { conversationId, reset }))
          .inviteCode,

      mute: (conversationId, on) =>
        changed(on ? "conversation:mute" : "conversation:unmute", {
          conversationId,
        }),
      archive: (conversationId, on) =>
        changed(on ? "conversation:archive" : "conversation:unarchive", {
          conversationId,
        }),
      clear: (conversationId) =>
        request("conversation:clear", { conversationId }),
      remove: (conversationId) =>
        request("conversation:delete", { conversationId }),

      setStatus: (values) => request("user:status-update", values),

      readNotification: (id) => request("notification:read", { id }),
      readAllNotifications: () => request("notification:read-all"),
      deleteNotification: (id) => request("notification:delete", { id }),
    };
  }, [me.id, deliver, draft, notifyTyping, stopTyping]);

  const conversations = useMemo(
    () =>
      Object.values(state.conversations).sort(
        (a, b) => lastActivity(b) - lastActivity(a),
      ),
    [state.conversations],
  );

  return {
    ready: state.ready,
    conversations,
    conversationsById: state.conversations,
    threads: state.threads,
    activity: state.activity,
    assistant: state.assistant,
    pinsVersion: state.pinsVersion,
    notifications: state.notifications,
    connected,
    loadError,
    config,
    actions,
  };
}
