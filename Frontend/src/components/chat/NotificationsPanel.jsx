import { useRef } from "react";
import {
  AtSign,
  Bell,
  ChartNoAxesColumn,
  CheckCheck,
  Megaphone,
  MessageSquare,
  PhoneMissed,
  SmilePlus,
  Users,
  X,
} from "lucide-react";
import { listTime } from "../../chat/format.js";
import { gsap, reducedMotion, useGSAP } from "../../lib/motion.js";
import { iconButton, sectionTitle } from "./styles.js";

const ICONS = {
  message: MessageSquare,
  mention: AtSign,
  reaction: SmilePlus,
  announcement: Megaphone,
  missed_call: PhoneMissed,
  poll: ChartNoAxesColumn,
};

// Slides over the chat list.
const NotificationsPanel = ({ notifications, actions, onOpen, onClose }) => {
  const ref = useRef(null);
  const { items, unread } = notifications;

  useGSAP(
    () => {
      if (reducedMotion()) return;
      gsap.from(ref.current, {
        xPercent: -8,
        autoAlpha: 0,
        duration: 0.3,
        ease: "power3.out",
        clearProps: "all",
      });
    },
    { scope: ref },
  );

  const open = (note) => {
    if (!note.isRead) actions.readNotification(note.id).catch(() => {});
    if (note.conversationId) onOpen(note.conversationId, note.messageId);
    onClose();
  };

  return (
    <div ref={ref} className="absolute inset-0 z-20 flex flex-col bg-surface">
      <header className="flex items-center gap-2 px-4 pb-2 pt-3">
        <h2 className="mr-auto font-display text-lg font-semibold">
          Notifications
        </h2>
        {unread > 0 && (
          <button
            type="button"
            onClick={() => actions.readAllNotifications().catch(() => {})}
            aria-label="Mark all as read"
            title="Mark all as read"
            className={iconButton}
          >
            <CheckCheck className="size-4" />
          </button>
        )}
        <button type="button" onClick={onClose} aria-label="Close notifications" className={iconButton}>
          <X className="size-4" />
        </button>
      </header>

      {!items.length && (
        <div className="m-auto flex flex-col items-center gap-3 p-6 text-center text-sm text-muted">
          <Bell className="size-8 text-faint" />
          Nothing new. Mentions, missed calls and messages show up here.
        </div>
      )}
      <p className={`px-5 pb-1 ${sectionTitle}`}>
        {items.length > 0 && (unread ? `${unread} unread` : "All read")}
      </p>
      <ul className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        {items.map((note) => {
          const Icon = ICONS[note.type] ?? Users;
          return (
            <li key={note.id} className="group/note flex items-start gap-1 rounded-2xl hover:bg-raised">
              <button
                type="button"
                onClick={() => open(note)}
                className="flex min-w-0 flex-1 cursor-pointer items-start gap-3 px-3 py-2.5 text-left"
              >
                <span className={`grid size-9 shrink-0 place-items-center rounded-full ${note.isRead ? "border border-line text-muted" : "bg-accent text-on-accent"}`}>
                  <Icon className="size-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className={`block text-sm ${note.isRead ? "" : "font-semibold"}`}>
                    {note.title}
                    {note.count > 1 && ` (${note.count})`}
                  </span>
                  <span className="line-clamp-2 text-[13px] text-muted">
                    {note.message !== note.title && note.message}
                  </span>
                  <span className="text-[11px] text-faint">{listTime(note.createdAt)}</span>
                </span>
              </button>
              <button
                type="button"
                onClick={() => actions.deleteNotification(note.id).catch(() => {})}
                aria-label="Delete notification"
                className="mr-2 mt-2.5 grid size-7 shrink-0 cursor-pointer place-items-center rounded-full text-faint opacity-100 hover:bg-surface hover:text-ink md:opacity-0 md:focus-visible:opacity-100 md:group-hover/note:opacity-100"
              >
                <X className="size-3.5" />
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
};

export default NotificationsPanel;
