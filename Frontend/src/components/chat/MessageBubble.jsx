import { useState } from "react";
import {
  Ban,
  Check,
  CheckCheck,
  CircleAlert,
  Clock,
  Copy,
  Download,
  Ellipsis,
  EyeOff,
  Forward,
  Languages,
  Megaphone,
  Pencil,
  Phone,
  PhoneMissed,
  Pin,
  PinOff,
  Reply,
  SmilePlus,
  Trash2,
  Video,
  X,
} from "lucide-react";
import { api } from "../../api/client.js";
import { downloadFile } from "../../chat/files.js";
import { callSummary, clockTime, quoteOf } from "../../chat/format.js";
import { LANGUAGES, preferredLanguage, rememberLanguage } from "../../chat/languages.js";
import { REACTIONS } from "../../chat/reactions.js";
import Menu from "../ui/Menu.jsx";
import Attachment from "./Attachment.jsx";
import Avatar from "./Avatar.jsx";
import MessageText from "./MessageText.jsx";
import PollCard from "./PollCard.jsx";
import VoicePlayer from "./VoicePlayer.jsx";

const FORWARDABLE = ["text", "code", "link", "media", "voice", "announcement"];
const EDITABLE = ["text", "code", "link", "media", "announcement"];
const RECEIPTS = { sending: "Sending", sent: "Sent", delivered: "Delivered", read: "Read" };

const tool =
  "grid size-7 cursor-pointer place-items-center rounded-full text-muted hover:bg-raised hover:text-ink";

// One tick: sent. Two faded: delivered. Two bold: read.
const Receipt = ({ status }) => {
  if (!status || status === "failed") return null;
  const Icon = status === "sending" ? Clock : status === "sent" ? Check : CheckCheck;
  return (
    <Icon
      aria-label={RECEIPTS[status]}
      className={`size-3.5 ${status === "read" ? "" : "opacity-60"}`}
      strokeWidth={status === "read" ? 3 : 2}
    />
  );
};

const receiptOf = (message, conversation, meId) => {
  if (message.status) return message.status;
  if (conversation.type === "ai") return null;
  const others = conversation.participants.filter((p) => p.id !== meId);
  const all = (list) => others.length > 0 && others.every((p) => list?.includes(p.id));
  return all(message.readBy) ? "read" : all(message.deliveredTo) ? "delivered" : "sent";
};

const reactionChips = (message, meId, people) =>
  REACTIONS.map((reaction) => {
    const by = message.reactions.filter((r) => r.kind === reaction.kind);
    return {
      ...reaction,
      count: by.length,
      mine: by.some((r) => r.userId === meId),
      names: by
        .map((r) => (r.userId === meId ? "You" : people[r.userId]?.displayName ?? "Someone"))
        .join(", "),
    };
  }).filter((chip) => chip.count);

const Translation = ({ translation, onLanguage, onClose }) => (
  <div className="mt-1 w-full min-w-52 rounded-2xl border border-line bg-surface px-3 py-2 text-[13px] text-ink">
    <p className="mb-1 flex items-center gap-1.5 text-muted">
      <Languages className="size-3.5" />
      <select
        aria-label="Translation language"
        value={translation.language}
        onChange={(e) => onLanguage(e.target.value)}
        className="mr-auto cursor-pointer bg-transparent text-xs font-semibold outline-none"
      >
        {LANGUAGES.map((language) => (
          <option key={language} className="bg-surface text-ink">
            {language}
          </option>
        ))}
      </select>
      <button type="button" onClick={onClose} aria-label="Hide translation" className="cursor-pointer">
        <X className="size-3.5" />
      </button>
    </p>
    <p className="whitespace-pre-wrap wrap-anywhere">
      {translation.text ?? "Translating…"}
    </p>
  </div>
);

