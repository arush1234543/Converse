import { PUBLIC_USER_FIELDS } from "../utils/serialize.js";

export const MESSAGE_POPULATE = [
  { path: "sender", select: PUBLIC_USER_FIELDS },
  {
    path: "replyTo",
    select: "sender senderType content deleted type",
    populate: { path: "sender", select: "displayName" },
  },
];

export const CONVERSATION_POPULATE = [
  { path: "participants", select: PUBLIC_USER_FIELDS },
  { path: "lastMessage", populate: MESSAGE_POPULATE },
];
