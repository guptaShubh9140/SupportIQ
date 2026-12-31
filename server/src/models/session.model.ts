import mongoose, { Schema, Types } from "mongoose";

interface SessionFields {
  userId: Types.ObjectId;
  sessionVersion: number;
  refreshTokenHash: string;
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const sessionSchema = new Schema<SessionFields>({
  sessionVersion: { type: Number, default: 0, required: true },
  userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
  refreshTokenHash: { type: String, required: true, select: false, match: /^[0-9a-f]{64}$/ },
  expiresAt: { type: Date, required: true },
}, {
  timestamps: true,
  autoCreate: false,
  autoIndex: false,
  toJSON: { transform: (_doc, ret) => {
    const { refreshTokenHash: _hash, ...publicFields } = ret;
    return publicFields;
  } },
  toObject: { transform: (_doc, ret) => {
    const { refreshTokenHash: _hash, ...publicFields } = ret;
    return publicFields;
  } },
});

sessionSchema.index({ refreshTokenHash: 1 }, { unique: true });
sessionSchema.index({ userId: 1, sessionVersion: 1 });
sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const Session = mongoose.model<SessionFields>("Session", sessionSchema);

export async function initializeSessionModel() {
  await Session.createCollection();
  await Session.createIndexes();
}
