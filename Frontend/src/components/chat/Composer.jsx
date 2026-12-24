import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  ArrowUp,
  ChartNoAxesColumn,
  Check,
  File as FileIcon,
  LoaderCircle,
  Megaphone,
  Mic,
  Paperclip,
  Pencil,
  Plus,
  Reply,
  Sparkles,
  Trash2,
  Undo2,
  WandSparkles,
  X,
} from "lucide-react";
import { api } from "../../api/client.js";
import { duration, fileSize, quoteOf } from "../../chat/format.js";
import { LANGUAGES, preferredLanguage, rememberLanguage } from "../../chat/languages.js";
import useRecorder from "../../chat/useRecorder.js";
import Menu from "../ui/Menu.jsx";
import { drafts } from "./drafts.js";
import { iconButton } from "./styles.js";

const MAX_LENGTH = 4000;

const TONES = [
  ["friendly", "Friendlier"],
  ["formal", "More formal"],
  ["shorter", "Shorter"],
  ["longer", "Longer"],
  ["clearer", "Clearer"],
];

const Banner = ({ icon: Icon, title, text, onClose }) => (
  <div className="mb-2 flex items-center gap-2.5 rounded-2xl bg-raised py-1.5 pl-3 pr-1.5 text-xs">
    <Icon className="size-4 shrink-0" />
    <span className="min-w-0 flex-1">
      <span className="block font-semibold">{title}</span>
      {text && <span className="block truncate text-muted">{text}</span>}
    </span>
    <button type="button" onClick={onClose} aria-label="Cancel" className={iconButton}>
      <X className="size-4" />
    </button>
  </div>
);

