import assert from "node:assert/strict";
import test from "node:test";
import { analyticsQuery, dayMs } from "../src/validators/analytics.validator.js";
import { hasOrganizationPermission } from "../src/config/organization-permissions.js";

test("dashboard uses inclusive UTC dates and accepts a leap year", () => {
  const year = analyticsQuery.parse({ from: "2024-01-01", to: "2024-12-31" });
  assert.equal(year.days, 366);
  assert.equal(year.end.toISOString(), "2025-01-01T00:00:00.000Z");
  const defaults = analyticsQuery.parse({});
  assert.equal(defaults.end.getTime() - defaults.start.getTime(), 30 * dayMs);
  assert.equal(defaults.start.getUTCHours(), 0);
  assert.equal(analyticsQuery.parse({ from: "2024-02-29", to: "2024-02-29" }).days, 1);
});

test("dashboard rejects malformed or unbounded ranges", () => {
  for (const query of [
    { from: "2025-03-01" }, { to: "2025-02-01" }, { from: "2025-02-29", to: "2025-03-01" },
    { from: "2025-03-02", to: "2025-03-01" }, { from: "2024-01-01", to: "2025-01-01" },
    { from: ["2025-03-01"], to: "2025-03-02" }, { organizationId: "different" },
  ]) assert.equal(analyticsQuery.safeParse(query).success, false);
});

test("only organization managers read team analytics", () => {
  for (const role of ["owner", "admin"]) assert.equal(hasOrganizationPermission(role, "analytics:read"), true);
  for (const role of ["agent", "user", "super_admin"]) assert.equal(hasOrganizationPermission(role, "analytics:read"), false);
});
