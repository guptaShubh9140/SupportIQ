import { Router, type RequestHandler } from "express";
import { z } from "zod";
import { organizationContext, requireOrganizationPermission } from "../middlewares/organization.middleware.js";
import { cancelSubscription, checkout, handleWebhook, overview, reconcile, verify } from "../services/billing.service.js";
import { callback, parseHook } from "../services/razorpay.js";
import { ApiError } from "../utils/api-error.js";
import { sendSuccess } from "../utils/api-response.js";

export const billingRouter = Router();
billingRouter.use(requireOrganizationPermission("organization:manage"), (req, res, next) => {
  res.set("Cache-Control", "no-store");
  if (req.method === "POST" && !req.is("application/json")) throw new ApiError(415, "UNSUPPORTED_MEDIA_TYPE", "Send JSON.");
  next();
});

billingRouter.get("/", async (req, res) => {
  sendSuccess(res, "Workspace billing.", await overview(organizationContext(req).organization._id));
});

billingRouter.post("/checkout", async (req, res) => {
  const { organization } = organizationContext(req);
  if (organization.archivedAt) throw new ApiError(409, "ORGANIZATION_ARCHIVED", "Restore this workspace first.");
  const { plan } = z.strictObject({ plan: z.enum(["pro", "enterprise"]) }).parse(req.body);
  sendSuccess(res, "Checkout prepared.", await checkout(organization._id, plan));
});

billingRouter.post("/verify", async (req, res) => {
  await verify(organizationContext(req).organization._id, callback.parse(req.body));
  sendSuccess(res, "Payment verified.");
});

billingRouter.post("/refresh", async (req, res) => {
  z.strictObject({}).parse(req.body);
  await reconcile(organizationContext(req).organization._id);
  sendSuccess(res, "Subscription refreshed.");
});

billingRouter.post("/cancel", async (req, res) => {
  const { id, status } = z.strictObject({ id: z.string().min(1).max(100), status: z.string().min(1).max(30) }).parse(req.body);
  await cancelSubscription(organizationContext(req).organization._id, id, status);
  sendSuccess(res, "Cancellation processed.");
});

export const razorpayWebhook: RequestHandler = async (req, res) => {
  const hook = parseHook(req.body, req.get("x-razorpay-signature"));
  if (hook) {
    const eventId = z.string().trim().min(1).max(200).parse(req.get("x-razorpay-event-id"));
    await handleWebhook(hook.id, eventId, hook.payment);
  }
  res.sendStatus(200);
};
