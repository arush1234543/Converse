import { useState } from "react";
import { ChartNoAxesColumn, Check, Lock } from "lucide-react";

const PollCard = ({ message, me, people, canClose, onVote, onClose }) => {
  const [busy, setBusy] = useState(false);
  const { question, options, multiple, closed } = message.poll;
  const voters = new Set(options.flatMap((o) => o.votes)).size;
  const mine = options.filter((o) => o.votes.includes(me.id)).map((o) => o.id);

  const choose = async (id) => {
    const next = mine.includes(id)
      ? mine.filter((other) => other !== id)
      : multiple
        ? [...mine, id]
        : [id];
    setBusy(true);
    await onVote(message.id, next);
    setBusy(false);
  };

  return (
    <div className="w-72 max-w-full">
      <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider opacity-60">
        {closed ? <Lock className="size-3" /> : <ChartNoAxesColumn className="size-3" />}
        {closed ? "Poll closed" : multiple ? "Poll · pick any" : "Poll · pick one"}
      </p>
      <p className="mb-2 mt-1 font-display text-[15px] font-semibold wrap-anywhere">{question}</p>

      <ul className="space-y-1.5">
        {options.map((option) => {
          const chosen = mine.includes(option.id);
          const share = voters ? Math.round((option.votes.length / voters) * 100) : 0;
          const names = option.votes
            .map((id) => (id === me.id ? "You" : people[id]?.displayName ?? "Someone"))
            .join(", ");
          return (
            <li key={option.id}>
              <button
                type="button"
                disabled={closed || busy}
                aria-pressed={chosen}
                title={names || "No votes yet"}
                onClick={() => choose(option.id)}
                className="relative flex w-full cursor-pointer items-center gap-2 overflow-hidden rounded-xl border border-current/20 px-2.5 py-2 text-left text-[13px] disabled:cursor-default"
              >
                <span
                  className="absolute inset-y-0 left-0 bg-current/10 transition-[width] duration-500"
                  style={{ width: `${share}%` }}
                />
                <span
                  className={`relative grid size-4 shrink-0 place-items-center border-2 border-current ${multiple ? "rounded" : "rounded-full"}`}
                >
                  {chosen && <Check className="size-3" strokeWidth={4} />}
                </span>
                <span className="relative min-w-0 flex-1 wrap-anywhere">{option.text}</span>
                <span className="relative shrink-0 text-xs font-semibold tabular-nums">
                  {option.votes.length}
                </span>
              </button>
            </li>
          );
        })}
      </ul>

      <p className="mt-2 flex items-center justify-between text-[11px] opacity-70">
        {voters} {voters === 1 ? "person" : "people"} voted
        {canClose && !closed && (
          <button type="button" onClick={() => onClose(message.id)} className="cursor-pointer font-semibold underline underline-offset-4">
            Close poll
          </button>
        )}
      </p>
    </div>
  );
};

export default PollCard;
