// Lets services and controllers push real-time events without importing the
// socket server itself. Every socket joins `user:<id>` and `session:<id>`.

let io = null;

export const setIO = (server) => {
  io = server;
};

export const emitToUsers = (userIds, event, payload) => {
  // Guard matters: io.to([]) would broadcast to every connected socket.
  if (!io || !userIds.length) return;
  io.to(userIds.map((id) => `user:${id}`)).emit(event, payload);
};

export const emitToSockets = (socketIds, event, payload) => {
  if (!io || !socketIds.length) return;
  io.to(socketIds).emit(event, payload);
};

// Says why before hanging up, so the app can sign itself out cleanly.
const drop = (room) => {
  io?.in(room).emit("socket:disconnect", { reason: "signed_out" });
  io?.in(room).disconnectSockets(true);
};

export const disconnectSession = (sessionId) => drop(`session:${sessionId}`);

export const disconnectUser = (userId) => drop(`user:${userId}`);
