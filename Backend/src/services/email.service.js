import { Resend } from "resend";
import crypto from "crypto";

let resend; // created on first use, so the app can start without a key

const APP_NAME = "Converse";

const FONT =
  "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
// The same black, grey and white as the app.
const C = {
  page: "#f3f3f4",
  card: "#ffffff",
  ink: "#0a0a0b",
  muted: "#62626a",
  brand: "#111113",
  tint: "#efeff1",
  line: "#e3e3e6",
};

const escapeHtml = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (ch) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        ch
      ],
  );

// A chat bubble: the square bottom-left corner is the "tail".
const bubble = (content, { bg, color }) => `
  <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 10px;">
    <tr>
      <td style="background:${bg};color:${color};padding:14px 18px;border-radius:18px 18px 18px 4px;font-family:${FONT};font-size:15px;line-height:1.6;">
        ${content}
      </td>
    </tr>
  </table>`;

// Tables and inline styles keep the layout consistent across email clients.
const layout = ({ preview, body }) => `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="color-scheme" content="light">
</head>
<body style="margin:0;padding:0;background:${C.page};">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${preview}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${C.page};">
    <tr>
      <td align="center" style="padding:32px 12px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:480px;background:${C.card};border-radius:20px;">
          <tr>
            <td style="padding:28px 28px 0;font-family:${FONT};font-size:18px;font-weight:700;color:${C.brand};">
              ${APP_NAME}
            </td>
          </tr>
          <tr>
            <td style="padding:28px 28px 32px;font-family:${FONT};color:${C.ink};">
              ${body}
            </td>
          </tr>
          <tr>
            <td style="padding:18px 28px 24px;border-top:1px solid ${C.line};font-family:${FONT};font-size:12px;color:${C.muted};">
              © ${new Date().getFullYear()} ${APP_NAME}
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

const heading = (text) =>
  `<h1 style="margin:0 0 20px;font-size:26px;line-height:1.25;color:${C.ink};">${text}</h1>`;

const send = async (message) => {
  // Local development without a Resend key: print the email instead.
  if (!process.env.RESEND_API_KEY && process.env.NODE_ENV !== "production") {
    console.log(`[dev email] to=${message.to}\n${message.text}`);
    return null;
  }

  resend ??= new Resend(process.env.RESEND_API_KEY);
  const { data, error } = await resend.emails.send({
    from: process.env.EMAIL_FROM,
    ...message,
  });
  if (error) throw new Error(error.message);
  return data;
};

export function generateOTP() {
  return crypto.randomInt(100000, 1000000);
}

const OTP_COPY = {
  email_verification: {
    subject: "Verify your email address",
    title: "Verify your email",
    intro: "Here’s your code. Enter it in the app to finish signing up.",
    label: "verification code",
  },
  password_reset: {
    subject: "Reset your password",
    title: "Reset your password",
    intro: "Here’s your code. Enter it in the app to choose a new password.",
    label: "password reset code",
  },
};

export const sendOTPEmail = (email, otp, purpose = "email_verification") => {
  const copy = OTP_COPY[purpose];

  return send({
    to: email,
    subject: copy.subject,
    text: `Your ${APP_NAME} ${copy.label} is ${otp}. It expires in 5 minutes. Don't share it with anyone.`,
    html: layout({
      preview: `Your ${copy.label} expires in 5 minutes.`,
      body: `
        ${heading(copy.title)}
        ${bubble(copy.intro, { bg: C.tint, color: C.ink })}
        ${bubble(
          `<span style="font-size:36px;font-weight:700;letter-spacing:8px;white-space:nowrap;">${escapeHtml(otp)}</span>`,
          { bg: C.brand, color: "#ffffff" },
        )}
        <p style="margin:20px 0 0;font-size:13px;line-height:1.6;color:${C.muted};">
          The code expires in 5 minutes. Don’t share it with anyone.
          If you didn’t request it, you can ignore this email.
        </p>`,
    }),
  });
};

export const sendWelcomeEmail = (email, username) =>
  send({
    to: email,
    subject: `Welcome to ${APP_NAME}!`,
    text: `Welcome, ${username}! Your ${APP_NAME} account is ready. Find your friends and start a conversation.`,
    html: layout({
      preview: "Your account is ready. Start your first conversation.",
      body: `
        ${heading(`Welcome, ${escapeHtml(username)}`)}
        ${bubble("Your account is ready. We’re glad you’re here!", { bg: C.tint, color: C.ink })}
        ${bubble("Find your friends, start a conversation and share your moments.", { bg: C.tint, color: C.ink })}
        ${bubble("Who will you message first?", { bg: C.brand, color: "#ffffff" })}`,
    }),
  });
