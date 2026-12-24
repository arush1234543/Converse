import { Link } from "react-router-dom";
import {
  Archive,
  ArchiveRestore,
  Bell,
  BellOff,
  EllipsisVertical,
  Eraser,
  Trash2,
} from "lucide-react";
import Avatar from "./Avatar.jsx";
import Menu from "../ui/Menu.jsx";
import {
  activityLabel,
  listTime,
  otherPerson,
  previewOf,
  titleOf,
} from "../../chat/format.js";

const ConversationItem = ({ conversation, me, active, activity, onAction }) => {
  const title = titleOf(conversation, me.id);
  const { type } = conversation;
  const person = type === "direct" ? otherPerson(conversation, me.id) : null;
  const last = conversation.lastMessage;
  // The open chat is being read, so it doesn't need a badge.
  const unread = active ? 0 : conversation.unreadCount;
  const hint = activityLabel(activity, conversation.participants, type === "group");

  return (
    <li className="group/item relative">
      <Link
        to={`/c/${conversation.id}`}
        aria-current={active ? "page" : undefined}
        className={`flex items-center gap-3 rounded-2xl px-3 py-2.5 transition-colors ${active ? "bg-raised" : "hover:bg-raised/60"}`}
      >
        <Avatar
          id={person?.id ?? conversation.id}
          name={title}
          group={type === "group"}
          ai={type === "ai"}
          status={person?.status}
          size="size-11"
        />
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline justify-between gap-2">
            <span className={`truncate text-sm ${unread ? "font-bold" : "font-semibold"}`}>
              {title}
            </span>
            {last && (
              <span className="shrink-0 text-[11px] text-muted md:group-focus-within/item:invisible md:group-hover/item:invisible">
                {listTime(last.createdAt)}
              </span>
            )}
          </span>
          <span className="flex items-center justify-between gap-2">
            <span
              className={`truncate text-[13px] ${hint ? "italic text-ink" : unread ? "font-semibold text-ink" : "text-muted"}`}
            >
              {hint || previewOf(conversation, me.id)}
            </span>
            <span className="flex shrink-0 items-center gap-1.5">
              {conversation.muted && (
                <BellOff aria-label="Muted" className="size-3.5 text-faint" />
              )}
              {unread > 0 && (
                <span
                  aria-label={`${unread} unread`}
                  className="grid h-5 min-w-5 place-items-center rounded-full bg-accent px-1.5 text-[11px] font-bold text-on-accent"
                >
                  {unread > 99 ? "99+" : unread}
                </span>
              )}
            </span>
          </span>
        </span>
      </Link>

      <Menu
        label={`Options for ${title}`}
        icon={<EllipsisVertical className="size-4" />}
        className="absolute right-2 top-1.5 hidden size-6 cursor-pointer place-items-center rounded-full border border-line bg-surface text-muted hover:text-ink aria-expanded:grid md:group-focus-within/item:grid md:group-hover/item:grid"
        items={[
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
          {
            label: "Clear messages",
            icon: Eraser,
            onClick: () => onAction("clear", conversation),
          },
          type !== "group" && {
            label: "Delete chat",
            icon: Trash2,
            onClick: () => onAction("delete", conversation),
          },
        ]}
      />
    </li>
  );
};

export default ConversationItem;
