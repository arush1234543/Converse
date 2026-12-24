import mongoose from "mongoose";

const userSchema = new mongoose.Schema(
  {
    username: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      minlength: 3,
    },

    displayName: {
      type: String,
      required: true,
      trim: true,
    },

    name: {
      type: String,
      required: true,
      trim: true,
    },

    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },

    passwordHash: {
      type: String,
      required: true,
      select: false,
    },

    bio: {
      type: String,
      default: "",
    },

    isEmailVerified: {
      type: Boolean,
      default: false,
    },

    status: {
      type: String,
      enum: ["online", "offline"],
      default: "offline",
    },

    lastSeen: {
      type: Date,
      default: null,
    },
    // What the person chose to show while connected.
    availability: {
      type: String,
      enum: ["available", "away", "busy", "invisible"],
      default: "available",
    },
    statusText: {
      type: String,
      default: "",
      maxlength: 80,
    },
    friends: [{
      type: mongoose.Schema.Types.ObjectId,
    }],
    settings: {
      theme: {
        type: String,
        enum: ["dark", "light"],
        default: "light"
      },
      messageModeration: {
        type: Boolean,
        default: false
      }
    },
  },
  { timestamps: true },
);

const User = mongoose.model("User", userSchema);

export default User;
