
import bcrypt from "bcrypt";
import crypto from "crypto";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";

import User from "../models/User.model.js";
import Session from "../models/Session.model.js";
import OTP from "../models/OTP.model.js";

import { moderateContent } from "../services/moderation.service.js";
import {
  sendOTPEmail,
  sendWelcomeEmail,
} from "../services/email.service.js";
import { disconnectSession, disconnectUser } from "../socket/emitter.js";
import { selfUser } from "../utils/serialize.js";
import { USERNAME_MESSAGE, USERNAME_PATTERN } from "../utils/validate.js";

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

// Refresh tokens are long, random-signed strings, so a fast hash is right.
// (bcrypt only reads the first 72 bytes, which are identical for every token
// of the same user, so old tokens kept working after rotation.)
const hashToken = (token) =>
  crypto.createHash("sha256").update(token).digest("hex");

function refreshCookieOptions() {
  // Use COOKIE_SAMESITE=none when the frontend is on a different site.
  const sameSite = process.env.COOKIE_SAMESITE || "lax";

  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production" || sameSite === "none",
    sameSite,
    path: "/api/auth",
  };
}

function setRefreshCookie(res, refreshToken) {
  res.cookie("refreshToken", refreshToken, {
    ...refreshCookieOptions(),
    maxAge: SESSION_TTL_MS,
  });
}

function clearRefreshCookie(res) {
  res.clearCookie("refreshToken", refreshCookieOptions());
}

function createTokens(userId, sessionId) {
  const payload = {
    sub: userId.toString(),
    sid: sessionId.toString(),
  };

  const accessToken = jwt.sign(
    payload,
    process.env.JWT_ACCESS_SECRET,
    { expiresIn: "15m" },
  );

  const refreshToken = jwt.sign(
    payload,
    process.env.JWT_REFRESH_SECRET,
    // A unique id, so two tokens issued in the same second still differ.
    { expiresIn: "30d", jwtid: crypto.randomUUID() },
  );

  return { accessToken, refreshToken };
}

async function createOTP(user, purpose) {
  const otp = crypto.randomInt(100000, 1000000).toString();
  const otpHash = await bcrypt.hash(otp, 10);

  await OTP.updateMany(
    {
      user: user._id,
      purpose,
      used: false,
    },
    {
      $set: { used: true },
    },
  );

  await OTP.create({
    user: user._id,
    email: user.email,
    otpHash,
    purpose,
    expiresAt: new Date(Date.now() + 5 * 60 * 1000),
  });

  return otp;
}

async function verifyOTP(email, otp, purpose) {
  const record = await OTP.findOne({
    email,
    purpose,
    used: false,
    expiresAt: { $gt: new Date() },
    attempts: { $lt: 5 },
  })
    .sort({ createdAt: -1 })
    .select("+otpHash");

  if (!record) {
    return {
      valid: false,
      message: "Invalid or expired OTP.",
    };
  }

  const matches = await bcrypt.compare(otp, record.otpHash);

  if (!matches) {
    record.attempts += 1;

    if (record.attempts >= 5) {
      record.used = true;
    }

    await record.save();

    return {
      valid: false,
      message: "Invalid or expired OTP.",
    };
  }

  record.used = true;
  await record.save();

  return {
    valid: true,
    userId: record.user,
  };
}