const MessageBubble = ({
  message,
  me,
  conversation,
  people,
  mentionable,
  grouped,
  open,
  flash,
  ai,
  onToggle,
  handlers,
}) => {
  const [translation, setTranslation] = useState(null);

  const mine = message.sender?.id === me.id;
  const fromAi = message.senderType === "ai";
  const isGroup = conversation.type === "group";
  const admin = conversation.admins.includes(me.id);
  const name = fromAi
    ? "Converse AI"
    : people[message.sender?.id]?.displayName ?? message.sender?.displayName;
  const rowClass = `group/msg relative flex rounded-2xl px-1 transition-colors duration-700 ${flash ? "bg-ink/10" : ""} ${grouped ? "mt-0.5" : "mt-3"}`;

  if (message.type === "call") {
    const Icon = message.call.outcome !== "ended" ? PhoneMissed : message.call.video ? Video : Phone;
    return (
      <li data-message-id={message.id} className={`${rowClass} justify-center`}>
        <span className="flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1 rounded-full border border-line bg-surface py-1 pl-3.5 pr-1.5 text-xs">
          <Icon className="size-3.5" />
          <span className="font-semibold">{callSummary(message.call, mine)}</span>
          <span className="text-muted">{clockTime(message.createdAt)}</span>
          <button
            type="button"
            onClick={() => handlers.callAgain(message.call.video)}
            className="cursor-pointer rounded-full bg-raised px-2.5 py-1 font-semibold hover:bg-line"
          >
            Call again
          </button>
          <button
            type="button"
            onClick={() => handlers.deleteForMe(message)}
            aria-label="Delete for me"
            className={tool}
          >
            <X className="size-3.5" />
          </button>
        </span>
      </li>
    );
  }

  const wide = message.type === "announcement" && !message.deleted;
  const receipt = mine ? receiptOf(message, conversation, me.id) : null;
  const chips = reactionChips(message, me.id, people);
  const myKind = chips.find((c) => c.mine)?.kind;
  const translatable = ai && !message.deleted && (message.content || message.transcript) && message.type !== "poll";

  const translate = async (language) => {
    rememberLanguage(language);
    setTranslation({ language });
    try {
      const { data } = await api.post("/ai/translate", { messageId: message.id, language });
      setTranslation({ language, text: data.text });
    } catch (error) {
      setTranslation(null);
      handlers.error(error.message);
    }
  };

  const menu = message.deleted
    ? [{ label: "Delete for me", icon: EyeOff, onClick: () => handlers.deleteForMe(message) }]
    : [
        { label: "Reply", icon: Reply, onClick: () => handlers.reply(message) },
        FORWARDABLE.includes(message.type) && {
          label: "Forward",
          icon: Forward,
          onClick: () => handlers.forward(message),
        },
        message.content && {
          label: "Copy text",
          icon: Copy,
          onClick: () => handlers.copy(message.content),
        },
        message.attachment && {
          label: "Download",
          icon: Download,
          onClick: () => downloadFile(message).catch((e) => handlers.error(e.message)),
        },
        message.pinned
          ? { label: "Unpin", icon: PinOff, onClick: () => handlers.unpin(message) }
          : { label: "Pin", icon: Pin, onClick: () => handlers.pin(message) },
        translatable && {
          label: "Translate",
          icon: Languages,
          onClick: () => translate(preferredLanguage()),
        },
        mine &&
          EDITABLE.includes(message.type) && {
            label: "Edit",
            icon: Pencil,
            onClick: () => handlers.edit(message),
          },
        { label: "Delete for me", icon: EyeOff, onClick: () => handlers.deleteForMe(message) },
        (mine || (isGroup && admin) || (fromAi && !isGroup)) && {
          label: "Delete for everyone",
          icon: Trash2,
          strong: true,
          onClick: () => handlers.deleteForEveryone(message),
        },
      ];

  const bubble = message.deleted
    ? "border border-dashed border-line text-muted italic"
    : wide
      ? "w-full border-2 border-ink bg-surface text-ink"
      : mine
        ? "rounded-br-md bg-bubble-me text-on-bubble-me"
        : fromAi
          ? "rounded-bl-md border border-line bg-surface text-ink"
          : "rounded-bl-md bg-bubble text-ink";

  const showName = !mine && !grouped && !wide && (isGroup || fromAi);
  const avatarColumn = !mine && !wide && (isGroup || conversation.type === "ai");

  return (
    <li
      data-message-id={message.id}
      className={`${rowClass} gap-2 ${wide ? "justify-center" : mine ? "justify-end" : ""}`}
    >
      {avatarColumn && (
        <span className="w-8 shrink-0">
          {!grouped && (
            <Avatar id={message.sender?.id} name={name} ai={fromAi} size="size-8" />
          )}
        </span>
      )}

      <div
        className={`flex min-w-0 flex-col ${wide ? "w-full max-w-lg" : `max-w-[82%] sm:max-w-[70%] ${mine ? "items-end" : "items-start"}`}`}
      >
        {showName && <span className="mb-0.5 px-1 text-[11px] font-semibold text-muted">{name}</span>}

        <div
          className={`relative max-w-full ${wide ? "w-full" : ""} ${message.status === "sending" ? "opacity-80" : ""}`}
          onClick={(e) => {
            if (!e.target.closest("a,button,audio,video,select,input")) onToggle();
          }}
        >
          <div className={`rounded-[1.25rem] px-3.5 py-2 text-sm leading-[1.45] ${bubble}`}>
            {message.deleted ? (
              <span className="flex items-center gap-1.5">
                <Ban className="size-3.5" /> Message deleted
              </span>
            ) : (
              <>
                {wide && (
                  <p className="mb-1.5 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.16em]">
                    <Megaphone className="size-3.5" />
                    Announcement from {mine ? "you" : name}
                  </p>
                )}
                {message.forwarded && (
                  <p className="mb-0.5 flex items-center gap-1 text-[11px] italic opacity-60">
                    <Forward className="size-3" /> Forwarded
                  </p>
                )}
                {message.replyTo && (
                  <button
                    type="button"
                    onClick={() => handlers.jump(message.replyTo.id)}
                    className="mb-1.5 block w-full min-w-32 cursor-pointer rounded-lg border-l-2 border-current bg-current/10 px-2 py-1 text-left"
                  >
                    <span className="block text-[11px] font-semibold">
                      {message.replyTo.senderName ?? "Message"}
                    </span>
                    <span className="line-clamp-2 text-xs opacity-70">{quoteOf(message.replyTo)}</span>
                  </button>
                )}

                {message.type === "poll" && message.poll ? (
                  <PollCard
                    message={message}
                    me={me}
                    people={people}
                    canClose={mine || (isGroup && admin)}
                    onVote={handlers.vote}
                    onClose={handlers.closePoll}
                  />
                ) : message.type === "voice" && message.attachment ? (
                  <VoicePlayer
                    message={message}
                    canTranscribe={ai && !message.status}
                    onTranscribe={handlers.transcribe}
                    onError={handlers.error}
                  />
                ) : (
                  <>
                    {message.attachment && (
                      <div className={message.content ? "-mx-1.5 mb-1.5" : "-mx-1.5 mb-0.5"}>
                        <Attachment message={message} onView={handlers.view} onError={handlers.error} />
                      </div>
                    )}
                    {message.content && <MessageText text={message.content} mentionable={mentionable} />}
                  </>
                )}
              </>
            )}

            {message.status === "sending" && message.attachment && (
              <div className="mt-1.5 flex items-center gap-2">
                <div
                  role="progressbar"
                  aria-label="Uploading"
                  aria-valuenow={Math.round((message.progress ?? 0) * 100)}
                  className="h-1 min-w-24 flex-1 overflow-hidden rounded-full bg-current/20"
                >
                  <div
                    className="h-full rounded-full bg-current transition-[width]"
                    style={{ width: `${(message.progress ?? 0) * 100}%` }}
                  />
                </div>
                <button type="button" onClick={() => handlers.discard(message)} className="cursor-pointer text-[11px] font-semibold underline">
                  Cancel
                </button>
              </div>
            )}

            <span className="mt-0.5 flex items-center justify-end gap-1 text-[10px] leading-4 opacity-70">
              {message.pinned && <Pin aria-label="Pinned" className="size-3" />}
              {message.edited && !message.deleted && <span>edited</span>}
              <time dateTime={message.createdAt}>{clockTime(message.createdAt)}</time>
              <Receipt status={receipt} />
            </span>
          </div>

          {!message.status && (
            <div
              className={`absolute -top-8 z-10 items-center rounded-full border border-line bg-surface p-0.5 not-italic text-ink shadow-lg ${mine ? "right-1" : "left-1"} ${open ? "flex" : "hidden md:group-focus-within/msg:flex md:group-hover/msg:flex"}`}
            >
              {!message.deleted && (
                <>
                  <Menu
                    label="React"
                    icon={<SmilePlus className="size-4" />}
                    className={tool}
                    items={[]}
                    header={(close) => (
                      <div className="flex">
                        {REACTIONS.map(({ kind, label, icon: Icon }) => (
                          <button
                            key={kind}
                            type="button"
                            role="menuitem"
                            aria-label={label}
                            aria-pressed={myKind === kind}
                            title={label}
                            onClick={() => {
                              close();
                              handlers.react(message.id, kind);
                            }}
                            className={`grid size-9 cursor-pointer place-items-center rounded-full transition-transform hover:scale-110 hover:bg-raised ${myKind === kind ? "bg-raised" : ""}`}
                          >
                            <Icon className="size-4.5" />
                          </button>
                        ))}
                      </div>
                    )}
                  />
                  <button type="button" onClick={() => handlers.reply(message)} aria-label="Reply" title="Reply" className={tool}>
                    <Reply className="size-4" />
                  </button>
                </>
              )}
              <Menu label="More actions" icon={<Ellipsis className="size-4" />} className={tool} items={menu} />
            </div>
          )}
        </div>

        {chips.length > 0 && (
          <ul className={`-mt-1 flex flex-wrap gap-1 px-2 ${mine ? "justify-end" : ""}`}>
            {chips.map(({ kind, label, icon: Icon, count, mine: own, names }) => (
              <li key={kind} className="relative">
                <button
                  type="button"
                  onClick={() => handlers.react(message.id, kind)}
                  aria-label={`${label}: ${names}`}
                  aria-pressed={own}
                  title={names}
                  className={`flex h-5.5 animate-message-in cursor-pointer items-center gap-1 rounded-full border bg-surface px-1.5 text-[11px] font-semibold ${own ? "border-ink text-ink" : "border-line text-muted"}`}
                >
                  <Icon className="size-3" />
                  {count > 1 && count}
                </button>
              </li>
            ))}
          </ul>
        )}

        {translation && (
          <Translation translation={translation} onLanguage={translate} onClose={() => setTranslation(null)} />
        )}

        {message.status === "failed" && (
          <p role="alert" className="mt-1 flex flex-wrap items-center justify-end gap-x-2 text-xs font-semibold">
            <CircleAlert className="size-3.5" />
            <span>{message.error || "Not sent"}</span>
            <button type="button" onClick={() => handlers.retry(message)} className="cursor-pointer underline">
              Retry
            </button>
            <button type="button" onClick={() => handlers.discard(message)} className="cursor-pointer text-muted underline">
              Discard
            </button>
          </p>
        )}
      </div>
    </li>
  );
};

export default MessageBubble;
