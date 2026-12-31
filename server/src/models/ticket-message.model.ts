import { Schema, model } from "mongoose";

const attachment = new Schema({
  fileId: { type: String, required: true },
  name: { type: String, required: true },
  mime: { type: String, required: true },
  size: { type: Number, required: true },
  storage: { type: String, enum: ["mongodb", "cloudinary"], required: true },
  key: String,
  content: { type: Buffer, select: false },
}, { _id: false });

const schema = new Schema({
  organizationId: { type: Schema.Types.ObjectId, ref: "Organization", required: true },
  ticketId: { type: Schema.Types.ObjectId, ref: "Ticket", required: true },
  authorId: { type: Schema.Types.ObjectId, required: true,
    ref: function(this: { guest?: boolean }) { return this.guest ? "SupportChat" : "User"; } },
  guest: Boolean,
  chatRequest: String,
  sender: { type: String, enum: ["customer", "staff"], required: true },
  kind: { type: String, enum: ["reply", "note"], required: true },
  body: { type: String, trim: true, default: "", maxlength: 5000 },
  attachments: { type: [attachment], default: undefined },
}, { timestamps: true, autoCreate: false, autoIndex: false });

schema.pre("validate", function () {
  if (!this.body && !this.attachments?.length) this.invalidate("body", "A message or file is required.");
});

schema.index({ ticketId: 1, chatRequest: 1 }, { unique: true, partialFilterExpression: { chatRequest: { $exists: true } } });
schema.index({ organizationId: 1, ticketId: 1, _id: -1 });
schema.index({ organizationId: 1, ticketId: 1, kind: 1, _id: -1 });

export const TicketMessage = model("TicketMessage", schema);
export async function initializeTicketMessageModel() {
  await TicketMessage.createCollection();
  await TicketMessage.createIndexes();
}
