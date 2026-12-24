// Every client event goes through here: rate limit, run, acknowledge, and on
// failure also emit the matching "<area>:error" event.
import { HttpError } from "../utils/http.js";

const hits = new Map(); // key -> recent timestamps

function allow(key, max, windowMs) {
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((at) => now - at < windowMs);
  if (recent.length >= max) return false;
  recent.push(now);
  hits.set(key, recent);
  return true;
}

// Forget people who have gone quiet, so the map doesn't grow for ever.
setInterval(() => {
  const now = Date.now();
  for (const [key, times] of hits) {
    if (now - times.at(-1) > 60_000) hits.delete(key);
  }
}, 60_000).unref();

export const LIMITS = {
  send: {
    name: "send",
    windowMs: 10_000,
    get max() {
      return Number(process.env.SEND_RATE_LIMIT) || 30;
    },
  },
  typing: { name: "typing", max: 30, windowMs: 10_000 },
  upload: { name: "upload", max: 30, windowMs: 60_000 },
  call: { name: "call", max: 20, windowMs: 60_000 },
  ai: { name: "ai", max: 20, windowMs: 60_000 },
  action: { name: "action", max: 60, windowMs: 10_000 },
};

export function on(socket, event, errorEvent, handler, limit = LIMITS.action) {
  socket.on(event, async (...args) => {
    const ack = typeof args.at(-1) === "function" ? args.pop() : () => {};
    const payload = args[0] && typeof args[0] === "object" ? args[0] : {};
    try {
      const key = `${socket.data.userId}:${limit.name}`;
      if (limit.max && !allow(key, limit.max, limit.windowMs)) {
        throw new HttpError(429, "You're doing that too fast. Wait a moment.");
      }
      const result = await handler(payload);
      ack({ success: true, ...result });
    } catch (error) {
      if (!error.expose) console.error(`${event} failed:`, error);
      const message = error.expose
        ? error.message
        : "Something went wrong. Please try again.";
      ack({ success: false, message });
      socket.emit(errorEvent, {
        event,
        message,
        conversationId: payload.conversationId,
        clientMessageId: payload.clientMessageId,
      });
    }
  });
}
