import { z } from "zod";
import { ORGANIZATION_SLUG_PATTERN } from "../models/organization.model.js";

const name = z.string().trim().min(2).max(100);
const description = z.string().trim().max(500);
const slug = z.string().trim().toLowerCase().min(3).max(63).regex(ORGANIZATION_SLUG_PATTERN);

export const createOrganizationSchema = z.strictObject({ name, slug, description: description.optional() });
export const updateOrganizationSchema = z.strictObject({ name: name.optional(), description: description.optional() })
  .refine(value => value.name !== undefined || value.description !== undefined, "Provide a field to update.");
export const organizationIdSchema = z.string().regex(/^[a-fA-F0-9]{24}$/);
export const organizationListSchema = z.strictObject({
  page: z.string().regex(/^[1-9]\d*$/).default("1").transform(Number).pipe(z.number().int().max(10000)),
  limit: z.string().regex(/^[1-9]\d*$/).default("20").transform(Number).pipe(z.number().int().max(100)),
  status: z.enum(["all", "active", "archived"]).default("all"),
});

export type CreateOrganizationInput = z.infer<typeof createOrganizationSchema>;
export type UpdateOrganizationInput = z.infer<typeof updateOrganizationSchema>;
export type OrganizationListQuery = z.infer<typeof organizationListSchema>;
