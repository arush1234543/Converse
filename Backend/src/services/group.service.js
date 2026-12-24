// Group chats: membership, roles, invite links.
import crypto from "crypto";

import Conversation from "../models/Conversation.model.js";
import Message from "../models/Message.model.js";
import User from "../models/User.model.js";
import {
  assertAppropriate,
  displayNames,
  isAdmin,
  isId,
  participantIds,
  requireGroup,
  requireGroupAdmin,
} from "./access.js";
import { broadcastConversation, getConversation } from "./conversation.service.js";
import { postSystemMessage } from "./message.service.js";
import { forgetConversation, notify } from "./notification.service.js";
import { removeFileIfUnused } from "./media.service.js";
import { leaveCallIn } from "./call.service.js";
import { emitToUsers } from "../socket/emitter.js";
import { HttpError } from "../utils/http.js";
import { toId } from "../utils/serialize.js";

const MAX_GROUP_SIZE = 100;

const groupName = (value) => {
  const name = typeof value === "string" ? value.trim() : "";
  if (!name || name.length > 80) {
    throw new HttpError(400, "Group name must be 1–80 characters.");
  }
  return name;
};

const groupDescription = (value = "") => {
  const text = typeof value === "string" ? value.trim() : null;
  if (text === null || text.length > 300) {
    throw new HttpError(400, "Description must be 300 characters or less.");
  }
  return text;
};

// Only verified accounts can be added to chats.
async function findMembers(memberIds, excludeIds = []) {
  const ids = Array.isArray(memberIds)
    ? [...new Set(memberIds.map(String))].filter((id) => !excludeIds.includes(id))
    : [];
  if (!ids.length) throw new HttpError(400, "Choose at least one person.");
  if (!ids.every(isId)) throw new HttpError(404, "User not found.");

  const users = await User.find({
    _id: { $in: ids },
    isEmailVerified: true,
  }).select("displayName");
  if (users.length !== ids.length) throw new HttpError(404, "User not found.");
  return users;
}

// Records what happened in the chat and refreshes it for everyone.
async function record(conversationId, actorId, text) {
  const conversation = await Conversation.findById(conversationId);
  await postSystemMessage(conversation, actorId, text);
  await broadcastConversation(conversationId);
}

const tell = (userIds, type, title, body, sender, conversation) =>
  notify(userIds, { type, title, body, sender, conversation, ignoreMute: true });

export async function createGroup(userId, { name, description, memberIds }) {
  const title = groupName(name);
  const about = groupDescription(description);
  const members = await findMembers(memberIds, [userId]);
  if (members.length + 1 > MAX_GROUP_SIZE) {
    throw new HttpError(400, `Groups can have up to ${MAX_GROUP_SIZE} people.`);
  }
  await assertAppropriate(title, "group_name", "group name");
  if (about) await assertAppropriate(about, "bio", "description");

  const conversation = await Conversation.create({
    type: "group",
    name: title,
    description: about,
    participants: [userId, ...members.map((member) => member._id)],
    admins: [userId],
    createdBy: userId,
  });

  const actor = await displayNames([userId]);
  await broadcastConversation(conversation._id, "conversation:created");
  await record(conversation._id, userId, `${actor} created the group`);
  await tell(
    members.map(toId),
    "group_invitation",
    `${actor} added you to ${title}`,
    about,
    userId,
    conversation,
  );
  return getConversation(userId, toId(conversation));
}

export async function updateGroup(userId, conversationId, { name, description }) {
  const conversation = await requireGroupAdmin(conversationId, userId);
  const changes = {};

  if (name !== undefined && groupName(name) !== conversation.name) {
    changes.name = groupName(name);
    await assertAppropriate(changes.name, "group_name", "group name");
  }
  if (
    description !== undefined &&
    groupDescription(description) !== conversation.description
  ) {
    changes.description = groupDescription(description);
    if (changes.description) {
      await assertAppropriate(changes.description, "bio", "description");
    }
  }

  if (Object.keys(changes).length) {
    await Conversation.updateOne({ _id: conversation._id }, changes);
    const actor = await displayNames([userId]);
    await record(
      conversation._id,
      userId,
      changes.name
        ? `${actor} renamed the group to “${changes.name}”`
        : `${actor} updated the group description`,
    );
    emitToUsers(participantIds(conversation), "group:update", {
      conversationId,
      ...changes,
    });
  }
  return getConversation(userId, conversationId);
}

async function destroyGroup(conversation) {
  const fileIds = await Message.distinct("attachment.fileId", {
    conversation: conversation._id,
  });
  await Message.deleteMany({ conversation: conversation._id });
  await conversation.deleteOne();
  await forgetConversation(conversation._id);
  for (const fileId of fileIds) await removeFileIfUnused(fileId);
}

export async function deleteGroup(userId, conversationId) {
  const conversation = await requireGroupAdmin(conversationId, userId);
  const members = participantIds(conversation);
  const actor = await displayNames([userId]);
  const { name } = conversation;

  for (const member of members) leaveCallIn(member, conversationId);
  await destroyGroup(conversation);

  emitToUsers(members, "group:delete", { conversationId, name, by: userId });
  emitToUsers(members, "conversation:deleted", { conversationId });
  await tell(members, "system", `${actor} deleted ${name}`, "", userId, null);
}

async function addToGroup(conversation, newIds) {
  await Conversation.updateOne(
    { _id: conversation._id },
    { $addToSet: { participants: { $each: newIds } } },
  );
  // New members can read the history without it all showing up as unread.
  await Message.updateMany(
    { conversation: conversation._id },
    { $addToSet: { readBy: { $each: newIds }, deliveredTo: { $each: newIds } } },
    { timestamps: false },
  );
  await broadcastConversation(conversation._id, "conversation:created", {
    only: newIds,
  });
}

