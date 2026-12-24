export const otherPerson = (conversation, meId) =>
  conversation.participants.find((p) => p.id !== meId) ??
  conversation.participants[0];

export const titleOf = (conversation, meId) => {
  if (conversation.type === "group") return conversation.name;
  if (conversation.type === "ai") return conversation.name || "Converse AI";
  return otherPerson(conversation, meId)?.displayName ?? "Unknown";
};

// Formatters are costly to create, so each is made once.
const clock = new Intl.DateTimeFormat([], { hour: "numeric", minute: "2-digit" });
const shortDay = new Intl.DateTimeFormat([], { day: "numeric", month: "short" });
const fullDay = new Intl.DateTimeFormat([], { day: "numeric", month: "short", year: "numeric" });

export const clockTime = (date) => clock.format(new Date(date));

export const memberCount = (n) => `${n} ${n === 1 ? "member" : "members"}`;

export const sameDay = (a, b) =>
  new Date(a).toDateString() === new Date(b).toDateString();

export const dayLabel = (date) => {
  const day = new Date(date);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);

  if (sameDay(day, today)) return "Today";
  if (sameDay(day, yesterday)) return "Yesterday";
  return (day.getFullYear() === today.getFullYear() ? shortDay : fullDay).format(day);
};

export const listTime = (date) =>
  sameDay(date, new Date()) ? clockTime(date) : dayLabel(date);

export const STATUS_LABELS = {
  online: "Online",
  away: "Away",
  busy: "Busy",
  offline: "Offline",
};

export const presenceLabel = (user) => {
  if (user.status && user.status !== "offline") {
    const label = STATUS_LABELS[user.status];
    return user.statusText ? `${label} · ${user.statusText}` : label;
  }
  return user.lastSeen ? `Last seen ${listTime(user.lastSeen)}` : "Offline";
};

export const fileSize = (bytes) => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
};

export const duration = (seconds = 0) => {
  const whole = Math.round(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
};

export const callSummary = (call, mine) => {
  const kind = call.video ? "video call" : "voice call";
  const Kind = call.video ? "Video call" : "Voice call";
  if (call.outcome === "ended") return `${Kind}, ${duration(call.duration)}`;
  if (call.outcome === "declined") return `Declined ${kind}`;
  if (call.outcome === "busy") return `${Kind}, line busy`;
  return mine ? `${Kind}, no answer` : `Missed ${kind}`;
};

// One line describing a message, without the sender.
export const summaryOf = (message, meId) => {
  if (message.deleted) return "Message deleted";
  switch (message.type) {
    case "media":
      if (message.content) return message.content;
      if (message.attachment?.mime.startsWith("image/")) return "Photo";
      if (message.attachment?.mime.startsWith("video/")) return "Video";
      return message.attachment?.name ?? "File";
    case "voice":
      return "Voice message";
    case "poll":
      return `Poll: ${message.content}`;
    case "call":
      return callSummary(message.call, message.sender?.id === meId);
    default:
      return message.content;
  }
};

export const previewOf = (conversation, meId) => {
  const message = conversation.lastMessage;
  if (!message) {
    return conversation.type === "ai" ? "Ask me anything" : "No messages yet";
  }
  if (message.type === "system" || message.type === "call") {
    return summaryOf(message, meId);
  }

  let who = "";
  if (message.sender?.id === meId) who = "You: ";
  else if (conversation.type === "group") {
    who = `${message.sender?.displayName ?? "Converse AI"}: `;
  }
  return who + summaryOf(message, meId);
};

export const activityLabel = (activity, participants, isGroup) => {
  const entries = Object.entries(activity ?? {});
  if (!entries.length) return "";
  const verb = {
    typing: "typing",
    recording: "recording audio",
    uploading: "sending a file",
  }[entries[0][1]];
  if (!isGroup) return `${verb}…`;

  const names = entries
    .map(([id]) => participants.find((p) => p.id === id)?.displayName)
    .filter(Boolean);
  return names.length > 2
    ? `${names.length} people are typing…`
    : `${names.join(" and ")} ${names.length > 1 ? "are" : "is"} ${verb}…`;
};

// The line shown when a message quotes another.
export const quoteOf = (reply) =>
  reply.deleted
    ? "Message deleted"
    : reply.content ||
      { media: "Attachment", voice: "Voice message", poll: "Poll" }[reply.type] ||
      "Message";
