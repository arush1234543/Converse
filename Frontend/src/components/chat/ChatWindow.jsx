import { useCallback, useState } from "react";
import { Link } from "react-router-dom";
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  Bell,
  BellOff,
  EllipsisVertical,
  Eraser,
  ListChecks,
  LogOut,
  Pencil,
  Phone,
  Search,
  Sparkles,
  Trash2,
  Upload,
  Users,
  Video,
} from "lucide-react";
import {
  activityLabel,
  memberCount,
  otherPerson,
  presenceLabel,
  titleOf,
} from "../../chat/format.js";
import { confirmAction } from "../ui/confirm.js";
import Menu from "../ui/Menu.jsx";
import Avatar from "./Avatar.jsx";
import ChatSearch from "./ChatSearch.jsx";
import Composer from "./Composer.jsx";
import Lightbox from "./Lightbox.jsx";
import MessageList from "./MessageList.jsx";
import PinnedBar from "./PinnedBar.jsx";
import RenameModal from "./RenameModal.jsx";
import { iconButton } from "./styles.js";

const MAX_FILES = 5;

// Rendered with a key per conversation, so drafts and replies don't leak across.
const ChatWindow = ({
  conversation,
  me,
  chat,
  target,
  onTarget,
  onCall,
  onInfo,
  onForward,
  onPoll,
  onAssistant,
  onAction,
  onError,
  onNotice,
}) => {
  const { actions, config } = chat;
  const id = conversation.id;
  const thread = chat.threads[id];
  const [replyTo, setReplyTo] = useState(null);
  const [editing, setEditing] = useState(null);
  const [files, setFiles] = useState([]);
  const [dragging, setDragging] = useState(false);
  const [searching, setSearching] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [view, setView] = useState(null); // picture open full screen
  const [unreadAtOpen] = useState(conversation.unreadCount ?? 0);

  const title = titleOf(conversation, me.id);
  const isGroup = conversation.type === "group";
  const isAi = conversation.type === "ai";
  const person = conversation.type === "direct" ? otherPerson(conversation, me.id) : null;
  const hint = activityLabel(chat.activity[id], conversation.participants, isGroup);

  const guard = (promise) => promise.catch((error) => onError(error.message));
  const loadAround = useCallback((messageId) => actions.loadAround(id, messageId), [actions, id]);
  const targetDone = useCallback(() => onTarget(null), [onTarget]);

  let subtitle;
  // On phones this header is the only place a lost connection can show.
  if (!chat.connected) subtitle = "Reconnecting…";
  else if (hint) subtitle = hint;
  else if (isAi) subtitle = config.ai ? "Private to you" : "AI is off on this server";
  else if (isGroup) {
    const online = conversation.participants.filter((p) => p.status && p.status !== "offline").length;
    subtitle = `${memberCount(conversation.participants.length)}, ${online} online`;
  } else subtitle = presenceLabel(person);

  const addFiles = (list) => {
    if (isAi) return;
    const max = config.maxUploadMb * 1024 * 1024;
    const good = list.filter((file) => {
      if (file.size > max) onError(`${file.name} is larger than ${config.maxUploadMb} MB.`);
      else if (!file.size) onError(`${file.name} is empty.`);
      return file.size > 0 && file.size <= max;
    });
    if (files.length + good.length > MAX_FILES) onError(`Up to ${MAX_FILES} files at a time.`);
    setFiles((current) =>
      [
        ...current,
        ...good.map((file) => ({
          key: `${file.name}-${file.size}-${Math.random()}`,
          file,
          preview: file.type.startsWith("image/") ? URL.createObjectURL(file) : null,
        })),
      ].slice(0, MAX_FILES),
    );
  };

  const removeFile = (key) =>
    setFiles((current) => {
      const gone = current.find((f) => f.key === key);
      if (gone?.preview) URL.revokeObjectURL(gone.preview);
      return current.filter((f) => f.key !== key);
    });

  const cancel = () => {
    setReplyTo(null);
    setEditing(null);
  };

  const send = (content, { announcement }) => {
    if (files.length) {
      files.forEach(({ file, preview }, i) => {
        if (preview) URL.revokeObjectURL(preview);
        actions.sendFile(id, file, {
          caption: i === 0 ? content : "",
          replyTo: i === 0 ? replyTo : null,
        });
      });
      setFiles([]);
    } else {
      actions.send(id, content, { replyTo, announcement });
    }
    setReplyTo(null);
  };

  const saveEdit = async (content) => {
    try {
      await actions.edit(editing.id, content);
      setEditing(null);
    } catch (error) {
      onError(error.message);
    }
  };

  const ask = async (options, task) => {
    if (await confirmAction(options)) guard(task());
  };

  const handlers = {
    reply: (message) => {
      setEditing(null);
      setReplyTo({
        id: message.id,
        senderName:
          message.senderType === "ai"
            ? "Converse AI"
            : message.sender?.id === me.id
              ? me.displayName
              : message.sender?.displayName,
        content: message.content,
        type: message.type,
        deleted: false,
      });
    },
    edit: (message) => {
      setReplyTo(null);
      setEditing(message);
    },
    forward: onForward,
    copy: (text) =>
      navigator.clipboard.writeText(text).then(
        () => onNotice("Copied."),
        () => onError("Couldn't copy."),
      ),
    pin: (message) => guard(actions.pin(message.id)),
    unpin: (message) => guard(actions.unpin(message.id)),
    deleteForMe: (message) =>
      ask(
        { title: "Delete for you?", body: "Other people will still see it.", action: "Delete" },
        () => actions.deleteForMe(message.id),
      ),
    deleteForEveryone: (message) =>
      ask(
        { title: "Delete for everyone?", body: "This can't be undone.", action: "Delete" },
        () => actions.deleteForEveryone(message.id),
      ),
    react: (messageId, kind) => guard(actions.react(messageId, kind)),
    retry: actions.retry,
    discard: actions.discard,
    vote: (messageId, optionIds) => guard(actions.vote(messageId, optionIds)),
    closePoll: (messageId) => guard(actions.closePoll(messageId)),
    jump: onTarget,
    transcribe: (messageId) => guard(actions.transcribe(messageId)),
    callAgain: (video) => onCall(id, video),
    view: setView,
    error: onError,
  };

  const menu = [
    isGroup && { label: "Group info", icon: Users, onClick: onInfo },
    isAi && { label: "Rename chat", icon: Pencil, onClick: () => setRenaming(true) },
    config.ai && { label: "Summarize chat", icon: ListChecks, onClick: () => onAssistant({ type: "summary", conversationId: id }) },
    config.ai && !isAi && { label: "Ask about this chat", icon: Sparkles, onClick: () => onAssistant({ type: "search", conversationId: id }) },
    {
      label: conversation.muted ? "Unmute" : "Mute",
      icon: conversation.muted ? Bell : BellOff,
      onClick: () => onAction("mute", conversation),
    },
    {
      label: conversation.archived ? "Unarchive" : "Archive",
      icon: conversation.archived ? ArchiveRestore : Archive,
      onClick: () => onAction("archive", conversation),
    },
    { label: "Clear messages", icon: Eraser, onClick: () => onAction("clear", conversation) },
    isGroup
      ? { label: "Leave group", icon: LogOut, onClick: () => onAction("leave", conversation) }
      : { label: "Delete chat", icon: Trash2, onClick: () => onAction("delete", conversation) },
  ];

  const Heading = isGroup ? "button" : "div";

  return (
    <section
      aria-label={`Chat with ${title}`}
      className="relative flex h-full min-h-0 min-w-0 flex-1 flex-col bg-surface"
      onDragOver={(e) => {
        if (isAi || !e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget) && setDragging(false)}
      onDrop={(e) => {
        if (!e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        setDragging(false);
        addFiles([...e.dataTransfer.files]);
      }}
    >
      <header className="flex items-center gap-2 border-b border-line px-2 py-2 sm:px-4">
        <Link to="/" aria-label="Back to chats" className={`md:hidden ${iconButton}`}>
          <ArrowLeft className="size-5" />
        </Link>
        <Heading
          {...(isGroup && { type: "button", onClick: onInfo, title: "Group info" })}
          className={`flex min-w-0 flex-1 items-center gap-3 text-left ${isGroup ? "cursor-pointer" : ""}`}
        >
          <Avatar
            id={person?.id ?? id}
            name={title}
            group={isGroup}
            ai={isAi}
            status={person?.status}
          />
          <span className="min-w-0">
            <h2 className="truncate font-display text-[15px] font-semibold leading-tight">{title}</h2>
            <p className={`truncate text-xs ${hint ? "font-semibold italic" : "text-muted"}`}>{subtitle}</p>
          </span>
        </Heading>
        {!isAi && (
          <>
            <button type="button" onClick={() => onCall(id, false)} aria-label="Start a voice call" title="Voice call" className={iconButton}>
              <Phone className="size-4.5" />
            </button>
            <button type="button" onClick={() => onCall(id, true)} aria-label="Start a video call" title="Video call" className={iconButton}>
              <Video className="size-4.5" />
            </button>
          </>
        )}
        <button
          type="button"
          onClick={() => setSearching((value) => !value)}
          aria-label="Search this chat"
          aria-pressed={searching}
          title="Search"
          className={`${iconButton} max-sm:hidden`}
        >
          <Search className="size-4.5" />
        </button>
        <Menu
          label="Chat options"
          icon={<EllipsisVertical className="size-4.5" />}
          className={iconButton}
          items={[
            { label: "Search this chat", icon: Search, onClick: () => setSearching(true) },
            ...menu,
          ]}
        />
      </header>

      {searching && (
        <ChatSearch
          conversationId={id}
          meId={me.id}
          onPick={(messageId) => {
            setSearching(false);
            onTarget(messageId);
          }}
          onClose={() => setSearching(false)}
        />
      )}
      <PinnedBar
        conversationId={id}
        version={chat.pinsVersion[id] ?? 0}
        loaded={thread?.messages}
        meId={me.id}
        onJump={onTarget}
        onUnpin={(messageId) => guard(actions.unpin(messageId))}
      />

      <MessageList
        conversation={conversation}
        me={me}
        thread={thread}
        activity={chat.activity[id]}
        assistant={chat.assistant[id]}
        unreadAtOpen={unreadAtOpen}
        target={target}
        ai={config.ai}
        onTargetDone={targetDone}
        onLoadOlder={actions.loadOlder}
        onLoadAround={loadAround}
        onSummarizeUnread={(since) => onAssistant({ type: "summary", conversationId: id, since })}
        onPrompt={(prompt) => actions.send(id, prompt)}
        onError={onError}
        handlers={handlers}
      />

      <Composer
        conversation={conversation}
        me={me}
        ai={config.ai}
        actions={actions}
        replyTo={replyTo}
        editing={editing}
        files={files}
        onAddFiles={addFiles}
        onRemoveFile={removeFile}
        onCancel={cancel}
        onSend={send}
        onSaveEdit={saveEdit}
        onPoll={onPoll}
        onVoice={({ file, duration, waveform }) => {
          actions.sendFile(id, file, { kind: "voice", duration, waveform, replyTo });
          setReplyTo(null);
        }}
        onError={onError}
      />

      {dragging && (
        <div className="pointer-events-none absolute inset-2 z-30 grid place-content-center gap-2 rounded-3xl border-2 border-dashed border-ink bg-surface/90 text-center">
          <Upload className="mx-auto size-8" />
          <p className="font-display font-semibold">Drop to attach</p>
          <p className="text-xs text-muted">Up to {config.maxUploadMb} MB each</p>
        </div>
      )}
      {view && <Lightbox view={view} onClose={() => setView(null)} onError={onError} />}
      {renaming && (
        <RenameModal
          name={conversation.name}
          onClose={() => setRenaming(false)}
          onSave={(name) => {
            setRenaming(false);
            guard(actions.renameAiChat(id, name));
          }}
        />
      )}
    </section>
  );
};

export default ChatWindow;
