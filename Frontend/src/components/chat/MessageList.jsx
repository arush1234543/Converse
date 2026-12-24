import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowDown } from "lucide-react";
import { activityLabel, dayLabel, sameDay, titleOf } from "../../chat/format.js";
import useLenis from "../../lib/useLenis.js";
import { AiMark, Mark } from "../Logo.jsx";
import Avatar from "./Avatar.jsx";
import MessageBubble from "./MessageBubble.jsx";
import MessageText from "./MessageText.jsx";
import TypingDots from "./TypingDots.jsx";

const GROUP_WINDOW_MS = 5 * 60 * 1000;

const PROMPTS = [
  "Help me plan my week",
  "Explain something in simple words",
  "Draft a polite follow-up message",
  "Give me ideas for a weekend trip",
];

const Pill = ({ children }) => (
  <li className="my-3 flex justify-center">
    <span className="max-w-[90%] rounded-full bg-raised px-3 py-1 text-center text-[11px] font-medium text-muted">
      {children}
    </span>
  </li>
);

// The first message the reader hadn't seen when opening the chat.
const firstUnread = (messages, meId, count) => {
  if (!count) return null;
  let left = count;
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const m = messages[i];
    if (m.senderType !== "system" && m.sender?.id !== meId) {
      left -= 1;
      if (left === 0) return m.id;
    }
  }
  return null;
};

