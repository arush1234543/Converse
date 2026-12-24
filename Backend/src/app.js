import express from "express";
import cookieParser from "cookie-parser";
import morgan from "morgan";
import cors from "cors";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import authRouter from './routes/auth.route.js'
import userRouter from './routes/user.route.js'
import conversationRouter from './routes/conversation.route.js'
import messageRouter from './routes/message.route.js'
import notificationRouter from './routes/notification.route.js'
import aiRouter from './routes/ai.route.js'
import { errorHandler } from './middlewares/error.middleware.js'
import { protect } from './middlewares/auth.middleware.js'
import { aiEnabled } from './services/ai.service.js'
import { maxUploadMb } from './services/media.service.js'
import { iceServers } from './services/call.service.js'
import { allowedOrigins } from './config/env.js'

const app = express();

// Behind a reverse proxy (Render, Railway, nginx...) set TRUST_PROXY=1 so that
// rate limiting sees the visitor's IP rather than the proxy's.
if (process.env.TRUST_PROXY) {
  app.set("trust proxy", Number(process.env.TRUST_PROXY) || process.env.TRUST_PROXY);
}

const origins = allowedOrigins();
if (origins.length) {
  app.use(cors({ origin: origins, credentials: true }));
}
app.use(cookieParser());
app.use(express.json());
app.use((req, res, next) => {
  req.body ??= {};
  next();
});
if (process.env.NODE_ENV !== "test") app.use(morgan("dev"));

app.use("/api/auth", authRouter)
app.use("/api/user", userRouter)
app.use("/api/conversations", conversationRouter)
app.use("/api/messages", messageRouter)
app.use("/api/notifications", notificationRouter)
app.use("/api/ai", aiRouter)
// What the app needs to know about this server.
app.get("/api/config", protect, (req, res) =>
  res.json({
    success: true,
    ai: aiEnabled(),
    maxUploadMb: maxUploadMb(),
    iceServers: iceServers(),
  }),
);
app.use("/api", (req, res) =>
  res.status(404).json({ success: false, message: "Not found." }),
);

// If the frontend has been built, serve it too: one server runs the whole app.
const dist = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../Frontend/dist",
);
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.use((req, res, next) => {
    if (req.method !== "GET") return next();
    res.sendFile("index.html", { root: dist });
  });
}

app.use(errorHandler);

export default app;
