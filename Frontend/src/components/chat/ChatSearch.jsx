import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { api } from "../../api/client.js";
import { listTime, summaryOf } from "../../chat/format.js";
import { iconButton, input } from "./styles.js";

// Words in this chat's messages, file names and voice transcripts.
const ChatSearch = ({ conversationId, meId, onPick, onClose }) => {
  const [query, setQuery] = useState("");
  const [result, setResult] = useState({ term: "", messages: [] });
  const term = query.trim();

  useEffect(() => {
    if (term.length < 2) return;
    const timer = setTimeout(async () => {
      try {
        const { data } = await api.get("/messages/search", {
          params: { q: term, conversationId },
        });
        setResult({ term, messages: data.messages });
      } catch {
        setResult({ term, messages: [] });
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [term, conversationId]);

  const ready = term.length >= 2 && result.term === term;

  return (
    <div role="search" className="border-b border-line bg-surface px-3 py-2 sm:px-4">
      <div className="flex items-center gap-1">
        <input
          type="search"
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => e.key === "Escape" && onClose()}
          placeholder="Search this chat"
          aria-label="Search this chat"
          className={input}
        />
        <button type="button" onClick={onClose} aria-label="Close search" className={iconButton}>
          <X className="size-4" />
        </button>
      </div>
      {ready && !result.messages.length && <p className="px-1 pt-2 text-xs text-muted">No matches.</p>}
      {ready && result.messages.length > 0 && (
        <ul className="mt-1 max-h-60 overflow-y-auto">
          {result.messages.map((message) => (
            <li key={message.id}>
              <button
                type="button"
                onClick={() => onPick(message.id)}
                className="block w-full cursor-pointer rounded-xl px-2 py-1.5 text-left hover:bg-raised"
              >
                <span className="flex justify-between gap-2 text-[11px] text-muted">
                  <span className="truncate font-semibold text-ink">
                    {message.sender?.id === meId ? "You" : message.sender?.displayName ?? "Converse AI"}
                  </span>
                  {listTime(message.createdAt)}
                </span>
                <span className="line-clamp-2 text-[13px]">
                  {message.transcript || summaryOf(message, meId)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

export default ChatSearch;
