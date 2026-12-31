import { model, Schema } from "mongoose";

const passage = new Schema({
  text: { type: String, required: true },
  terms: { type: [String], required: true },
  vector: { type: [Number], default: undefined },
}, { _id: false });

// Store content and its index together so publishing or withdrawing is one atomic write.
const schema = new Schema({
  organizationId: { type: Schema.Types.ObjectId, required: true, immutable: true },
  title: { type: String, required: true, maxlength: 140 },
  body: { type: String, required: true, maxlength: 20000 },
  status: { type: String, enum: ["draft", "published"], required: true },
  chatEnabled: { type: Boolean, default: false },
  revision: { type: Number, default: 1, required: true },
  passages: { type: [passage], default: [] },
  embeddingModel: String,
}, { timestamps: true, autoIndex: false, autoCreate: false });

schema.index({ organizationId: 1, status: 1, "passages.terms": 1 });
schema.index({ organizationId: 1, updatedAt: -1, _id: -1 });
export const Article = model("KnowledgeArticle", schema);
export async function initializeKnowledgeModel() {
  await Article.createCollection();
  await Article.createIndexes();
}
