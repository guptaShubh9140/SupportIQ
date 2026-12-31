import bcrypt from "bcryptjs";
import mongoose, { Schema, type HydratedDocument, type Model } from "mongoose";
import { z } from "zod";
import { ApiError } from "../utils/api-error.js";
import { BCRYPT_ROUNDS, MAX_PASSWORD_BYTES, PASSWORD_POLICY_MESSAGE, isValidPassword } from "../utils/password-policy.js";

export const PLATFORM_ROLES = ["user", "super_admin"] as const;
export type PlatformRole = (typeof PLATFORM_ROLES)[number];

const emailSchema = z.email();

export interface UserFields {
  name: string;
  email: string;
  passwordHash?: string;
  platformRole: PlatformRole;
  isActive: boolean;
  sessionVersion: number;
  emailVerifiedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

interface UserMethods {
  setPassword(password: string): Promise<void>;
  verifyPassword(password: string): Promise<boolean>;
}

type UserModel = Model<UserFields, {}, UserMethods>;
export type UserDocument = HydratedDocument<UserFields, UserMethods>;

const userSchema = new Schema<UserFields, UserModel, UserMethods>({
  name: { type: String, required: true, trim: true, minlength: 2, maxlength: 100 },
  email: {
    type: String,
    required: true,
    trim: true,
    lowercase: true,
    maxlength: 254,
    validate: {
      validator: (value: string) => emailSchema.safeParse(value).success,
      message: "Invalid email address.",
    },
  },
  passwordHash: {
    type: String,
    required: true,
    select: false,
    match: [/^\$2[ab]\$12\$[./A-Za-z0-9]{53}$/, "Invalid password hash."],
  },
  // Organization-level permissions will live in the membership collection.
  platformRole: { type: String, enum: PLATFORM_ROLES, default: "user", required: true },
  sessionVersion: { type: Number, default: 0, required: true },
  isActive: { type: Boolean, default: true, required: true },
  emailVerifiedAt: { type: Date, default: null },
}, {
  timestamps: true,
  // Initialization is explicit because the app disables offline command buffering.
  autoCreate: false,
  autoIndex: false,
  toJSON: {
    transform: (_doc, ret) => {
      delete ret.passwordHash;
      return ret;
    },
  },
  toObject: {
    transform: (_doc, ret) => {
      delete ret.passwordHash;
      return ret;
    },
  },
});

// One unique index covers both registration conflicts and login lookup.
userSchema.index({ createdAt: 1 });
userSchema.index({ email: 1 }, { unique: true });

userSchema.methods.setPassword = async function (password: string) {
  // bcrypt only uses the first 72 bytes; reject longer inputs to avoid truncation.
  if (!isValidPassword(password)) {
    throw new ApiError(400, "INVALID_PASSWORD", PASSWORD_POLICY_MESSAGE);
  }
  this.passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
};

userSchema.methods.verifyPassword = async function (password: string) {
  if (!this.passwordHash || typeof password !== "string" ||
      Buffer.byteLength(password, "utf8") > MAX_PASSWORD_BYTES) return false;
  return bcrypt.compare(password, this.passwordHash);
};

export const User = mongoose.model<UserFields, UserModel>("User", userSchema);

export async function initializeUserModel(): Promise<void> {
  await User.createCollection();
  await User.createIndexes();
}

export interface CreateUserInput {
  name: string;
  email: string;
  password: string;
}

/** Use this entry point for account creation, and setPassword + save for password changes. */
export async function createUser(input: CreateUserInput): Promise<UserDocument> {
  const user = new User({ name: input.name, email: input.email });
  await user.setPassword(input.password);
  return user.save();
}
