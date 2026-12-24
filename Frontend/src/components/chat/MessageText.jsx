// Message text with links, mentions and a little formatting. Everything is
// rendered as React elements, never as HTML.
const TOKEN =
  /(https?:\/\/[^\s<>]*[^\s<>.,:;"')\]!?]|`[^`\n]+`|\*\*[^*\n]+\*\*|@[A-Za-z0-9_]{2,20})/g;
const FENCE = /```[\w+-]*\n?([\s\S]*?)(?:```|$)/g;

const inline = (text, mentionable) =>
  text.split(TOKEN).map((part, i, parts) => {
    if (i % 2 === 0) return part;
    if (part.startsWith("http")) {
      return (
        <a
          key={i}
          href={part}
          target="_blank"
          rel="noopener noreferrer"
          className="break-all underline underline-offset-2"
        >
          {part}
        </a>
      );
    }
    if (part.startsWith("`")) {
      return (
        <code key={i} className="rounded-md bg-current/10 px-1 py-0.5 font-mono text-[0.9em]">
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith("**")) return <strong key={i}>{part.slice(2, -2)}</strong>;

    const mention =
      !/[A-Za-z0-9_@]$/.test(parts[i - 1]) &&
      mentionable?.has(part.slice(1).toLowerCase());
    return mention ? (
      <span key={i} className="font-semibold underline decoration-dotted underline-offset-4">
        {part}
      </span>
    ) : (
      part
    );
  });

const MessageText = ({ text, mentionable }) =>
  text.split(FENCE).map((part, i) =>
    i % 2 ? (
      <pre key={i} className="my-1.5 overflow-x-auto rounded-xl bg-current/10 p-3 font-mono text-xs leading-5">
        <code>{part.replace(/\n$/, "")}</code>
      </pre>
    ) : (
      part && (
        <span key={i} className="whitespace-pre-wrap wrap-anywhere">
          {inline(part, mentionable)}
        </span>
      )
    ),
  );

export default MessageText;
