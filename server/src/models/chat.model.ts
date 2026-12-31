import { model, Schema } from "mongoose";

const turn = new Schema({
  requestId: { type: String, required: true },
  question: { type: String, required: true },
  answer: { type: String, required: true },
  sources: [String],
}, { _id: false });

const schema = new Schema({
  organizationId: { type: Schema.Types.ObjectId, required: true, immutable: true },
  requesterId: { type: Schema.Types.ObjectId, immutable: true },
  tokenHash: { type: String, required: true, immutable: true, select: false },
  expiresAt: { type: Date, required: true },
  turns: { type: [turn], default: [] },
  handoff: { type: Boolean, required: true, default: false },
}, { timestamps: true, optimisticConcurrency: true, autoIndex: false, autoCreate: false });

schema.index({ tokenHash: 1 }, { unique: true });
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
export const SupportChat = model("SupportChat", schema);
export type Chat = InstanceType<typeof SupportChat>;

export async function initializeChatModel() {
  await SupportChat.createCollection();
  await SupportChat.createIndexes();
}