export async function register(req, res) {
  try {
    const { username, email, password, name } = req.body;
    const displayName = req.body.displayName ?? req.body.displayname;

    if (
      typeof username !== "string" ||
      typeof email !== "string" ||
      typeof password !== "string" ||
      typeof name !== "string" ||
      typeof displayName !== "string"
    ) {
      return res.status(400).json({
        success: false,
        message: "All fields are required.",
      });
    }

    const normalizedUsername = username.trim();
    const normalizedEmail = email.trim().toLowerCase();
    const normalizedName = name.trim();
    const normalizedDisplayName = displayName.trim();

    if (!USERNAME_PATTERN.test(normalizedUsername)) {
      return res.status(400).json({
        success: false,
        message: USERNAME_MESSAGE,
      });
    }

    if (
      normalizedDisplayName.length < 2 ||
      normalizedDisplayName.length > 50
    ) {
      return res.status(400).json({
        success: false,
        message: "Display name must be between 2 and 50 characters.",
      });
    }

    if (
      normalizedName.length < 2 ||
      normalizedName.length > 100
    ) {
      return res.status(400).json({
        success: false,
        message: "Please enter a valid name.",
      });
    }

    if (password.length < 8 || password.length > 128) {
      return res.status(400).json({
        success: false,
        message: "Password must be between 8 and 128 characters.",
      });
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      return res.status(400).json({
        success: false,
        message: "Please enter a valid email address.",
      });
    }

    const existingUser = await User.findOne({
      $or: [
        { email: normalizedEmail },
        { username: normalizedUsername },
      ],
    });

    if (existingUser) {
      return res.status(409).json({
        success: false,
        message:
          existingUser.email === normalizedEmail
            ? "Email is already registered."
            : "Username is already taken.",
      });
    }

    const usernameCheck = await moderateContent(
      normalizedUsername,
      "username",
    );

    if (!usernameCheck.success) {
      return res.status(503).json({
        success: false,
        message: "Username moderation is temporarily unavailable.",
      });
    }

    if (usernameCheck.status === "inappropriate") {
      return res.status(400).json({
        success: false,
        message: "Inappropriate username",
      });
    }

    const displayNameCheck = await moderateContent(
      normalizedDisplayName,
      "display_name",
    );

    if (!displayNameCheck.success) {
      return res.status(503).json({
        success: false,
        message: "Display name moderation is temporarily unavailable.",
      });
    }

    if (displayNameCheck.status === "inappropriate") {
      return res.status(400).json({
        success: false,
        message: "Inappropriate Display name",
      });
    }

    const passwordHash = await bcrypt.hash(password, 12);

    const user = await User.create({
      username: normalizedUsername,
      displayName: normalizedDisplayName,
      name: normalizedName,
      email: normalizedEmail,
      passwordHash,
      isEmailVerified: false,
    });

    try {
      const otp = await createOTP(user, "email_verification");
      await sendOTPEmail(user.email, otp);
    } catch (error) {
      await OTP.deleteMany({ user: user._id });
      await User.findByIdAndDelete(user._id);

      return res.status(503).json({
        success: false,
        message: "Unable to send verification email. Please try again.",
      });
    }

    return res.status(201).json({
      success: true,
      message: "Account created. Please verify your email.",
      userId: user._id,
      email: user.email,
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "Email or username is already registered.",
      });
    }

    console.error("Register error:", error);

    return res.status(500).json({
      success: false,
      message: "Internal server error.",
    });
  }
}

export async function verifyEmail(req, res) {
  try {
    const { email, otp } = req.body;

    if (
      typeof email !== "string" ||
      typeof otp !== "string" ||
      !/^\d{6}$/.test(otp)
    ) {
      return res.status(400).json({
        success: false,
        message: "A valid email and 6-digit OTP are required.",
      });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const user = await User.findOne({ email: normalizedEmail });

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "Account not found.",
      });
    }

    if (user.isEmailVerified) {
      return res.status(400).json({
        success: false,
        message: "Email is already verified.",
      });
    }

    const result = await verifyOTP(
      normalizedEmail,
      otp,
      "email_verification",
    );

    if (
      !result.valid ||
      result.userId.toString() !== user._id.toString()
    ) {
      return res.status(400).json({
        success: false,
        message: result.message || "Invalid or expired OTP.",
      });
    }

    user.isEmailVerified = true;
    await user.save();

    try {
      await sendWelcomeEmail(user.email, user.username);
    } catch (error) {
      console.error("Welcome email error:", error);
    }

    return res.status(200).json({
      success: true,
      message: "Email verified successfully. You can now log in.",
    });
  } catch (error) {
    console.error("Verify email error:", error);

    return res.status(500).json({
      success: false,
      message: "Internal server error.",
    });
  }
}

export async function resendVerificationOTP(req, res) {
  try {
    const { email } = req.body;

    if (typeof email !== "string") {
      return res.status(400).json({
        success: false,
        message: "Email is required.",
      });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const user = await User.findOne({ email: normalizedEmail });

    if (!user || user.isEmailVerified) {
      return res.status(200).json({
        success: true,
        message: "If the account needs verification, an OTP will be sent.",
      });
    }

    const otp = await createOTP(user, "email_verification");
    await sendOTPEmail(user.email, otp);

    return res.status(200).json({
      success: true,
      message: "Verification OTP sent.",
    });
  } catch (error) {
    console.error("Resend OTP error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to resend OTP.",
    });
  }
}

