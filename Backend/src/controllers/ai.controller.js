import * as ai from "../services/ai.service.js";

export async function summarize(req, res) {
  const { conversationId, since } = req.body;
  res.json({
    success: true,
    ...(await ai.summarize(req.user.id, conversationId, { since })),
  });
}

export async function catchUp(req, res) {
  res.json({ success: true, ...(await ai.catchUp(req.user.id)) });
}

export async function smartReplies(req, res) {
  res.json({
    success: true,
    replies: await ai.smartReplies(req.user.id, req.body.conversationId),
  });
}

export async function grammar(req, res) {
  res.json({ success: true, text: await ai.fixGrammar(req.body.text) });
}

export async function rewrite(req, res) {
  res.json({
    success: true,
    text: await ai.rewrite(req.body.text, req.body.tone),
  });
}

export async function translate(req, res) {
  res.json({ success: true, text: await ai.translate(req.user.id, req.body) });
}

export async function search(req, res) {
  res.json({
    success: true,
    ...(await ai.aiSearch(
      req.user.id,
      req.body.query,
      req.body.conversationId,
    )),
  });
}
