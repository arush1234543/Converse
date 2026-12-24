import { useEffect, useState } from "react";
import { Pin, PinOff } from "lucide-react";
import { api } from "../../api/client.js";
import { summaryOf } from "../../chat/format.js";
import { iconButton } from "./styles.js";

// Pinned messages, one at a time. Tapping shows it and moves to the next.
const PinnedBar = ({ conversationId, version, loaded, meId, onJump, onUnpin }) => {
  const [pins, setPins] = useState([]);
  const [index, setIndex] = useState(0);

  useEffect(() => {
    let alive = true;
    api
      .get(`/conversations/${conversationId}/pins`)
      .then(({ data }) => alive && setPins(data.messages))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [conversationId, version]);

  if (!pins.length) return null;
  const at = index % pins.length;
  // Show the latest text if the message is on screen and was edited.
  const pin = loaded?.find((m) => m.id === pins[at].id) ?? pins[at];

  return (
    <div className="flex items-center gap-2 border-b border-line bg-surface py-1 pl-4 pr-2 sm:pl-5">
      <Pin className="size-3.5 shrink-0" />
      <button
        type="button"
        onClick={() => {
          onJump(pin.id);
          setIndex(at + 1);
        }}
        className="min-w-0 flex-1 cursor-pointer text-left"
      >
        <span className="block text-[10px] font-bold uppercase tracking-wider text-muted">
          Pinned{pins.length > 1 && ` ${at + 1} of ${pins.length}`}
        </span>
        <span className="block truncate text-[13px]">
          {pin.sender?.displayName ?? "Converse AI"}: {summaryOf(pin, meId)}
        </span>
      </button>
      <button type="button" onClick={() => onUnpin(pin.id)} aria-label="Unpin" title="Unpin" className={iconButton}>
        <PinOff className="size-4" />
      </button>
    </div>
  );
};

export default PinnedBar;
