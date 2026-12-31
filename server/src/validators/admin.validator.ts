import { z } from "zod";

export const adminPaging = z.strictObject({
  page: z.string().regex(/^[1-9]\d*$/).default("1").transform(Number).pipe(z.number().int().max(10000)),
  limit: z.string().regex(/^[1-9]\d*$/).default("20").transform(Number).pipe(z.number().int().max(100)),
});

const search = z.string().trim().max(80).optional();
export const userListQuerySchema = adminPaging.extend({ q: search, status: z.enum(["active", "suspended"]).optional() });
export const workspaceQuery = adminPaging.extend({ q: search, status: z.enum(["active", "archived"]).optional() });
export const activityQuery = z.strictObject({ days: z.enum(["7", "30", "90"]).default("30") });
export const auditQuery = adminPaging.extend({ target: z.enum(["user", "workspace"]).optional() });
export const subscriptionsQuery = adminPaging.extend({ plan: z.enum(["pro", "enterprise"]).optional() });
const reason = z.string().trim().min(5).max(240);
export const userChange = z.strictObject({ active: z.boolean(), reason });
export const workspaceChange = z.strictObject({ archived: z.boolean(), reason });
export type UserListQuery = z.infer<typeof userListQuerySchema>;
