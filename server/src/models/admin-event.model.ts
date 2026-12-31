import { Schema, model } from "mongoose";

const schema = new Schema({
  actorId: { type: Schema.Types.ObjectId, required: true, immutable: true },
  actor: { type: String, required: true, immutable: true },
  target: { type: String, enum: ["user", "workspace"], required: true, immutable: true },
  targetId: { type: Schema.Types.ObjectId, required: true, immutable: true },
  name: { type: String, required: true, immutable: true },
  action: { type: String, enum: ["suspend", "reactivate", "archive", "restore"], required: true, immutable: true },
  reason: { type: String, required: true, maxlength: 240, immutable: true },
  outcome: { type: String, enum: ["pending", "applied", "rejected"], default: "pending", required: true },
}, { timestamps: true, autoCreate: false, autoIndex: false });
schema.index({ target: 1, _id: -1 });

export const AdminEvent = model("AdminEvent", schema);
export async function initializeAdminLog() {
  await AdminEvent.createCollection();
  await AdminEvent.createIndexes();
}
