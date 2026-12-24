import { useEffect, useRef, useState } from "react";
import { LoaderCircle, Search } from "lucide-react";
import { api } from "../../api/client.js";
import { listTime, summaryOf, titleOf } from "../../chat/format.js";
import { AiMark } from "../Logo.jsx";
import ErrorNote from "./ErrorNote.jsx";
import MessageText from "./MessageText.jsx";
import Modal from "./Modal.jsx";
import useTask from "./useTask.js";
import { input, primaryButton } from "./styles.js";

const TITLES = {
  summary: "Chat summary",
  catchup: "What you missed",
  search: "Ask about your messages",
};

// Bullet lines become a list; everything else stays as paragraphs.
const Answer = ({ text }) => (
  <div className="space-y-2 text-sm leading-6">
    {text.split("\n").filter((line) => line.trim()).map((line, i) =>
      /^\s*[-*•]\s+/.test(line) ? (
        <p key={i} className="flex animate-message-in gap-3">
          <span className="mt-2.5 size-1.5 shrink-0 rounded-full bg-ink" />
          <span><MessageText text={line.replace(/^\s*[-*•]\s+/, "")} /></span>
        </p>
      ) : (
        <p key={i} className="animate-message-in"><MessageText text={line.replace(/^#+\s*/, "")} /></p>
      ),
    )}
  </div>
);

const AiModal = ({ request, conversations, me, onOpen, onClose }) => {
  const [query, setQuery] = useState("");
  const [result, setResult] = useState(null);
  const { busy, error, run } = useTask();
  const first = useRef(null); // so the request runs once
  const byId = Object.fromEntries(conversations.map((c) => [c.id, c]));

  useEffect(() => {
    if (request.type === "search") return;
    first.current ??=
      request.type === "catchup"
        ? api.post("/ai/catch-up")
        : api.post("/ai/summarize", { conversationId: request.conversationId, since: request.since });
    run(async () => {
      const { data } = await first.current;
      setResult(data);
    });
    // The request is fixed for the lifetime of the dialog.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const search = (e) => {
    e.preventDefault();
    setResult(null);
    run(async () => {
      const { data } = await api.post("/ai/search", { query, conversationId: request.conversationId });
      setResult(data);
    });
  };

  const subject = byId[request.conversationId];

  return (
    <Modal title={TITLES[request.type]} onClose={onClose} wide>
      <div className="mb-4 flex items-center gap-3">
        <AiMark className="size-9" />
        <p className="text-xs text-muted">
          {request.type === "catchup"
            ? "From your unread messages."
            : subject
              ? `Based on ${subject.type === "group" ? "messages in" : "your chat with"} ${titleOf(subject, me.id)}.`
              : "Across all your chats."}{" "}
          Answers can be wrong, so check what matters.
        </p>
      </div>
      <ErrorNote>{error}</ErrorNote>

      {request.type === "search" && (
        <form onSubmit={search} className="mb-4 flex gap-2">
          <input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} maxLength={200} placeholder="When is the trip? Who has the keys?" aria-label="Your question" className={input} />
          <button type="submit" disabled={busy || query.trim().length < 3} className={primaryButton}>
            <Search className="size-4" /> Ask
          </button>
        </form>
      )}

      {busy && (
        <p role="status" className="flex items-center gap-2 py-6 text-sm text-muted">
          <LoaderCircle className="size-4 animate-spin" /> Reading your messages…
        </p>
      )}

      {result && !busy && <Answer text={result.summary ?? result.answer ?? ""} />}

      {result?.matches?.length > 0 && (
        <ul className="mt-4 space-y-1 border-t border-line pt-3">
          {result.matches.map((message) => (
            <li key={message.id}>
              <button type="button" onClick={() => onOpen(message.conversationId, message.id)} className="block w-full cursor-pointer rounded-xl px-2 py-1.5 text-left hover:bg-raised">
                <span className="flex justify-between gap-2 text-[11px] text-muted">
                  <span className="truncate font-semibold text-ink">
                    {message.sender?.displayName ?? "Converse AI"}
                    {byId[message.conversationId] && ` in ${titleOf(byId[message.conversationId], me.id)}`}
                  </span>
                  {listTime(message.createdAt)}
                </span>
                <span className="line-clamp-2 text-[13px]">{message.transcript || summaryOf(message, me.id)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
};

export default AiModal;
