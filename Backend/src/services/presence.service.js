// Who is connected, what they're looking at, and what others may see of it.
// Kept in memory, which assumes a single server instance.
import User from "../models/User.model.js";
import { assertAppropriate, contactIds } from "./access.js";
import { emitToUsers } from "../socket/emitter.js";
import { HttpError } from "../utils/http.js";
import { PUBLIC_USER_FIELDS, presenceOf, publicUser } from "../utils/serialize.js";

const AVAILABILITY = ["available", "away", "busy", "invisible"];

const connections = new Map(); // userId -> Map(socketId -> conversation ids open)
const offlineTimers = new Map();

export const isConnected = (userId) => connections.has(userId);

export const isViewing = (userId, conversationId) =>
  [...(connections.get(userId)?.values() ?? [])].some((open) =>
    open.has(conversationId),
  );

export function setViewing(userId, socketId, conversationId, viewing) {
  const open = connections.get(userId)?.get(socketId);
  if (!open) return;
  if (viewing) open.add(conversationId);
  else open.delete(conversationId);
}

const visible = (user) => user.availability !== "invisible";

async function announceOnline(userId) {
  const user = await User.findByIdAndUpdate(
    userId,
    { status: "online" },
    { returnDocument: "after" },
  );
  if (!user || !visible(user)) return;
  emitToUsers(await contactIds(userId), "user:online", {
    userId,
    status: presenceOf(user),
    statusText: user.statusText,
  });
}

async function announceOffline(userId) {
  const user = await User.findById(userId);
  if (!user) return;
  user.status = "offline";
  if (visible(user)) user.lastSeen = new Date();
  await user.save();
  if (!visible(user)) return;

  const contacts = await contactIds(userId);
  emitToUsers(contacts, "user:offline", { userId, lastSeen: user.lastSeen });
  emitToUsers(contacts, "user:last-seen", { userId, lastSeen: user.lastSeen });
}

export async function onlineContacts(userId) {
  const ids = (await contactIds(userId)).filter(isConnected);
  const users = await User.find({ _id: { $in: ids } }).select(PUBLIC_USER_FIELDS);
  return users
    .map(publicUser)
    .filter((user) => user.status !== "offline")
    .map(({ id, status, statusText }) => ({ userId: id, status, statusText }));
}

export async function connected(userId, socket) {
  clearTimeout(offlineTimers.get(userId));
  offlineTimers.delete(userId);

  const first = !connections.has(userId);
  if (first) connections.set(userId, new Map());
  connections.get(userId).set(socket.id, new Set());

  if (first) await announceOnline(userId);
  socket.emit("user:online-users", { users: await onlineContacts(userId) });
}

export function disconnected(userId, socketId) {
  const sockets = connections.get(userId);
  sockets?.delete(socketId);
  if (!sockets || sockets.size) return;
  connections.delete(userId);

  // A short delay, so reloading the page doesn't flash "offline".
  const delay = Number(process.env.PRESENCE_OFFLINE_DELAY_MS ?? 3000);
  const timer = setTimeout(() => {
    offlineTimers.delete(userId);
    announceOffline(userId).catch(console.error);
  }, delay);
  timer.unref();
  offlineTimers.set(userId, timer);
}

export async function setStatus(userId, { availability, statusText }) {
  const user = await User.findById(userId);
  if (!user) throw new HttpError(404, "User not found.");
  const wasVisible = visible(user);

  if (availability !== undefined) {
    if (!AVAILABILITY.includes(availability)) {
      throw new HttpError(400, "Unknown status.");
    }
    user.availability = availability;
  }
  if (statusText !== undefined) {
    const text = typeof statusText === "string" ? statusText.trim() : null;
    if (text === null || text.length > 80) {
      throw new HttpError(400, "Status must be 80 characters or less.");
    }
    if (text && text !== user.statusText) {
      await assertAppropriate(text, "bio", "status");
    }
    user.statusText = text;
  }
  // Going invisible looks like going offline right now.
  if (wasVisible && !visible(user)) user.lastSeen = new Date();
  await user.save();

  const view = publicUser(user);
  const update = {
    userId,
    status: view.status,
    statusText: view.statusText,
    lastSeen: view.lastSeen,
  };
  emitToUsers(await contactIds(userId), "user:status", update);
  emitToUsers([userId], "user:status", {
    ...update,
    availability: user.availability,
  });
  return { ...update, availability: user.availability };
}

export async function lastSeenOf(requesterId, userId) {
  if (!(await contactIds(requesterId)).includes(userId)) {
    throw new HttpError(404, "User not found.");
  }
  const user = await User.findById(userId).select(PUBLIC_USER_FIELDS);
  if (!user) throw new HttpError(404, "User not found.");
  const { status, lastSeen } = publicUser(user);
  return { userId, status, lastSeen };
}