const MessageList = ({
  conversation,
  me,
  thread,
  activity,
  assistant,
  unreadAtOpen,
  target,
  ai,
  onTargetDone,
  onLoadOlder,
  onLoadAround,
  onSummarizeUnread,
  onPrompt,
  onError,
  handlers,
}) => {
  const wrapper = useRef(null);
  const content = useRef(null);
  const { jumpTo } = useLenis(wrapper, content);
  const atBottom = useRef(true);
  const anchor = useRef(null); // keeps the view still while older ones load
  const loading = useRef(false);
  const lastSent = useRef(null);
  const around = useRef({ target: null, done: false }); // a load in progress
  const placed = useRef(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [openId, setOpenId] = useState(null);
  const [flash, setFlash] = useState(null);
  const [away, setAway] = useState(false);
  const [seen, setSeen] = useState(null); // newest message seen at the bottom
  const [divider, setDivider] = useState(undefined);

  const messages = useMemo(() => thread?.messages ?? [], [thread?.messages]);
  if (divider === undefined && thread?.loaded) {
    setDivider(firstUnread(messages, me.id, unreadAtOpen));
  }

  const people = useMemo(
    () => Object.fromEntries(conversation.participants.map((p) => [p.id, p])),
    [conversation.participants],
  );
  const mentionable = useMemo(
    () => new Set(["ai", ...conversation.participants.map((p) => p.username?.toLowerCase())]),
    [conversation.participants],
  );
  const isGroup = conversation.type === "group";
  const isAi = conversation.type === "ai";
  const hint = activityLabel(activity, conversation.participants, isGroup);

  // Keep the reading position, or stay at the bottom, as messages change.
  useLayoutEffect(() => {
    const box = wrapper.current;
    const find = (id) => content.current.querySelector(`[data-message-id="${id}"]`);

    if (anchor.current) {
      const element = find(anchor.current.id);
      if (element && content.current.querySelector("[data-message-id]") !== element) {
        jumpTo(element.offsetTop - anchor.current.offset);
        anchor.current = null;
        return;
      }
    }

    const unread = divider && !placed.current && find(divider);
    if (unread) {
      placed.current = true;
      jumpTo(Math.max(0, unread.offsetTop - 80));
      atBottom.current = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
      return;
    }

    const last = messages.at(-1);
    const justSent = last?.status === "sending" && last.clientMessageId !== lastSent.current;
    if (justSent) {
      lastSent.current = last.clientMessageId;
      atBottom.current = true;
    }
    if (atBottom.current) jumpTo(box.scrollHeight);
  }, [messages, assistant?.thinking, hint, divider, jumpTo]);

  // Pictures loading and replies streaming in shouldn't push us off the end.
  useEffect(() => {
    // Held here: the refs are already empty if this fires while closing.
    const box = wrapper.current;
    const observer = new ResizeObserver(() => {
      if (atBottom.current) jumpTo(box.scrollHeight);
    });
    observer.observe(content.current);
    observer.observe(box);
    return () => observer.disconnect();
  }, [jumpTo]);

  // Show a particular message (a quote, pin or search result was clicked).
  useEffect(() => {
    if (!target || !thread?.loaded) return;
    const element = content.current.querySelector(`[data-message-id="${target.messageId}"]`);
    if (element) {
      const box = wrapper.current;
      atBottom.current = false;
      jumpTo(Math.max(0, element.offsetTop - box.clientHeight / 2 + element.offsetHeight / 2), {
        smooth: true,
      });
      const shown = target.messageId;
      requestAnimationFrame(() => setFlash(shown));
      setTimeout(() => setFlash((current) => (current === shown ? null : current)), 1800);
      onTargetDone();
    } else if (around.current.target !== target) {
      const load = { target, done: false };
      around.current = load;
      onLoadAround(target.messageId)
        .then(() => {
          load.done = true;
        })
        .catch((error) => {
          onError(error.message);
          onTargetDone();
        });
    } else if (around.current.done) {
      onTargetDone(); // loaded, but it isn't there any more
    }
  }, [target, thread, jumpTo, onTargetDone, onLoadAround, onError]);

  const loadOlder = async () => {
    if (loading.current || !thread?.hasMore || !messages.length) return;
    loading.current = true;
    setLoadingOlder(true);
    const first = content.current.querySelector("[data-message-id]");
    anchor.current = first && {
      id: first.dataset.messageId,
      offset: first.offsetTop - wrapper.current.scrollTop,
    };
    try {
      await onLoadOlder(conversation.id, messages[0].id);
    } catch {
      anchor.current = null;
    } finally {
      loading.current = false;
      setLoadingOlder(false);
    }
  };

  const onScroll = () => {
    const box = wrapper.current;
    const bottom = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
    atBottom.current = bottom;
    setAway(!bottom);
    if (bottom) setSeen(messages.at(-1)?.id ?? null);
    if (box.scrollTop < 80) loadOlder();
  };

  const seenAt = messages.findIndex((m) => m.id === seen);
  const fresh =
    away && seenAt >= 0
      ? messages.slice(seenAt + 1).filter((m) => m.sender?.id !== me.id).length
      : 0;

  return (
    <div className="relative min-h-0 flex-1">
      <div ref={wrapper} onScroll={onScroll} className="h-full overflow-y-auto overscroll-contain">
        <div ref={content} className="relative flex min-h-full flex-col justify-end px-2 pb-4 pt-10 sm:px-5">
          {thread?.hasMore && (
            <button
              type="button"
              onClick={loadOlder}
              disabled={loadingOlder}
              className="mx-auto mb-2 cursor-pointer text-xs font-semibold text-muted underline underline-offset-4"
            >
              {loadingOlder ? "Loading…" : "Load earlier messages"}
            </button>
          )}

          {!thread?.loaded && (
            <p className="m-auto text-sm text-muted">Loading messages…</p>
          )}

          {thread?.loaded && !messages.length && !assistant?.thinking && (
            <div className="m-auto flex max-w-sm flex-col items-center gap-3 p-4 text-center">
              {isAi ? <AiMark className="size-14" /> : <Mark className="size-12 text-faint" title="" />}
              <p className="font-display text-lg font-semibold">
                {isAi ? "Ask Converse AI" : `Say hello to ${titleOf(conversation, me.id)}`}
              </p>
              <p className="text-sm text-muted">
                {isAi
                  ? "Questions, drafts, ideas. Only you can see this chat."
                  : "Send a message, a file or a voice note to get started."}
              </p>
              {isAi && (
                <div className="mt-1 flex flex-wrap justify-center gap-2">
                  {PROMPTS.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => onPrompt(prompt)}
                      className="cursor-pointer rounded-full border border-line px-3 py-1.5 text-xs font-semibold hover:bg-raised"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          <ul>
            {messages.map((message, i) => {
              const previous = messages[i - 1];
              const newDay = !previous || !sameDay(previous.createdAt, message.createdAt);
              const grouped =
                !newDay &&
                message.id !== divider &&
                previous.type !== "system" &&
                previous.type !== "call" &&
                previous.type !== "announcement" &&
                previous.senderType === message.senderType &&
                previous.sender?.id === message.sender?.id &&
                Date.parse(message.createdAt) - Date.parse(previous.createdAt) < GROUP_WINDOW_MS;

              return (
                <Fragment key={`${message.sender?.id}:${message.clientMessageId ?? message.id}`}>
                  {newDay && <Pill>{dayLabel(message.createdAt)}</Pill>}
                  {message.id === divider && (
                    <li className="my-3 flex items-center gap-3 text-[11px] font-bold uppercase tracking-[0.14em]">
                      <span className="h-px flex-1 bg-ink/30" />
                      New messages
                      {ai && unreadAtOpen > 2 && (
                        <button
                          type="button"
                          onClick={() => onSummarizeUnread(message.createdAt)}
                          className="cursor-pointer rounded-full bg-accent px-2.5 py-1 normal-case tracking-normal text-on-accent"
                        >
                          Summarize
                        </button>
                      )}
                      <span className="h-px flex-1 bg-ink/30" />
                    </li>
                  )}
                  {message.type === "system" ? (
                    <Pill>{message.content}</Pill>
                  ) : (
                    <MessageBubble
                      message={message}
                      me={me}
                      conversation={conversation}
                      people={people}
                      mentionable={mentionable}
                      grouped={grouped}
                      open={openId === message.id}
                      flash={flash === message.id}
                      ai={ai}
                      onToggle={() => setOpenId((id) => (id === message.id ? null : message.id))}
                      handlers={handlers}
                    />
                  )}
                </Fragment>
              );
            })}

            {assistant?.thinking && (
              <li className="mt-3 flex gap-2 px-1" aria-live="polite">
                <Avatar ai size="size-8" />
                <div className="max-w-[82%] rounded-[1.25rem] rounded-bl-md border border-line bg-surface px-3.5 py-2 text-sm sm:max-w-[70%]">
                  {assistant.text ? (
                    <MessageText text={assistant.text} />
                  ) : (
                    <>
                      <TypingDots />
                      <span className="sr-only">Converse AI is thinking</span>
                    </>
                  )}
                </div>
              </li>
            )}
            {hint && (
              <li className="mt-3 flex items-center gap-2 px-2 text-xs text-muted">
                <span className="rounded-full bg-bubble px-3 py-1">
                  <TypingDots />
                </span>
                {hint}
              </li>
            )}
          </ul>
        </div>
      </div>

      {away && (
        <button
          type="button"
          onClick={() => {
            atBottom.current = true;
            jumpTo(wrapper.current.scrollHeight, { smooth: true });
          }}
          aria-label="Jump to the latest message"
          className="absolute bottom-3 right-4 flex h-10 min-w-10 cursor-pointer items-center justify-center gap-1.5 rounded-full border border-line bg-surface px-3 text-xs font-bold shadow-lg hover:bg-raised"
        >
          <ArrowDown className="size-4" />
          {fresh > 0 && `${fresh} new`}
        </button>
      )}
    </div>
  );
};

export default MessageList;
