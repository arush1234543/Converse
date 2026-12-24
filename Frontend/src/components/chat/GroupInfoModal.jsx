import { useState } from "react";
import {
  Copy,
  EllipsisVertical,
  Link2,
  LogOut,
  MessageSquare,
  RefreshCw,
  ShieldMinus,
  ShieldPlus,
  Trash2,
  UserMinus,
  UserPlus,
} from "lucide-react";
import { memberCount, presenceLabel } from "../../chat/format.js";
import { confirmAction } from "../ui/confirm.js";
import Menu from "../ui/Menu.jsx";
import Avatar from "./Avatar.jsx";
import ErrorNote from "./ErrorNote.jsx";
import Modal from "./Modal.jsx";
import UserPicker from "./UserPicker.jsx";
import useTask from "./useTask.js";
import { iconButton, input, primaryButton, secondaryButton, sectionTitle } from "./styles.js";

const GroupInfoModal = ({ conversation, me, actions, onClose, onOpen, onNotice }) => {
  const [name, setName] = useState(conversation.name);
  const [description, setDescription] = useState(conversation.description);
  const [adding, setAdding] = useState(false);
  const [code, setCode] = useState(conversation.inviteCode ?? "");
  const { busy, error, run } = useTask();

  const id = conversation.id;
  const admin = conversation.admins.includes(me.id);
  const changed = name !== conversation.name || description !== conversation.description;
  const link = code && `${window.location.origin}/join/${code}`;

  const confirmThen = async (options, task) => {
    if (await confirmAction(options)) run(task);
  };

  const copy = () =>
    navigator.clipboard.writeText(link).then(
      () => onNotice("Invite link copied."),
      () => onNotice("Couldn't copy. Select the link and copy it."),
    );

  return (
    <Modal title="Group info" onClose={onClose}>
      <ErrorNote>{error}</ErrorNote>

      {admin ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            run(() => actions.updateGroup(id, { name, description }));
          }}
          className="space-y-2"
        >
          <input value={name} onChange={(e) => setName(e.target.value)} aria-label="Group name" maxLength={80} className={`${input} font-display text-base! font-semibold`} />
          <textarea value={description} onChange={(e) => setDescription(e.target.value)} aria-label="Description" placeholder="Description (optional)" maxLength={300} rows={2} className={`resize-none ${input}`} />
          {changed && (
            <button type="submit" disabled={busy || !name.trim()} className={primaryButton}>
              Save changes
            </button>
          )}
        </form>
      ) : (
        <div>
          <p className="font-display text-xl font-semibold wrap-anywhere">{conversation.name}</p>
          {conversation.description && <p className="mt-1 text-sm text-muted wrap-anywhere">{conversation.description}</p>}
        </div>
      )}

      {admin && (
        <section className="mt-5">
          <h3 className={sectionTitle}>Invite link</h3>
          {link ? (
            <div className="mt-2 flex items-center gap-1">
              <input readOnly value={link} aria-label="Invite link" onFocus={(e) => e.target.select()} className={`${input} text-muted`} />
              <button type="button" onClick={copy} aria-label="Copy invite link" title="Copy" className={iconButton}>
                <Copy className="size-4" />
              </button>
              <button
                type="button"
                disabled={busy}
                aria-label="Make a new link"
                title="Make a new link (the old one stops working)"
                className={iconButton}
                onClick={() => run(async () => setCode(await actions.inviteCode(id, true)))}
              >
                <RefreshCw className="size-4" />
              </button>
            </div>
          ) : (
            <button type="button" disabled={busy} onClick={() => run(async () => setCode(await actions.inviteCode(id)))} className={`${secondaryButton} mt-2`}>
              <Link2 className="size-4" />
              Create invite link
            </button>
          )}
        </section>
      )}

      <div className="mb-1 mt-5 flex items-center justify-between">
        <h3 className={sectionTitle}>{memberCount(conversation.participants.length)}</h3>
        {admin && (
          <button type="button" onClick={() => setAdding((v) => !v)} className="flex cursor-pointer items-center gap-1.5 text-sm font-semibold">
            <UserPlus className="size-4" />
            {adding ? "Done" : "Add people"}
          </button>
        )}
      </div>

      {adding && (
        <div className="mb-3 rounded-2xl border border-line p-3">
          <UserPicker
            exclude={conversation.participants.map((p) => p.id)}
            onPick={(user) => run(() => actions.addMembers(id, [user.id]))}
          />
        </div>
      )}

      <ul>
        {conversation.participants.map((person) => {
          const isAdmin = conversation.admins.includes(person.id);
          const self = person.id === me.id;
          return (
            <li key={person.id} className="flex items-center gap-3 py-2">
              <Avatar id={person.id} name={person.displayName} status={self ? undefined : person.status} size="size-9" />
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-2 text-sm font-semibold">
                  <span className="truncate">{self ? "You" : person.displayName}</span>
                  {isAdmin && (
                    <span className="rounded-md border border-line px-1.5 text-[10px] font-bold uppercase tracking-wider text-muted">
                      Admin
                    </span>
                  )}
                </p>
                <p className="truncate text-xs text-muted">
                  @{person.username}
                  {!self && `, ${presenceLabel(person).toLowerCase()}`}
                </p>
              </div>
              {!self && (
                <Menu
                  label={`Options for ${person.displayName}`}
                  icon={<EllipsisVertical className="size-4" />}
                  className={iconButton}
                  items={[
                    {
                      label: "Send a message",
                      icon: MessageSquare,
                      onClick: () => run(async () => onOpen((await actions.openDirect(person.id)).id)),
                    },
                    admin && {
                      label: isAdmin ? "Remove as admin" : "Make admin",
                      icon: isAdmin ? ShieldMinus : ShieldPlus,
                      onClick: () => run(() => (isAdmin ? actions.demote : actions.promote)(id, person.id)),
                    },
                    admin && {
                      label: "Remove from group",
                      icon: UserMinus,
                      strong: true,
                      onClick: () =>
                        confirmThen(
                          { title: `Remove ${person.displayName}?`, action: "Remove" },
                          () => actions.removeMember(id, person.id),
                        ),
                    },
                  ]}
                />
              )}
            </li>
          );
        })}
      </ul>

      <div className="mt-4 flex flex-wrap gap-2 border-t border-line pt-4">
        <button
          type="button"
          disabled={busy}
          className={secondaryButton}
          onClick={() =>
            confirmThen(
              { title: `Leave “${conversation.name}”?`, body: "You'll need an invite to come back.", action: "Leave" },
              () => actions.removeMember(id, me.id),
            )
          }
        >
          <LogOut className="size-4" />
          Leave group
        </button>
        {admin && (
          <button
            type="button"
            disabled={busy}
            className={secondaryButton}
            onClick={() =>
              confirmThen(
                { title: "Delete this group?", body: "Messages and files are removed for everyone.", action: "Delete group" },
                () => actions.deleteGroup(id),
              )
            }
          >
            <Trash2 className="size-4" />
            Delete group
          </button>
        )}
      </div>
    </Modal>
  );
};

export default GroupInfoModal;
