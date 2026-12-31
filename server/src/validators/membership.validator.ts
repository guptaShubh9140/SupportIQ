import { z } from "zod";
import { MEMBER_ROLES } from "../models/organization-membership.model.js";

export const inviteSchema = z.strictObject({
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  role: z.enum(MEMBER_ROLES),
});

export const acceptInvitationSchema = z.strictObject({ token: z.string().regex(/^[A-Za-z0-9_-]{43}$/) });
export const changeMemberRoleSchema = z.strictObject({ role: z.enum(MEMBER_ROLES) });
export const teamListSchema = z.strictObject({
  page: z.string().regex(/^[1-9]\d*$/).default("1").transform(Number).pipe(z.number().int().max(10000)),
  limit: z.string().regex(/^[1-9]\d*$/).default("20").transform(Number).pipe(z.number().int().max(100)),
});

export type InviteInput = z.infer<typeof inviteSchema>;
export type TeamListQuery = z.infer<typeof teamListSchema>;
