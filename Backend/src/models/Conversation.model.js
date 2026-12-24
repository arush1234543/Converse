import mongoose from "mongoose";

const conversationSchema = new mongoose.Schema(
  {
    type: {
      type: String,
      enum: ["direct", "group", "ai"],
      default: "direct",
    },

    name: {
      type: String,
      default: null,
      trim: true,
      maxlength: 80,
    },

    description: {
      type: String,
      default: "",
      maxlength: 300,
    },

    participants: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
      },
    ],

    // "<userA>:<userB>" for direct chats, so each pair has only one.
    directKey: {
      type: String,
      unique: true,
      sparse: true,
    },

    admins: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
      },
    ],

    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    lastMessage: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Message",
      default: null,
    },

    settings: {
      disappearingMessages: {
        type: Boolean,
        default: false,
      },

      disappearingAfter: {
        type: Number,
        default: null,
      },
    },

    isArchived: {
      type: Boolean,
      default: false,
    },

    // Per-person choices.
    mutedBy: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
    archivedBy: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
    hiddenFor: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
    // User id -> when they last cleared the history.
    clearedAt: { type: Map, of: Date, default: {} },

    // Anyone with this code can join the group.
    inviteCode: { type: String, unique: true, sparse: true },
  },
  { timestamps: true },
);

conversationSchema.index({ participants: 1, updatedAt: -1 });

const Conversation = mongoose.model("Conversation", conversationSchema);

export default Conversation;
