import { feedbackReport } from "../services/feedback.service.js";
import { reportCache } from "../services/report-cache.js";
import { Router } from "express";
import { organizationContext, requireOrganizationPermission } from "../middlewares/organization.middleware.js";
import { agentPerformance, overview, segmentTickets, trends } from "../services/analytics.service.js";
import { ApiError } from "../utils/api-error.js";
import { sendSuccess } from "../utils/api-response.js";
import { analyticsQuery, segmentPage, segmentQuery } from "../validators/analytics.validator.js";

export const analyticsRouter = Router();
analyticsRouter.use(requireOrganizationPermission("analytics:read"), (req, res, next) => {
  res.set("Cache-Control", "no-store");
  if (organizationContext(req).organization.archivedAt) {
    throw new ApiError(409, "ORGANIZATION_ARCHIVED", "Restore this organization before viewing analytics.");
  }
  next();
});

analyticsRouter.get("/feedback", async (req, res) => {
  const { page, ...dates } = req.query;
  const range = analyticsQuery.parse(dates);
  const data = await feedbackReport(organizationContext(req).organization._id, range, segmentPage.parse(page));
  sendSuccess(res, "Customer satisfaction retrieved.", { period: range.period, ...data });
});

analyticsRouter.get("/tickets", async (req, res) => {
  const { from, to, page, ...filters } = req.query;
  const range = analyticsQuery.parse({ from, to });
  const segment = segmentQuery.parse(filters);
  const data = await segmentTickets(organizationContext(req).organization._id, range, segment, segmentPage.parse(page));
  sendSuccess(res, "Matching tickets retrieved.", { period: range.period, ...data });
});

for (const [path, report] of Object.entries({ overview, agents: agentPerformance, trends })) {
  analyticsRouter.get("/" + path, async (req, res) => {
    const range = analyticsQuery.parse(req.query);
    const id = organizationContext(req).organization._id;
    const load = () => report(id, range);
    // Authorize each request first. Only aggregate, non-identifying data enters Redis.
    const data = path === "agents" ? await load() : await reportCache.load(
      id.toString(), [path, range.period.from, range.period.to].join(":"), load,
    );
    sendSuccess(res, "Analytics retrieved.", { period: range.period, ...data });
  });
}