export async function login(req, res) {
  try {
    const { email, username, password } = req.body;

    if (
      typeof password !== "string" ||
      (typeof email !== "string" && typeof username !== "string")
    ) {
      return res.status(400).json({
        success: false,
        message: "Email/username and password are required.",
      });
    }

    const identifier = (email || username).trim();

    if (!identifier || !password || password.length > 128) {
      return res.status(400).json({
        success: false,
        message: "Email/username and password are required.",
      });
    }

    const user = await User.findOne({
      $or: [
        { email: identifier.toLowerCase() },
        { username: identifier },
      ],
    }).select("+passwordHash");

    if (!user) {
      return res.status(401).json({
        success: false,
        message: "Invalid credentials.",
      });
    }

    const passwordMatches = await bcrypt.compare(
      password,
      user.passwordHash,
    );

    if (!passwordMatches) {
      return res.status(401).json({
        success: false,
        message: "Invalid credentials.",
      });
    }

    if (!user.isEmailVerified) {
      return res.status(403).json({
        success: false,
        message: "Please verify your email before logging in.",
        requiresEmailVerification: true,
      });
    }

    user.lastSeen = new Date();
    await user.save();

    const sessionId = new mongoose.Types.ObjectId();
    const { accessToken, refreshToken } = createTokens(user._id, sessionId);

    await Session.create({
      _id: sessionId,
      user: user._id,
      refreshTokenHash: hashToken(refreshToken),
      userAgent: req.get("user-agent") || null,
      ip: req.ip || null,
      expiresAt: new Date(Date.now() + SESSION_TTL_MS),
    });

    setRefreshCookie(res, refreshToken);

    return res.status(200).json({
      success: true,
      message: "Login successful.",
      accessToken,
      user: selfUser(user),
    });
  } catch (error) {
    console.error("Login error:", error);

    return res.status(500).json({
      success: false,
      message: "Internal server error.",
    });
  }
}

export async function refreshToken(req, res) {
  try {
    const oldRefreshToken = req.cookies?.refreshToken;

    if (!oldRefreshToken) {
      clearRefreshCookie(res);

      return res.status(401).json({
        success: false,
        message: "Refresh token is missing.",
      });
    }

    let decoded;

    try {
      decoded = jwt.verify(
        oldRefreshToken,
        process.env.JWT_REFRESH_SECRET,
      );
    } catch {
      clearRefreshCookie(res);

      return res.status(401).json({
        success: false,
        message: "Invalid or expired refresh token.",
      });
    }

    const presented = hashToken(oldRefreshToken);
    const { accessToken, refreshToken: newRefreshToken } = createTokens(
      decoded.sub,
      decoded.sid,
    );
    const active = {
      _id: decoded.sid,
      user: decoded.sub,
      revoked: false,
      expiresAt: { $gt: new Date() },
    };

    // Rotate only if this is still the current token. Doing it in one update
    // means two simultaneous requests can't both rotate it.
    const rotation = await Session.updateOne(
      { ...active, refreshTokenHash: presented },
      {
        refreshTokenHash: hashToken(newRefreshToken),
        previousTokenHash: presented,
        rotatedAt: new Date(),
        expiresAt: new Date(Date.now() + SESSION_TTL_MS),
      },
    );

    if (rotation.modifiedCount === 1) {
      setRefreshCookie(res, newRefreshToken);
      return res.status(200).json({ success: true, accessToken });
    }

    const session = await Session.findOne(active).select("+previousTokenHash");

    if (!session) {
      clearRefreshCookie(res);

      return res.status(401).json({
        success: false,
        message: "Session is invalid or expired.",
      });
    }

    // Another tab rotated this token a moment ago: let the request through and
    // leave the newer cookie alone.
    const graceMs = Number(process.env.REFRESH_REUSE_GRACE_MS ?? 20_000);
    if (
      session.previousTokenHash === presented &&
      Date.now() - session.rotatedAt < graceMs
    ) {
      return res.status(200).json({ success: true, accessToken });
    }

    // An old token was replayed, so assume it was stolen and end the session.
    session.revoked = true;
    session.revokedAt = new Date();
    await session.save();
    disconnectSession(decoded.sid);
    clearRefreshCookie(res);

    return res.status(401).json({
      success: false,
      message: "Refresh token is no longer valid.",
    });
  } catch (error) {
    console.error("Refresh token error:", error);

    clearRefreshCookie(res);

    return res.status(500).json({
      success: false,
      message: "Unable to refresh session.",
    });
  }
}

