import type { RequestHandler } from "express";
import { getPlatformOverview, listPlatformUsers } from "../services/admin.service.js";
import { sendSuccess } from "../utils/api-response.js";
import { userListQuerySchema } from "../validators/admin.validator.js";

export const overview: RequestHandler = async (_req, res) => {
  const data = await getPlatformOverview();
  res.set("Cache-Control", "no-store");
  sendSuccess(res, "Platform overview retrieved.", data);
};

export const users: RequestHandler = async (req, res) => {
  const data = await listPlatformUsers(userListQuerySchema.parse(req.query));
  res.set("Cache-Control", "no-store");
  sendSuccess(res, "Platform users retrieved.", data);
};
