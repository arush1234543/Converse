import { useState } from "react";
import { LogIn, MessageSquare, Users, X } from "lucide-react";
import ErrorNote from "./ErrorNote.jsx";
import Modal from "./Modal.jsx";
import UserPicker from "./UserPicker.jsx";
import useTask from "./useTask.js";
import { input, primaryButton } from "./styles.js";

const TABS = [
  ["direct", "Person", MessageSquare],
  ["group", "Group", Users],
  ["join", "Join", LogIn],
];

const codeFrom = (value) => value.trim().split("/").filter(Boolean).pop() ?? "";

const NewChatModal = ({ actions, onOpen, onClose }) => {
  const [tab, setTab] = useState("direct");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [members, setMembers] = useState([]);
  const [code, setCode] = useState("");
  const { busy, error, run } = useTask();

  const open = (create) => run(async () => onOpen((await create()).id));
  const toggle = (user) =>
    setMembers((list) =>
      list.some((m) => m.id === user.id) ? list.filter((m) => m.id !== user.id) : [...list, user],
    );

  return (
    <Modal title="New chat" onClose={onClose}>
      <div role="tablist" className="mb-4 grid grid-cols-3 gap-1 rounded-2xl bg-raised p-1">
        {TABS.map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={`flex cursor-pointer items-center justify-center gap-2 rounded-xl py-1.5 text-sm font-semibold transition ${tab === id ? "bg-surface shadow-sm" : "text-muted"}`}
          >
            <Icon className="size-4" />
            {label}
          </button>
        ))}
      </div>
      <ErrorNote>{error}</ErrorNote>

      {tab === "direct" && <UserPicker onPick={(user) => open(() => actions.openDirect(user.id))} />}

      {tab === "group" && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            open(() => actions.createGroup({ name, description, memberIds: members.map((m) => m.id) }));
          }}
          className="space-y-2"
        >
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="Group name" aria-label="Group name" className={input} />
          <input value={description} onChange={(e) => setDescription(e.target.value)} maxLength={300} placeholder="Description (optional)" aria-label="Description" className={input} />
          {members.length > 0 && (
            <ul className="flex flex-wrap gap-1.5 py-1">
              {members.map((member) => (
                <li key={member.id}>
                  <button type="button" onClick={() => toggle(member)} aria-label={`Remove ${member.displayName}`} className="flex animate-message-in cursor-pointer items-center gap-1 rounded-full bg-accent py-1 pl-3 pr-2 text-xs font-semibold text-on-accent">
                    {member.displayName}
                    <X className="size-3" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <UserPicker onPick={toggle} selected={members.map((m) => m.id)} />
          <button type="submit" disabled={busy || !name.trim() || !members.length} className={`${primaryButton} w-full`}>
            Create group{members.length > 0 && ` with ${members.length}`}
          </button>
        </form>
      )}

      {tab === "join" && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            open(() => actions.joinGroup(codeFrom(code)));
          }}
          className="space-y-3"
        >
          <p className="text-sm text-muted">Paste an invite link or code from a group admin.</p>
          <input autoFocus value={code} onChange={(e) => setCode(e.target.value)} placeholder="Invite link or code" aria-label="Invite link or code" className={input} />
          <button type="submit" disabled={busy || !codeFrom(code)} className={`${primaryButton} w-full`}>
            Join group
          </button>
        </form>
      )}
    </Modal>
  );
};

export default NewChatModal;
