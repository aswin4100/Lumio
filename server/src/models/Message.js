import mongoose from "mongoose";

const tokenCountSchema = new mongoose.Schema(
  {
    prompt: {
      type: Number,
      default: 0,
      min: [0, "prompt tokens cannot be negative"],
    },
    completion: {
      type: Number,
      default: 0,
      min: [0, "completion tokens cannot be negative"],
    },
    total: {
      type: Number,
      default: 0,
      min: [0, "total tokens cannot be negative"],
    },
  },
  { _id: false }
);

const messageSchema = new mongoose.Schema(
  {
    conversationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Conversation",
      required: [true, "conversationId is required"],
      index: true,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: [true, "userId is required"],
      index: true,
    },
    role: {
      type: String,
      enum: ["user", "assistant", "system"],
      required: [true, "role is required"],
    },
    content: {
      type: String,
      required: [true, "content is required"],
    },
    tokenCount: {
      type: tokenCountSchema,
      default: () => ({ prompt: 0, completion: 0, total: 0 }),
    },
    status: {
      type: String,
      enum: ["completed", "failed", "aborted"],
      default: "completed",
    },
  },
  {
    // Messages only need createdAt (no updatedAt).
    // Official docs: https://mongoosejs.com/docs/timestamps.html
    timestamps: { createdAt: true, updatedAt: false },
    toJSON: {
      transform(_doc, ret) {
        ret.id = ret._id.toString();
        ret.conversationId =
          ret.conversationId?.toString?.() ?? ret.conversationId;
        ret.userId = ret.userId?.toString?.() ?? ret.userId;
        delete ret._id;
        delete ret.__v;
        return ret;
      },
    },
  }
);

// Supports fetching a conversation's message history in chronological order.
// Official docs: https://mongoosejs.com/docs/guide.html#indexes
messageSchema.index({ conversationId: 1, createdAt: 1 });

export const Message = mongoose.model("Message", messageSchema);

/**
 * Returns a clean, API-safe representation of a Message document.
 */
export function serializeMessage(doc) {
  return {
    id: doc._id.toString(),
    conversationId: doc.conversationId.toString(),
    userId: doc.userId.toString(),
    role: doc.role,
    content: doc.content,
    tokenCount: {
      prompt: doc.tokenCount?.prompt ?? 0,
      completion: doc.tokenCount?.completion ?? 0,
      total: doc.tokenCount?.total ?? 0,
    },
    status: doc.status ?? "completed",
    createdAt: doc.createdAt,
  };
}
