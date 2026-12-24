// Errors thrown here are turned into responses by the error middleware
// (Express 5 catches rejected promises itself).
import * as conversations from "../services/conversation.service.js";
import * as groups from "../services/group.service.js";
import * as messages from "../services/message.service.js";

export async function list(req, res) {
  res.json({
    success: true,
    conversations: await conversations.listConversations(req.user.id),
  });
}

export async function get(req, res) {
  const conversation = await conversations.getConversation(
    req.user.id,
    req.params.id,
  );
  res.json({ success: true, conversation });
}

export async function createDirect(req, res) {
  const conversation = await conversations.createDirect(
    req.user.id,
    req.body.userId,
  );
  res.json({ success: true, conversation });
}

export async function createAi(req, res) {
  const conversation = await conversations.createAiChat(req.user.id);
  res.status(201).json({ success: true, conversation });
}

export async function createGroup(req, res) {
  const conversation = await groups.createGroup(req.user.id, req.body);
  res.status(201).json({ success: true, conversation });
}

// Groups can change name and description; assistant chats only the name.
export async function update(req, res) {
  const { id } = req.params;
  const current = await conversations.getConversation(req.user.id, id);
  const conversation =
    current.type === "ai"
      ? await conversations.renameAiChat(req.user.id, id, req.body.name)
      : await groups.updateGroup(req.user.id, id, req.body);
  res.json({ success: true, conversation });
}

export async function addMembers(req, res) {
  const conversation = await groups.addMembers(
    req.user.id,
    req.params.id,
    req.body.memberIds,
  );
  res.json({ success: true, conversation });
}

export async function removeMember(req, res) {
  await groups.removeMember(req.user.id, req.params.id, req.params.userId);
  res.json({ success: true });
}

export async function promoteAdmin(req, res) {
  const conversation = await groups.promoteAdmin(
    req.user.id,
    req.params.id,
    req.params.userId,
  );
  res.json({ success: true, conversation });
}

export async function history(req, res) {
  const page = await messages.listMessages(
    req.user.id,
    req.params.id,
    req.query,
  );
  res.json({ success: true, ...page });
}

export async function pins(req, res) {
  res.json({
    success: true,
    messages: await messages.listPins(req.user.id, req.params.id),
  });
}

export async function read(req, res) {
  await messages.markRead(req.user.id, req.params.id);
  res.json({ success: true });
}
