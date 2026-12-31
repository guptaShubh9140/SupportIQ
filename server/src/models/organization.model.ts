import type { Policy } from "../config/sla.js";
import mongoose, { Schema, Types, type HydratedDocument } from "mongoose";

export const ORGANIZATION_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export interface OrganizationFields {
  name: string;
  slug: string;
  description: string;
  ownerId: Types.ObjectId;
  slaPolicy?: Policy;
  chat?: { enabled: boolean; greeting: string };
  archivedAt: Date | null;
  platformArchived?: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export type OrganizationDocument = HydratedDocument<OrganizationFields>;

const organizationSchema = new Schema<OrganizationFields>({
  name: { type: String, required: true, trim: true, minlength: 2, maxlength: 100 },
  slug: {
    type: String, required: true, trim: true, lowercase: true,
    minlength: 3, maxlength: 63, match: ORGANIZATION_SLUG_PATTERN, immutable: true,
  },
  description: { type: String, trim: true, maxlength: 500, default: "" },
  ownerId: { type: Schema.Types.ObjectId, required: true, ref: "User", immutable: true },
  slaPolicy: { type: Schema.Types.Mixed },
  chat: { type: new Schema({
    enabled: { type: Boolean, required: true },
    greeting: { type: String, required: true, maxlength: 180 },
  }, { _id: false }) },
  platformArchived: { type: Boolean, default: false },
  archivedAt: { type: Date, default: null },
}, { timestamps: true, autoCreate: false, autoIndex: false });

// Slugs are stable, globally unique identifiers. Owners can list their tenants in ID order.
organizationSchema.index({ slug: 1 }, { unique: true });
organizationSchema.index({ ownerId: 1, _id: -1 });

export const Organization = mongoose.model<OrganizationFields>("Organization", organizationSchema);

export async function initializeOrganizationModel() {
  await Organization.createCollection();
  await Organization.createIndexes();
}
