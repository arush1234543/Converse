import { Users } from "lucide-react";
import { AiMark } from "../Logo.jsx";
import StatusDot from "./StatusDot.jsx";

const SHADES = [
  "bg-zinc-900 text-zinc-50 dark:bg-zinc-100 dark:text-zinc-900",
  "bg-zinc-700 text-zinc-50 dark:bg-zinc-300 dark:text-zinc-900",
  "bg-zinc-500 text-white",
  "bg-zinc-300 text-zinc-900 dark:bg-zinc-700 dark:text-zinc-50",
  "bg-zinc-600 text-white dark:bg-zinc-400 dark:text-zinc-900",
  "bg-zinc-800 text-zinc-100 dark:bg-zinc-200 dark:text-zinc-900",
];

// The same person always gets the same shade.
const shadeFor = (id = "") =>
  SHADES[
    [...id].reduce((sum, char) => sum + char.charCodeAt(0), 0) % SHADES.length
  ];

const initials = (name = "") =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => [...word][0]?.toUpperCase() ?? "")
    .join("") || "?";

const Avatar = ({ id, name, status, group, ai, size = "size-10" }) => (
  <span className="relative inline-flex shrink-0">
    <span
      aria-hidden="true"
      className={`grid ${size} place-items-center rounded-full font-display text-[13px] font-semibold ${ai ? "border border-line bg-surface text-ink" : shadeFor(id)}`}
    >
      {ai ? (
        <AiMark className="size-3/5" title="" />
      ) : group ? (
        <Users className="size-[45%]" />
      ) : (
        initials(name)
      )}
    </span>
    {status && status !== "offline" && (
      <StatusDot status={status} className="absolute -bottom-0.5 -right-0.5" />
    )}
  </span>
);

export default Avatar;
