// Signalling for voice, video and screen-share calls. Audio and video flow
// directly between browsers (WebRTC mesh); the server only introduces them.
import crypto from "crypto";

import Conversation from "../models/Conversation.model.js";
import { participantIds, requireConversation } from "./access.js";
import { postCallMessage } from "./message.service.js";
import { emitToSockets, emitToUsers } from "../socket/emitter.js";
import { HttpError } from "../utils/http.js";

export const MAX_CALL_SIZE = 6; // a mesh call gets heavy beyond this
const ringMs = () => Number(process.env.CALL_RING_MS) || 35_000;

const calls = new Map(); // callId -> call
const callOf = new Map(); // userId -> callId they're in

export const iceServers = () => {
  try {
    const servers = JSON.parse(process.env.ICE_SERVERS || "null");
    if (Array.isArray(servers) && servers.length) return servers;
  } catch {
    console.warn("ICE_SERVERS is not valid JSON; using the default.");
  }
  return [{ urls: "stun:stun.l.google.com:19302" }];
};

const describe = (call) => ({
  callId: call.id,
  conversationId: call.conversationId,
  video: call.video,
  from: call.initiator,
  participants: [...call.joined.keys()],
});

const after = (call, action) => {
  clearTimeout(call.timer);
  call.timer = setTimeout(action, ringMs());
  call.timer.unref();
};

function finish(call, outcome) {
  if (!calls.delete(call.id)) return;
  clearTimeout(call.timer);
  for (const userId of call.joined.keys()) callOf.delete(userId);

  emitToUsers(call.members, "call:end", {
    callId: call.id,
    conversationId: call.conversationId,
    ended: true,
    outcome,
  });
  if (outcome === "missed") {
    emitToUsers([...call.ringing, call.initiator], "call:missed", {
      callId: call.id,
      conversationId: call.conversationId,
      from: call.initiator,
      video: call.video,
    });
  }

  const duration = call.answeredAt
    ? Math.round((Date.now() - call.answeredAt) / 1000)
    : 0;
  Conversation.findById(call.conversationId)
    .then(
      (conversation) =>
        conversation &&
        postCallMessage(conversation, {
          initiator: call.initiator,
          attended: [...call.attended],
          video: call.video,
          outcome,
          duration,
        }),
    )
    .catch((error) => console.error("Call log failed:", error.message));
}

export async function initiate(userId, socketId, { conversationId, video }) {
  const conversation = await requireConversation(conversationId, userId);
  if (conversation.type === "ai") {
    throw new HttpError(400, "You can't call the assistant.");
  }
  if (callOf.has(userId)) {
    throw new HttpError(409, "You're already in a call.");
  }
  // A group call already under way is joined, not duplicated.
  const running = [...calls.values()].find(
    (c) => c.conversationId === conversationId,
  );
  if (running) {
    return { callId: running.id, join: true, video: running.video };
  }

  const members = participantIds(conversation);
  const others = members.filter((id) => id !== userId);
  if (!others.length) throw new HttpError(400, "There's nobody else to call.");

  const free = others.filter((id) => !callOf.has(id));
  if (!free.length) {
    if (conversation.type !== "direct") {
      throw new HttpError(409, "Everyone is on another call.");
    }
    emitToUsers([userId], "call:busy", { conversationId, userId: others[0] });
    await postCallMessage(conversation, {
      initiator: userId,
      attended: [userId],
      video: Boolean(video),
      outcome: "busy",
      duration: 0,
    });
    return { busy: true };
  }

  const call = {
    id: crypto.randomUUID(),
    conversationId,
    video: Boolean(video),
    initiator: userId,
    members,
    joined: new Map([[userId, socketId]]), // userId -> the socket in the call
    attended: new Set([userId]),
    ringing: new Set(free),
    answeredAt: null,
  };
  calls.set(call.id, call);
  callOf.set(userId, call.id);
  emitToUsers(free, "call:incoming", describe(call));
  after(call, () => finish(call, "missed"));
  return { callId: call.id, video: call.video, ringing: free };
}

