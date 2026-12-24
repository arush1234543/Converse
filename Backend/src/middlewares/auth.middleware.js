import jwt from "jsonwebtoken";
import Session from "../models/Session.model.js";

// Used by both HTTP requests and socket connections.
// Returns null when the session behind the token has been revoked.
export async function authenticateAccessToken(token) {
  const decoded = jwt.verify(token, process.env.JWT_ACCESS_SECRET);

  if (!decoded.sub || !decoded.sid) return null;

  const session = await Session.exists({
    _id: decoded.sid,
    user: decoded.sub,
    revoked: false,
    expiresAt: { $gt: new Date() },
  });

  return session ? { id: decoded.sub, sessionId: decoded.sid } : null;
}

export async function protect(req, res, next) {
  try {
    const authorization = req.headers.authorization;

    if (!authorization?.startsWith("Bearer ")) {
      return res.status(401).json({
        success: false,
        message: "Authentication required.",
      });
    }

    const token = authorization.slice(7).trim();

    if (!token) {
      return res.status(401).json({
        success: false,
        message: "Access token is missing.",
      });
    }

    const user = await authenticateAccessToken(token);

    if (!user) {
      return res.status(401).json({
        success: false,
        message: "Session expired or revoked.",
      });
    }

    req.user = user;

    next();
  } catch (error) {
    return res.status(401).json({
      success: false,
      message: "Invalid or expired access token.",
    });
  }
}
