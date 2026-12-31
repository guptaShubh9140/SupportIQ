import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { login, logout, me, refresh, register } from "../controllers/auth.controller.js";
import { requireAuth, requireTrustedOrigin } from "../middlewares/auth.middleware.js";
import { requirePlatformPermission } from "../middlewares/authorize.middleware.js";
import { ApiError } from "../utils/api-error.js";

export const authRouter = Router();

const registrationRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  handler: (_req, _res, next) => {
    next(new ApiError(429, "RATE_LIMIT_EXCEEDED", "Too many registration requests. Please try again later."));
  },
});

authRouter.post("/register", registrationRateLimit, register);

const loginRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  handler: (_req, _res, next) => {
    next(new ApiError(429, "RATE_LIMIT_EXCEEDED", "Too many login attempts. Please try again later."));
  },
});
authRouter.post("/login", requireTrustedOrigin, loginRateLimit, login);
authRouter.post("/refresh", requireTrustedOrigin, refresh);
authRouter.post("/logout", requireTrustedOrigin, logout);
authRouter.get("/me", requireAuth, requirePlatformPermission("profile:read"), me);
