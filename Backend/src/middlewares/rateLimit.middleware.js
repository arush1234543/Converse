import { rateLimit } from "express-rate-limit";

// Slows down password and OTP guessing, and stops the email endpoints being
// used to flood someone's inbox. Counted per IP address.
export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: Number(process.env.AUTH_RATE_LIMIT) || 50,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many attempts. Please wait a few minutes and try again.",
  },
});

// AI requests cost money: counted per signed-in person.
export const aiLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 20,
  keyGenerator: (req) => req.user.id,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: {
    success: false,
    message: "That's a lot of AI requests. Please wait a minute.",
  },
});
