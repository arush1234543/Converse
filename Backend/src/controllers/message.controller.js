import { pipeline } from "stream/promises";

import * as messages from "../services/message.service.js";
import { isInlineType, openFile } from "../services/media.service.js";

export async function edit(req, res) {
  const message = await messages.editMessage(
    req.user.id,
    req.params.id,
    req.body.content,
  );
  res.json({ success: true, message });
}

export async function remove(req, res) {
  const message = await messages.deleteForEveryone(req.user.id, req.params.id);
  res.json({ success: true, message });
}

export async function react(req, res) {
  const message = await messages.setReaction(
    req.user.id,
    req.params.id,
    req.body.kind,
    { toggle: true },
  );
  res.json({ success: true, message });
}

export async function file(req, res) {
  const { file, stream } = await openFile(req.user.id, req.params.id);
  const inline = isInlineType(file.mime);
  res.set({
    "Content-Type": inline ? file.mime : "application/octet-stream",
    "Content-Length": file.size,
    "Content-Disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(file.name)}`,
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "private, max-age=86400",
  });
  await pipeline(stream, res);
}

export async function search(req, res) {
  const found = await messages.searchMessages(
    req.user.id,
    req.query.q,
    req.query.conversationId,
  );
  res.json({ success: true, messages: found });
}
