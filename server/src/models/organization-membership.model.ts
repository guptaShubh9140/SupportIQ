import mongoose, { Schema, Types, type HydratedDocument } from "mongoose";

export const MEMBER_ROLES = ["admin", "agent"] as const;
export type MemberRole = (typeof MEMBER_ROLES)[number];
export type OrganizationRole = "owner" | MemberRole;
export const MEMBERSHIP_STATES = ["pending", "active", "revoked", "removed"] as const;
export type MembershipState = (typeof MEMBERSHIP_STATES)[number];

// Invitations and memberships share a record so accepting an invite is one atomic write,
// compatible with standalone local MongoDB as well as Atlas.
export interface MembershipFields {
  organizationId: Types.ObjectId;
  email: string;
  role: MemberRole;
  status: MembershipState;
  userId?: Types.ObjectId;
  invitedBy: Types.ObjectId;
  inviteTokenHash?: string;
  expiresAt?: Date;
  joinedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

export type MembershipDocument = HydratedDocument<MembershipFields>;

const membershipSchema = new Schema<MembershipFields>({
  organizationId: { type: Schema.Types.ObjectId, ref: "Organization", required: true, immutable: true },
  email: { type: String, required: true, trim: true, lowercase: true, maxlength: 254, immutable: true },
  role: { type: String, enum: MEMBER_ROLES, required: true },
  status: { type: String, enum: MEMBERSHIP_STATES, required: true },
  userId: { type: Schema.Types.ObjectId, ref: "User" },
  invitedBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  inviteTokenHash: { type: String, select: false, match: /^[a-f0-9]{64}$/ },
  expiresAt: { type: Date },
  joinedAt: { type: Date },
}, {
  timestamps: true, autoCreate: false, autoIndex: false,
  toJSON: { transform: (_doc, ret) => { delete ret.inviteTokenHash; return ret; } },
  toObject: { transform: (_doc, ret) => { delete ret.inviteTokenHash; return ret; } },
});

membershipSchema.index({ organizationId: 1, email: 1 }, { unique: true });
membershipSchema.index({ organizationId: 1, userId: 1 }, {
  unique: true, partialFilterExpression: { userId: { $type: "objectId" } },
});
membershipSchema.index({ inviteTokenHash: 1 }, {
  unique: true, partialFilterExpression: { inviteTokenHash: { $type: "string" } },
});
membershipSchema.index({ organizationId: 1, status: 1, _id: -1 });
membershipSchema.index({ userId: 1, status: 1, organizationId: 1 });

export const OrganizationMembership = mongoose.model<MembershipFields>("OrganizationMembership", membershipSchema);

export async function initializeMembershipModel() {
  await OrganizationMembership.createCollection();
  await OrganizationMembership.createIndexes();
}
