import { Server } from "socket.io";

import { authenticateAccessToken } from "../middlewares/auth.middleware.js";
import { allowedOrigins } from "../config/env.js";
import * as presence from "../services/presence.service.js";
import { markDelivered } from "../services/message.service.js";
import { abortSocketUploads } from "../services/media.service.js";
import { ringFor, socketGone } from "../services/call.service.js";
import { setIO } from "./emitter.js";
import accountHandlers from "./handlers/account.js";
import callHandlers from "./handlers/calls.js";
import conversationHandlers from "./handlers/conversations.js";
import mediaHandlers from "./handlers/media.js";
import messageHandlers from "./handlers/messages.js";

const initializeSocket = (server) => {
  const origins = allowedOrigins();
  const io = new Server(server, {
    cors: origins.length ? { origin: origins, credentials: true } : undefined,
  });
  setIO(io);

  io.use(async (socket, next) => {
    try {
      const user = await authenticateAccessToken(socket.handshake.auth?.token);
      if (!user) return next(new Error("unauthorized"));
      socket.data.userId = user.id;
      socket.data.sessionId = user.sessionId;
      next();
    } catch {
      next(new Error("unauthorized"));
    }
  });

  io.on("connection", (socket) => {
    const { userId, sessionId } = socket.data;
    socket.join([`user:${userId}`, `session:${sessionId}`]);

    messageHandlers(socket);
    conversationHandlers(socket);
    mediaHandlers(socket);
    callHandlers(socket);
    accountHandlers(socket);

    socket.on("disconnect", () => {
      presence.disconnected(userId, socket.id);
      abortSocketUploads(socket.id);
      socketGone(userId, socket.id);
    });

    presence
      .connected(userId, socket)
      .then(() => markDelivered(userId))
      .catch((error) => console.error("Connection setup failed:", error));
    ringFor(userId, socket);
  });

  return io;
};

export default initializeSocket;