export async function addMembers(userId, conversationId, memberIds) {
  const conversation = await requireGroupAdmin(conversationId, userId);
  const members = await findMembers(memberIds, participantIds(conversation));
  if (conversation.participants.length + members.length > MAX_GROUP_SIZE) {
    throw new HttpError(400, `Groups can have up to ${MAX_GROUP_SIZE} people.`);
  }
  const newIds = members.map(toId);
  await addToGroup(conversation, newIds);

  const actor = await displayNames([userId]);
  const added = members.map((member) => member.displayName).join(", ");
  await record(conversation._id, userId, `${actor} added ${added}`);
  emitToUsers(
    [...participantIds(conversation), ...newIds],
    "group:member-added",
    { conversationId, userIds: newIds, by: userId },
  );
  await tell(
    newIds,
    "group_invitation",
    `${actor} added you to ${conversation.name}`,
    conversation.description,
    userId,
    conversation,
  );
  return getConversation(userId, conversationId);
}

// Removing yourself is leaving the group; removing others needs admin rights.
export async function removeMember(userId, conversationId, memberId) {
  const leaving = memberId === userId;
  const conversation = leaving
    ? await requireGroup(conversationId, userId)
    : await requireGroupAdmin(conversationId, userId);

  const members = participantIds(conversation);
  if (!members.includes(memberId)) {
    throw new HttpError(404, "That person isn't in this group.");
  }

  const actor = await displayNames([userId]);
  const removed = leaving ? actor : await displayNames([memberId]);

  leaveCallIn(memberId, conversationId);
  conversation.participants.pull(memberId);
  conversation.admins.pull(memberId);
  conversation.mutedBy.pull(memberId);
  conversation.archivedBy.pull(memberId);

  emitToUsers(members, "group:member-removed", {
    conversationId,
    userId: memberId,
    by: userId,
  });

  if (!conversation.participants.length) {
    await destroyGroup(conversation);
    emitToUsers([memberId], "conversation:deleted", { conversationId });
    return;
  }

  // A group always keeps at least one admin.
  if (!conversation.admins.length) {
    conversation.admins.push(conversation.participants[0]);
  }
  await conversation.save();
  emitToUsers([memberId], "conversation:deleted", { conversationId });
  await record(
    conversation._id,
    userId,
    leaving ? `${actor} left` : `${actor} removed ${removed}`,
  );
  if (!leaving) {
    await tell(
      [memberId],
      "group_member_removed",
      `${actor} removed you from ${conversation.name}`,
      "",
      userId,
      null,
    );
  }
}

async function changeRole(userId, conversationId, memberId, makeAdmin) {
  const conversation = await requireGroupAdmin(conversationId, userId);
  if (!participantIds(conversation).includes(memberId)) {
    throw new HttpError(404, "That person isn't in this group.");
  }
  if (isAdmin(conversation, memberId) === makeAdmin) {
    return getConversation(userId, conversationId);
  }
  if (!makeAdmin && conversation.admins.length === 1) {
    throw new HttpError(400, "A group needs at least one admin.");
  }

  await Conversation.updateOne(
    { _id: conversation._id },
    makeAdmin
      ? { $addToSet: { admins: memberId } }
      : { $pull: { admins: memberId } },
  );
  const actor = await displayNames([userId]);
  const member = await displayNames([memberId]);
  await record(
    conversation._id,
    userId,
    makeAdmin
      ? `${actor} made ${member} an admin`
      : `${actor} removed ${member} as admin`,
  );
  emitToUsers(participantIds(conversation), "group:role-updated", {
    conversationId,
    userId: memberId,
    role: makeAdmin ? "admin" : "member",
    by: userId,
  });
  await tell(
    [memberId],
    makeAdmin ? "group_admin_promoted" : "group_admin_demoted",
    makeAdmin
      ? `You're now an admin of ${conversation.name}`
      : `You're no longer an admin of ${conversation.name}`,
    "",
    userId,
    conversation,
  );
  return getConversation(userId, conversationId);
}

export const promoteAdmin = (userId, conversationId, memberId) =>
  changeRole(userId, conversationId, memberId, true);

export const demoteAdmin = (userId, conversationId, memberId) =>
  changeRole(userId, conversationId, memberId, false);

/* ---------------------------- invite links ---------------------------- */

export async function inviteCode(userId, conversationId, { reset } = {}) {
  const conversation = await requireGroupAdmin(conversationId, userId);
  if (reset || !conversation.inviteCode) {
    conversation.inviteCode = crypto.randomBytes(9).toString("base64url");
    await conversation.save();
    await broadcastConversation(conversation._id);
  }
  return conversation.inviteCode;
}

export async function joinByInvite(userId, code) {
  const conversation =
    typeof code === "string" && code.length >= 8 && code.length <= 40
      ? await Conversation.findOne({ inviteCode: code, type: "group" })
      : null;
  if (!conversation) {
    throw new HttpError(404, "That invite link doesn't work any more.");
  }
  const conversationId = toId(conversation);
  if (participantIds(conversation).includes(userId)) {
    return getConversation(userId, conversationId);
  }
  if (conversation.participants.length >= MAX_GROUP_SIZE) {
    throw new HttpError(400, "That group is full.");
  }

  await addToGroup(conversation, [userId]);
  const actor = await displayNames([userId]);
  await record(conversation._id, userId, `${actor} joined with an invite link`);
  emitToUsers(
    [...participantIds(conversation), userId],
    "group:member-added",
    { conversationId, userIds: [userId], by: userId },
  );
  await tell(
    conversation.admins.map(toId),
    "group_joined",
    `${actor} joined ${conversation.name}`,
    "",
    userId,
    conversation,
  );
  return getConversation(userId, conversationId);
}
