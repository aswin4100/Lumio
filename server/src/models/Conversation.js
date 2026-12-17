import mongoose from "mongoose";

const conversationSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: [true, "userId is required"],
      index: true,
    },
    title: {
      type: String,
      required: [true, "Title is required"],
      trim: true,
      minlength: [1, "Title cannot be empty"],
      maxlength: [120, "Title must be 120 characters or fewer"],
    },
    summary: {
      type: String,
      default: "",
    },
    summarizedUpToMessageId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Message",
      default: null,
    },
    totalTokens: {
      type: Number,
      default: 0,
      min: [0, "totalTokens cannot be negative"],
    },
    lastMessageAt: {
      type: Date,
      default: Date.now,
      index: true,
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret) {
        ret.id = ret._id.toString();
        ret.userId = ret.userId?.toString?.() ?? ret.userId;
        ret.summarizedUpToMessageId =
          ret.summarizedUpToMessageId?.toString?.() ?? null;
        delete ret._id;
        delete ret.__v;
        return ret;
      },
    },
  }
);

// Supports listing a user's conversations ordered by most recent activity.
// Official docs: https://mongoosejs.com/docs/guide.html#indexes
conversationSchema.index({ userId: 1, lastMessageAt: -1 });

export const Conversation = mongoose.model("Conversation", conversationSchema);

/**
 * Returns a clean, API-safe representation of a Conversation document.
 */
export function serializeConversation(doc) {
  return {
    id: doc._id.toString(),
    userId: doc.userId.toString(),
    title: doc.title,
    summary: doc.summary ?? "",
    summarizedUpToMessageId: doc.summarizedUpToMessageId
      ? doc.summarizedUpToMessageId.toString()
      : null,
    totalTokens: doc.totalTokens ?? 0,
    lastMessageAt: doc.lastMessageAt,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}
