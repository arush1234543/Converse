import User from "../models/User.model.js";
import Conversation from "../models/Conversation.model.js";
import { assertAppropriate } from "../services/access.js";
import { emitToUsers } from "../socket/emitter.js";
import { HttpError } from "../utils/http.js";
import {
  PUBLIC_USER_FIELDS,
  publicUser,
  selfUser,
} from "../utils/serialize.js";
import { USERNAME_MESSAGE, USERNAME_PATTERN } from "../utils/validate.js";

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Tell the people you chat with that your profile changed.
async function announceProfile(user) {
  const ids = await Conversation.distinct("participants", {
    participants: user._id,
  });
  emitToUsers(ids.map(String), "user:updated", { user: publicUser(user) });
}

export async function searchUsers(req, res) {
  const query =
    typeof req.query.q === "string"
      ? req.query.q.trim().replace(/^@/, "")
      : "";

  if (query.length < 2 || query.length > 50) {
    return res.json({ success: true, users: [] });
  }

  const pattern = new RegExp(escapeRegex(query), "i");
  const users = await User.find({
    _id: { $ne: req.user.id },
    isEmailVerified: true,
    $or: [{ username: pattern }, { displayName: pattern }],
  })
    .select(PUBLIC_USER_FIELDS)
    .sort({ username: 1 })
    .limit(20);

  return res.json({ success: true, users: users.map(publicUser) });
}

export async function changeUsername(req, res) {
  const username =
    typeof req.body.username === "string" ? req.body.username.trim() : "";

  if (!USERNAME_PATTERN.test(username)) {
    throw new HttpError(400, USERNAME_MESSAGE);
  }

  const user = await User.findById(req.user.id);

  if (!user) throw new HttpError(404, "User not found.");
  if (user.username === username) {
    throw new HttpError(400, "This is already your username.");
  }
  if (await User.exists({ username, _id: { $ne: user._id } })) {
    throw new HttpError(409, "Username is already taken.");
  }

  await assertAppropriate(username, "username", "username");

  user.username = username;
  try {
    await user.save();
  } catch (error) {
    if (error.code === 11000) {
      throw new HttpError(409, "Username is already taken.");
    }
    throw error;
  }
  await announceProfile(user);

  return res.status(200).json({
    success: true,
    message: "Username updated successfully.",
    username: user.username,
  });
}

const textField = (value, label, min, max) => {
  const text = typeof value === "string" ? value.trim() : null;
  if (text === null || text.length < min || text.length > max) {
    throw new HttpError(
      400,
      min
        ? `${label} must be ${min}–${max} characters.`
        : `${label} must be ${max} characters or less.`,
    );
  }
  return text;
};

// Updates any of: displayName, name, bio, theme, messageModeration.
export async function updateProfile(req, res) {
  const { displayName, name, bio, theme, messageModeration } = req.body;
  const user = await User.findById(req.user.id);

  if (!user) throw new HttpError(404, "User not found.");

  if (displayName !== undefined) {
    const next = textField(displayName, "Display name", 2, 50);
    if (next !== user.displayName) {
      await assertAppropriate(next, "display_name", "display name");
      user.displayName = next;
    }
  }
  if (name !== undefined) {
    user.name = textField(name, "Name", 2, 100);
  }
  if (bio !== undefined) {
    const next = textField(bio, "Bio", 0, 160);
    if (next !== user.bio) {
      if (next) await assertAppropriate(next, "bio", "bio");
      user.bio = next;
    }
  }
  if (theme !== undefined) {
    if (theme !== "light" && theme !== "dark") {
      throw new HttpError(400, "Theme must be light or dark.");
    }
    user.settings.theme = theme;
  }
  if (messageModeration !== undefined) {
    user.settings.messageModeration = messageModeration === true;
  }

  const visibleToOthers =
    user.isModified("displayName") || user.isModified("bio");
  await user.save();
  if (visibleToOthers) await announceProfile(user);

  return res.json({
    success: true,
    message: "Profile updated.",
    user: selfUser(user),
  });
}
