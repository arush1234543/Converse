import * as calls from "../../services/call.service.js";
import { LIMITS, on } from "../handle.js";

const STATE_EVENTS = [
  "call:mute",
  "call:unmute",
  "call:camera-on",
  "call:camera-off",
  "call:screen-share-start",
  "call:screen-share-stop",
];

export default function callHandlers(socket) {
  const { userId } = socket.data;
  const event = (name, handler, limit) =>
    on(socket, name, "call:error", handler, limit);
  // ICE candidates arrive in bursts.
  const signalling = { name: "signal", max: 500, windowMs: 10_000 };

  event(
    "call:initiate",
    (data) => calls.initiate(userId, socket.id, data),
    LIMITS.call,
  );
  event("call:accept", async ({ callId }) =>
    calls.accept(userId, socket.id, callId),
  );
  event("call:reject", async ({ callId }) => calls.reject(userId, callId));
  event("call:end", async ({ callId }) => calls.leave(userId, callId));

  for (const name of ["call:offer", "call:answer", "call:ice-candidate"]) {
    event(
      name,
      async (data) => calls.relay(userId, socket.id, name, data),
      signalling,
    );
  }
  for (const name of STATE_EVENTS) {
    event(name, async ({ callId }) =>
      calls.announce(userId, socket.id, name, callId),
    );
  }
}