// Someone who connects while being rung should still hear it.
export function ringFor(userId, socket) {
  for (const call of calls.values()) {
    if (call.ringing.has(userId)) socket.emit("call:incoming", describe(call));
  }
}

function requireCall(userId, callId) {
  const call = calls.get(callId);
  if (!call || !call.members.includes(userId)) {
    throw new HttpError(404, "That call has ended.");
  }
  return call;
}

export function accept(userId, socketId, callId) {
  const call = requireCall(userId, callId);
  if (call.joined.has(userId)) {
    throw new HttpError(409, "You've already joined on another device.");
  }
  if (callOf.has(userId)) throw new HttpError(409, "You're already in a call.");
  if (call.joined.size >= MAX_CALL_SIZE) {
    throw new HttpError(409, `Calls hold up to ${MAX_CALL_SIZE} people.`);
  }

  const peers = [...call.joined.keys()];
  const peerSockets = [...call.joined.values()];
  call.joined.set(userId, socketId);
  call.attended.add(userId);
  call.ringing.delete(userId);
  callOf.set(userId, callId);
  if (!call.answeredAt) {
    call.answeredAt = Date.now();
    // Group calls: stop ringing whoever hasn't picked up after a while.
    after(call, () => {
      emitToUsers([...call.ringing], "call:missed", {
        callId,
        conversationId: call.conversationId,
        from: call.initiator,
        video: call.video,
      });
      call.ringing.clear();
    });
  }

  // Also stops the ringing on this person's other devices.
  emitToUsers([userId], "call:accept", { callId, userId });
  emitToSockets(peerSockets, "call:accept", { callId, userId });
  return {
    callId,
    peers,
    video: call.video,
    conversationId: call.conversationId,
  };
}

export function reject(userId, callId) {
  const call = requireCall(userId, callId);
  if (!call.ringing.delete(userId)) return;
  emitToUsers([userId], "call:reject", { callId, userId });
  emitToSockets([...call.joined.values()], "call:reject", { callId, userId });
  if (!call.answeredAt && !call.ringing.size) finish(call, "declined");
}

export function leave(userId, callId) {
  const call = calls.get(callId);
  if (!call) return;
  if (!call.joined.has(userId)) {
    if (call.ringing.has(userId)) reject(userId, callId);
    return;
  }
  call.joined.delete(userId);
  callOf.delete(userId);

  if (!call.answeredAt) return finish(call, "missed"); // the caller gave up
  if (call.joined.size <= 1) return finish(call, "ended");
  emitToSockets([...call.joined.values()], "call:end", {
    callId,
    userId,
    ended: false,
  });
}

export function leaveCallIn(userId, conversationId) {
  const call = calls.get(callOf.get(userId));
  if (call?.conversationId === conversationId) leave(userId, call.id);
}

export function socketGone(userId, socketId) {
  const call = calls.get(callOf.get(userId));
  if (call?.joined.get(userId) === socketId) leave(userId, call.id);
}

function requireJoined(userId, socketId, callId) {
  const call = requireCall(userId, callId);
  if (call.joined.get(userId) !== socketId) {
    throw new HttpError(409, "You're not in that call.");
  }
  return call;
}

// Offers, answers and ICE candidates go to one peer.
export function relay(userId, socketId, event, { callId, to, sdp, candidate }) {
  const call = requireJoined(userId, socketId, callId);
  const target = call.joined.get(to);
  if (!target) throw new HttpError(404, "They've left the call.");
  emitToSockets([target], event, { callId, from: userId, sdp, candidate });
}

// Mute, camera and screen-share changes go to everyone else in the call.
export function announce(userId, socketId, event, callId) {
  const call = requireJoined(userId, socketId, callId);
  const others = [...call.joined]
    .filter(([id]) => id !== userId)
    .map(([, socket]) => socket);
  emitToSockets(others, event, { callId, userId });
}