const Composer = ({
  conversation,
  me,
  ai,
  actions,
  replyTo,
  editing,
  files,
  onAddFiles,
  onRemoveFile,
  onCancel,
  onSend,
  onSaveEdit,
  onPoll,
  onVoice,
  onError,
}) => {
  const id = conversation.id;
  const textarea = useRef(null);
  const picker = useRef(null);
  const [text, setText] = useState(() => drafts.get(id) ?? "");
  const [editText, setEditText] = useState("");
  const [editingId, setEditingId] = useState(null);
  const [cursor, setCursor] = useState(0);
  const [picked, setPicked] = useState(0);
  const [dismissed, setDismissed] = useState(null); // a closed @ list
  const [announcing, setAnnouncing] = useState(false);
  const [rewriting, setRewriting] = useState(false);
  const [undo, setUndo] = useState(null);
  const [replies, setReplies] = useState({ for: null, list: [], loading: false });
  const { recording, start, stop } = useRecorder({ onFinish: onVoice, onError });

  if ((editing?.id ?? null) !== editingId) {
    setEditingId(editing?.id ?? null);
    setEditText(editing?.content ?? "");
  }
  const value = editing ? editText : text;
  const isGroup = conversation.type === "group";
  const isAi = conversation.type === "ai";
  const admin = isGroup && conversation.admins.includes(me.id);

  const change = (next) => {
    if (editing) return setEditText(next);
    setText(next);
    drafts.set(id, next);
    if (next.trim()) actions.notifyTyping(conversation);
    else actions.stopTyping();
  };

  // Grow with the text, up to about six lines.
  useLayoutEffect(() => {
    const el = textarea.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [value, recording]);

  // Don't pop up a phone keyboard just because a chat was opened.
  const context = editing?.id ?? replyTo?.id;
  useEffect(() => {
    if (context || window.matchMedia("(pointer: fine)").matches) {
      textarea.current?.focus();
    }
  }, [context]);

  const isRecording = Boolean(recording);
  useEffect(() => {
    if (!isRecording) return;
    actions.recording(id, true);
    return () => actions.recording(id, false);
  }, [isRecording, actions, id]);

  /* ------------------------------ mentions ------------------------------ */

  const typed = /(^|\s)@([A-Za-z0-9_]*)$/.exec(value.slice(0, cursor));
  const at = typed ? cursor - typed[2].length - 1 : -1;
  const query = typed?.[2].toLowerCase();
  const candidates =
    typed && at !== dismissed && !isAi
      ? [
          ...(isGroup ? conversation.participants.filter((p) => p.id !== me.id) : []),
          ...(ai ? [{ id: "ai", username: "ai", displayName: "Converse AI" }] : []),
        ]
          .filter(
            (p) =>
              p.username.toLowerCase().startsWith(query) ||
              p.displayName.toLowerCase().startsWith(query),
          )
          .slice(0, 6)
      : [];
  const highlighted = Math.min(picked, candidates.length - 1);

  const mention = (person) => {
    const start = `${value.slice(0, at)}@${person.username} `;
    change(start + value.slice(cursor));
    setCursor(start.length);
    setPicked(0);
    requestAnimationFrame(() => {
      textarea.current.focus();
      textarea.current.setSelectionRange(start.length, start.length);
    });
  };

  /* ------------------------------ assistant ----------------------------- */

  const transform = async (path, body) => {
    setRewriting(true);
    try {
      const { data } = await api.post(path, { text: value, ...body });
      setUndo(value);
      change(data.text.slice(0, MAX_LENGTH));
    } catch (error) {
      onError(error.message);
    } finally {
      setRewriting(false);
    }
  };

  const last = conversation.lastMessage;
  const canSuggest =
    ai && !isAi && !editing && !value && !recording && last &&
    last.type !== "system" && last.type !== "call" && last.sender?.id !== me.id;
  const shown = replies.for === last?.id ? replies : { list: [], loading: false };

  const suggest = async () => {
    setReplies({ for: last.id, list: [], loading: true });
    try {
      const { data } = await api.post("/ai/smart-replies", { conversationId: id });
      setReplies({ for: last.id, list: data.replies, loading: false });
    } catch (error) {
      setReplies({ for: null, list: [], loading: false });
      onError(error.message);
    }
  };

  /* ------------------------------- sending ------------------------------ */

  const ready = editing ? Boolean(value.trim() || editing.attachment) : Boolean(value.trim() || files.length);

  const submit = (e) => {
    e?.preventDefault();
    if (!ready) return;
    if (editing) return onSaveEdit(value.trim());
    actions.stopTyping();
    onSend(value.trim(), { announcement: announcing && !files.length });
    setText("");
    drafts.delete(id);
    setUndo(null);
    setAnnouncing(false);
    setReplies({ for: null, list: [], loading: false });
  };

  const onKeyDown = (e) => {
    if (candidates.length) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const step = e.key === "ArrowDown" ? 1 : -1;
        setPicked((highlighted + step + candidates.length) % candidates.length);
        return;
      }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        mention(candidates[highlighted]);
        return;
      }
      if (e.key === "Escape") return setDismissed(at);
    }
    // isComposing: don't send while an input method (e.g. Hindi) is mid-word.
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) submit(e);
    if (e.key === "Escape" && context) onCancel();
  };

  const record = () => {
    start();
    setUndo(null);
  };

  return (
    <form onSubmit={submit} className="relative border-t border-line bg-surface px-2 pb-2 pt-2 sm:px-4">
      {candidates.length > 0 && (
        <ul role="listbox" aria-label="Mention someone" className="absolute bottom-full left-4 z-20 mb-2 w-64 overflow-hidden rounded-2xl border border-line bg-surface p-1 shadow-2xl">
          {candidates.map((person, i) => (
            <li key={person.id} role="option" aria-selected={i === highlighted}>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => mention(person)}
                className={`flex w-full cursor-pointer items-baseline gap-2 rounded-xl px-3 py-1.5 text-left text-sm ${i === highlighted ? "bg-raised" : ""}`}
              >
                <span className="truncate font-semibold">{person.displayName}</span>
                <span className="truncate text-xs text-muted">@{person.username}</span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {(shown.loading || shown.list.length > 0) && (
        <div className="mb-2 flex gap-2 overflow-x-auto pb-0.5">
          {shown.loading && (
            <span className="flex items-center gap-2 text-xs text-muted">
              <LoaderCircle className="size-3.5 animate-spin" /> Thinking of replies…
            </span>
          )}
          {shown.list.map((reply) => (
            <button
              key={reply}
              type="button"
              onClick={() => {
                change(reply);
                textarea.current.focus();
              }}
              className="shrink-0 animate-message-in cursor-pointer rounded-full border border-line px-3 py-1.5 text-xs font-semibold hover:bg-raised"
            >
              {reply}
            </button>
          ))}
        </div>
      )}

      {editing && <Banner icon={Pencil} title="Editing message" text={editing.content} onClose={onCancel} />}
      {!editing && replyTo && (
        <Banner icon={Reply} title={`Replying to ${replyTo.senderName}`} text={quoteOf(replyTo)} onClose={onCancel} />
      )}
      {announcing && (
        <Banner icon={Megaphone} title="Announcement" text="Everyone in the group is notified." onClose={() => setAnnouncing(false)} />
      )}
      {undo !== null && value !== undo && (
        <button
          type="button"
          onClick={() => {
            change(undo);
            setUndo(null);
          }}
          className="mb-2 flex cursor-pointer items-center gap-1.5 rounded-full bg-raised px-3 py-1 text-xs font-semibold"
        >
          <Undo2 className="size-3.5" /> Undo AI change
        </button>
      )}

      {files.length > 0 && (
        <ul className="mb-2 flex gap-2 overflow-x-auto">
          {files.map(({ key, file, preview }) => (
            <li key={key} className="relative flex shrink-0 animate-message-in items-center gap-2 rounded-2xl border border-line p-1.5 pr-9 text-xs">
              {preview ? (
                <img src={preview} alt="" className="size-10 rounded-xl object-cover" />
              ) : (
                <span className="grid size-10 place-items-center rounded-xl bg-raised">
                  <FileIcon className="size-5" />
                </span>
              )}
              <span className="max-w-36">
                <span className="block truncate font-semibold">{file.name}</span>
                <span className="text-muted">{fileSize(file.size)}</span>
              </span>
              <button
                type="button"
                onClick={() => onRemoveFile(key)}
                aria-label={`Remove ${file.name}`}
                className="absolute right-1.5 top-1.5 cursor-pointer text-muted hover:text-ink"
              >
                <X className="size-4" />
              </button>
            </li>
          ))}
        </ul>
      )}

      {recording ? (
        <div className="flex items-center gap-3">
          <button type="button" onClick={() => stop(false)} aria-label="Discard recording" title="Discard" className={iconButton}>
            <Trash2 className="size-4.5" />
          </button>
          <div className="flex h-10 min-w-0 flex-1 items-center gap-3 rounded-full bg-raised px-4">
            <span className="size-2.5 shrink-0 animate-pulse rounded-full bg-ink" />
            <span role="timer" className="shrink-0 text-sm font-semibold tabular-nums">
              {duration(Math.floor(recording.seconds))}
            </span>
            <span aria-hidden="true" className="flex h-6 min-w-0 flex-1 items-center justify-end gap-0.5 overflow-hidden">
              {recording.levels.map((level, i) => (
                <span key={i} className="w-1 shrink-0 rounded-full bg-ink" style={{ height: 3 + Math.min(level * 2, 1) * 21 }} />
              ))}
            </span>
          </div>
          <button
            type="button"
            onClick={() => stop(true)}
            aria-label="Send voice message"
            className="grid size-10 shrink-0 cursor-pointer place-items-center rounded-full bg-accent text-on-accent"
          >
            <ArrowUp className="size-5" />
          </button>
        </div>
      ) : (
        <div className="flex items-end gap-1.5">
          {!isAi && !editing && (
            <>
              <input
                ref={picker}
                type="file"
                multiple
                hidden
                onChange={(e) => {
                  onAddFiles([...e.target.files]);
                  e.target.value = "";
                }}
              />
              <Menu
                label="Add"
                icon={<Plus className="size-5" />}
                className={`${iconButton} mb-0.5`}
                items={[
                  { label: "Photo or file", icon: Paperclip, onClick: () => picker.current.click() },
                  { label: "Poll", icon: ChartNoAxesColumn, onClick: onPoll },
                  admin && { label: "Announcement", icon: Megaphone, onClick: () => setAnnouncing(true) },
                ]}
              />
            </>
          )}

          <div className="flex min-w-0 flex-1 items-end rounded-3xl border border-line bg-surface transition-colors focus-within:border-ink">
            <textarea
              ref={textarea}
              rows={1}
              value={value}
              maxLength={MAX_LENGTH}
              placeholder={
                announcing ? "Write an announcement" : isAi ? "Ask Converse AI" : files.length ? "Add a caption" : "Message"
              }
              aria-label="Message"
              onChange={(e) => {
                change(e.target.value);
                setCursor(e.target.selectionStart);
                setDismissed(null);
              }}
              onSelect={(e) => setCursor(e.target.selectionStart)}
              onPaste={(e) => {
                const pasted = [...e.clipboardData.files];
                if (pasted.length && !isAi && !editing) {
                  e.preventDefault();
                  onAddFiles(pasted);
                }
              }}
              onKeyDown={onKeyDown}
              className="max-h-40 min-w-0 flex-1 resize-none bg-transparent px-4 py-2.5 text-sm leading-5 outline-none placeholder:text-faint"
            />
            {ai && value.trim() && (
              rewriting ? (
                <span role="status" aria-label="Rewriting" className="grid size-10 place-items-center">
                  <LoaderCircle className="size-4 animate-spin" />
                </span>
              ) : (
                <Menu
                  label="Writing help"
                  icon={<WandSparkles className="size-4" />}
                  className={`${iconButton} mb-0.5 mr-0.5`}
                  items={[
                    { label: "Fix grammar", icon: Check, onClick: () => transform("/ai/grammar") },
                    ...TONES.map(([tone, label]) => ({
                      label,
                      icon: Sparkles,
                      onClick: () => transform("/ai/rewrite", { tone }),
                    })),
                  ]}
                  header={(close) => (
                    <label className="flex items-center gap-2 border-b border-line px-2.5 pb-2 pt-1 text-xs font-semibold text-muted">
                      Translate to
                      <select
                        defaultValue=""
                        onChange={(e) => {
                          const language = e.target.value;
                          close();
                          rememberLanguage(language);
                          transform("/ai/translate", { language });
                        }}
                        className="min-w-0 flex-1 cursor-pointer rounded-lg border border-line bg-surface px-1 py-1 text-ink"
                      >
                        <option value="" disabled>
                          {preferredLanguage()}…
                        </option>
                        {LANGUAGES.map((language) => (
                          <option key={language}>{language}</option>
                        ))}
                      </select>
                    </label>
                  )}
                />
              )
            )}
            {canSuggest && !shown.list.length && !shown.loading && (
              <button type="button" onClick={suggest} aria-label="Suggest replies" title="Suggest replies" className={`${iconButton} mb-0.5 mr-0.5`}>
                <Sparkles className="size-4" />
              </button>
            )}
          </div>

          {ready || isAi || editing ? (
            <button
              type="submit"
              disabled={!ready}
              aria-label={editing ? "Save" : "Send"}
              className="grid size-10 shrink-0 cursor-pointer place-items-center rounded-full bg-accent text-on-accent transition active:scale-95 disabled:cursor-default disabled:opacity-30"
            >
              {editing ? <Check className="size-5" /> : <ArrowUp className="size-5" />}
            </button>
          ) : (
            <button
              type="button"
              onClick={record}
              aria-label="Record a voice message"
              title="Record a voice message"
              className="grid size-10 shrink-0 cursor-pointer place-items-center rounded-full bg-accent text-on-accent transition active:scale-95"
            >
              <Mic className="size-5" />
            </button>
          )}
        </div>
      )}

      {value.length > MAX_LENGTH - 500 && (
        <p className="mt-1 text-right text-[11px] text-muted">
          {value.length}/{MAX_LENGTH}
        </p>
      )}
    </form>
  );
};

export default Composer;
