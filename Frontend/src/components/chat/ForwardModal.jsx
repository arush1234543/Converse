import { useState } from "react";
import { Check, Forward } from "lucide-react";
import { otherPerson, summaryOf, titleOf } from "../../chat/format.js";
import Avatar from "./Avatar.jsx";
import ErrorNote from "./ErrorNote.jsx";
import Modal from "./Modal.jsx";
import useTask from "./useTask.js";
import { input, primaryButton } from "./styles.js";

const MAX = 5;

const ForwardModal = ({ message, conversations, me, actions, onClose, onDone }) => {
  const [query, setQuery] = useState("");
  const [chosen, setChosen] = useState([]);
  const { busy, error, run } = useTask();
  const needle = query.trim().toLowerCase();
  const options = conversations.filter(
    (c) => c.type !== "ai" && titleOf(c, me.id).toLowerCase().includes(needle),
  );

  const toggle = (id) =>
    setChosen((list) =>
      list.includes(id) ? list.filter((x) => x !== id) : list.length < MAX ? [...list, id] : list,
    );

  const send = () =>
    run(async () => {
      await actions.forward(message.id, chosen);
      onDone(chosen);
    });

  return (
    <Modal
      title="Forward to"
      onClose={onClose}
      footer={
        <button type="button" disabled={busy || !chosen.length} onClick={send} className={`${primaryButton} w-full`}>
          <Forward className="size-4" />
          Forward{chosen.length > 0 && ` to ${chosen.length}`}
        </button>
      }
    >
      <ErrorNote>{error}</ErrorNote>
      <p className="mb-3 line-clamp-2 rounded-2xl bg-raised px-3 py-2 text-xs text-muted">{summaryOf(message, me.id)}</p>
      <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search chats" aria-label="Search chats" className={input} />
      <ul className="mt-2">
        {options.map((conversation) => {
          const person = conversation.type === "direct" ? otherPerson(conversation, me.id) : null;
          const on = chosen.includes(conversation.id);
          return (
            <li key={conversation.id}>
              <button type="button" aria-pressed={on} onClick={() => toggle(conversation.id)} className="flex w-full cursor-pointer items-center gap-3 rounded-2xl px-2 py-2 text-left hover:bg-raised">
                <Avatar id={person?.id ?? conversation.id} name={titleOf(conversation, me.id)} group={conversation.type === "group"} size="size-9" />
                <span className="min-w-0 flex-1 truncate text-sm font-semibold">{titleOf(conversation, me.id)}</span>
                <span className={`grid size-5 place-items-center rounded-full border ${on ? "border-accent bg-accent text-on-accent" : "border-line"}`}>
                  {on && <Check className="size-3" strokeWidth={3} />}
                </span>
              </button>
            </li>
          );
        })}
        {!options.length && <li className="px-2 py-4 text-sm text-muted">No chats to show.</li>}
      </ul>
    </Modal>
  );
};

export default ForwardModal;
