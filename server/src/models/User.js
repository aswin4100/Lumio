import mongoose from "mongoose";

const tokenUsageSchema = new mongoose.Schema(
  {
    promptTokens: {
      type: Number,
      default: 0,
      min: [0, "promptTokens cannot be negative"],
    },
    completionTokens: {
      type: Number,
      default: 0,
      min: [0, "completionTokens cannot be negative"],
    },
    totalTokens: {
      type: Number,
      default: 0,
      min: [0, "totalTokens cannot be negative"],
    },
  },
  { _id: false }
);

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, "Name is required"],
      trim: true,
      minlength: [1, "Name cannot be empty"],
      maxlength: [80, "Name must be 80 characters or fewer"],
    },
    email: {
      type: String,
      required: [true, "Email is required"],
      unique: true,
      lowercase: true,
      trim: true,
    },
    passwordHash: {
      type: String,
      required: [true, "Password hash is required"],
      select: false,
    },
    tokenUsage: {
      type: tokenUsageSchema,
      default: () => ({
        promptTokens: 0,
        completionTokens: 0,
        totalTokens: 0,
      }),
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret) {
        ret.id = ret._id.toString();
        ret.tokenUsage = {
          promptTokens: ret.tokenUsage?.promptTokens ?? 0,
          completionTokens: ret.tokenUsage?.completionTokens ?? 0,
          totalTokens: ret.tokenUsage?.totalTokens ?? 0,
        };
        delete ret._id;
        delete ret.__v;
        delete ret.passwordHash;
        return ret;
      },
    },
  }
);

export const User = mongoose.model("User", userSchema);

/**
 * Returns a safe, public representation of a user document without secrets.
 */
export function serializeUser(userDoc) {
  return {
    id: userDoc._id.toString(),
    name: userDoc.name,
    email: userDoc.email,
    tokenUsage: {
      promptTokens: userDoc.tokenUsage?.promptTokens ?? 0,
      completionTokens: userDoc.tokenUsage?.completionTokens ?? 0,
      totalTokens: userDoc.tokenUsage?.totalTokens ?? 0,
    },
    createdAt: userDoc.createdAt,
  };
}