export async function logout(req, res) {
  try {
    const token = req.cookies?.refreshToken;

    if (token) {
      try {
        const decoded = jwt.verify(
          token,
          process.env.JWT_REFRESH_SECRET,
        );

        await Session.findOneAndUpdate(
          {
            _id: decoded.sid,
            user: decoded.sub,
          },
          {
            $set: {
              revoked: true,
              revokedAt: new Date(),
            },
          },
        );
        disconnectSession(decoded.sid);
      } catch {
        // An invalid cookie just gets cleared.
      }
    }

    clearRefreshCookie(res);

    return res.status(200).json({
      success: true,
      message: "Logged out successfully.",
    });
  } catch (error) {
    console.error("Logout error:", error);

    clearRefreshCookie(res);

    return res.status(500).json({
      success: false,
      message: "Unable to log out.",
    });
  }
}

export async function logoutAll(req, res) {
  try {
    const userId = req.user?.id;

    if (!userId) {
      return res.status(401).json({
        success: false,
        message: "Authentication required.",
      });
    }

    await Session.updateMany(
      {
        user: userId,
        revoked: false,
      },
      {
        $set: {
          revoked: true,
          revokedAt: new Date(),
        },
      },
    );

    disconnectUser(userId);
    clearRefreshCookie(res);

    return res.status(200).json({
      success: true,
      message: "All sessions have been logged out.",
    });
  } catch (error) {
    console.error("Logout all error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to log out all sessions.",
    });
  }
}

export async function getMe(req, res) {
  try {
    const user = await User.findById(req.user.id);

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "User not found.",
      });
    }

    return res.status(200).json({
      success: true,
      user: selfUser(user),
    });
  } catch (error) {
    console.error("Get me error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to fetch user.",
    });
  }
}

export async function forgotPassword(req, res) {
  try {
    const { email } = req.body;

    if (typeof email !== "string") {
      return res.status(400).json({
        success: false,
        message: "Email is required.",
      });
    }

    const normalizedEmail = email.trim().toLowerCase();

    const user = await User.findOne({
      email: normalizedEmail,
      isEmailVerified: true,
    });

    if (!user) {
      return res.status(200).json({
        success: true,
        message: "If the account exists, a reset OTP will be sent.",
      });
    }

    const otp = await createOTP(user, "password_reset");
    await sendOTPEmail(user.email, otp, "password_reset");

    return res.status(200).json({
      success: true,
      message: "If the account exists, a reset OTP will be sent.",
    });
  } catch (error) {
    console.error("Forgot password error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to process password reset.",
    });
  }
}

export async function resetPassword(req, res) {
  try {
    const { email, otp, newPassword } = req.body;

    if (
      typeof email !== "string" ||
      typeof otp !== "string" ||
      typeof newPassword !== "string" ||
      !/^\d{6}$/.test(otp)
    ) {
      return res.status(400).json({
        success: false,
        message: "Email, valid OTP and new password are required.",
      });
    }

    if (newPassword.length < 8 || newPassword.length > 128) {
      return res.status(400).json({
        success: false,
        message: "Password must be between 8 and 128 characters.",
      });
    }

    const normalizedEmail = email.trim().toLowerCase();

    const result = await verifyOTP(
      normalizedEmail,
      otp,
      "password_reset",
    );

    if (!result.valid) {
      return res.status(400).json({
        success: false,
        message: result.message,
      });
    }

    const user = await User.findOne({
      _id: result.userId,
      email: normalizedEmail,
    });

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "Account not found.",
      });
    }

    user.passwordHash = await bcrypt.hash(newPassword, 12);
    await user.save();

    await Session.updateMany(
      {
        user: user._id,
        revoked: false,
      },
      {
        $set: {
          revoked: true,
          revokedAt: new Date(),
        },
      },
    );

    disconnectUser(user._id.toString());
    clearRefreshCookie(res);

    return res.status(200).json({
      success: true,
      message: "Password reset successfully. Please log in again.",
    });
  } catch (error) {
    console.error("Reset password error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to reset password.",
    });
  }
}
