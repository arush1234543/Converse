const isProduction = () => process.env.NODE_ENV === "production";

// Browser origins allowed to call the API. Not needed when the backend serves
// the built frontend itself (same origin).
export const allowedOrigins = () =>
  (process.env.FRONTEND_URL || process.env.CLIENT_URL || "")
    .split(",")
    .map((origin) => origin.trim().replace(/\/$/, ""))
    .filter(Boolean);

export function validateEnv() {
  const required = ["MONGO_URI", "JWT_ACCESS_SECRET", "JWT_REFRESH_SECRET"];
  if (isProduction()) {
    required.push("RESEND_API_KEY", "EMAIL_FROM", "GROQ_API_KEY");
  }

  const missing = required.filter((key) => !process.env[key]);
  if (missing.length) {
    throw new Error(`Missing environment variables: ${missing.join(", ")}`);
  }

  if (!process.env.RESEND_API_KEY) {
    console.warn(
      "RESEND_API_KEY is not set: verification codes are printed here instead of emailed.",
    );
  }
  if (!process.env.GROQ_API_KEY) {
    console.warn("GROQ_API_KEY is not set: content moderation is turned off.");
  }
}
