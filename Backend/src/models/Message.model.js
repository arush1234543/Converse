import mongoose from "mongoose";

// Reactions are fixed keys, drawn as icons on the client.
export const REACTIONS = ["like", "love", "laugh", "wow", "sad", "fire"];

const userList = [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }];

// Real sub-schemas: a plain `type: {}` object would become an untyped field.
const attachmentSchema = new mongoose.Schema(
  {
    fileId: { type: mongoose.Schema.Types.ObjectId, required: true },
    name: String,
    mime: String,
    size: Number,
    width: Number,
    height: Number,
    duration: Number,
    waveform: [Number],
  },
  { _id: false },
);

// Options keep their own ids, which is what people vote for.
const pollSchema = new mongoose.Schema(
  {
    question: String,
    options: [new mongoose.Schema({ text: String, votes: userList })],
    multiple: { type: Boolean, default: false },
    closed: { type: Boolean, default: false },
  },
  { _id: false },
);

const callSchema = new mongoose.Schema(
  {
    video: Boolean,
    outcome: { type: String, enum: ["ended", "missed", "declined", "busy"] },
    duration: Number,
  },
  { _id: false },
);

const messageSchema = new mongoose.Schema(
  {
    conversation: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Conversation",
      required: true,
      index: true,
    },

    sender: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    senderType: {
      type: String,
      enum: ["user", "ai", "system"],
      default: "user",
    },

    // Text, or the caption of a file. Empty once deleted.
    content: {
      type: String,
      default: "",
      maxlength: 10000,
    },

    type: {
      type: String,
      enum: [
        "text",
        "code",
        "link",
        "poll",
        "system",
        "media",
        "voice",
        "announcement",
        "call",
      ],
      default: "text",
    },

    // A file in GridFS (media and voice messages).
    attachment: { type: attachmentSchema, default: null },
    poll: { type: pollSchema, default: null },
    call: { type: callSchema, default: null },

    forwarded: { type: Boolean, default: false },
    transcript: { type: String, default: "" },
    mentions: userList,
    deliveredTo: userList,
    downloadedBy: userList,
    deletedFor: userList, // "delete for me"

    pinnedAt: { type: Date, default: null },
    pinnedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },

    replyTo: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Message",
      default: null,
    },

    edited: {
      type: Boolean,
      default: false,
    },

    editedAt: {
      type: Date,
      default: null,
    },

    deleted: {
      type: Boolean,
      default: false,
    },

    reactions: [
      {
        user: {
          type: mongoose.Schema.Types.ObjectId,
          ref: "User",
        },

        kind: {
          type: String,
          enum: REACTIONS,
          required: true,
        },
      },
    ],

    readBy: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
      },
    ],

    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },

    clientMessageId: {
      type: String,
      required: true,
    },
  },
  { timestamps: true },
);

messageSchema.index({ conversation: 1, createdAt: -1 });
messageSchema.index({ "attachment.fileId": 1 }, { sparse: true });

// The previous version stored reactions as emoji. They are dropped, so that
// they can't stop an old message from being saved.
messageSchema.pre("validate", function () {
  if (this.reactions.some((r) => !r.kind)) {
    this.reactions = this.reactions.filter((r) => r.kind);
  }
});

messageSchema.index(
  { conversation: 1, sender: 1, clientMessageId: 1 },
  { unique: true },
);

const Message = mongoose.model("Message", messageSchema);

export default Message;
