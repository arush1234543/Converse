import "dotenv/config";
import { connectDB } from "./src/database/database.js";
import app from "./src/app.js";
import http from 'http'
import initializeSocket from "./src/socket/socket.js";
import User from "./src/models/User.model.js";
import { validateEnv } from "./src/config/env.js";

const PORT = process.env.PORT || 3000;

try {
  validateEnv();
  await connectDB();

  // Nobody is connected yet: clear "online" flags left over from the last run.
  await User.updateMany(
    { status: "online" },
    { status: "offline", lastSeen: new Date() },
  );

  const server = http.createServer(app)
  initializeSocket(server)
  server.listen(PORT, () => {
    console.log(`Server is up on port ${PORT}`);
  });
} catch (err) {
  console.error(`Failed to start: ${err.message}`);
  process.exit(1);
}
