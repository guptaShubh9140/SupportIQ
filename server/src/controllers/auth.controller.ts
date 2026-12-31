import type { RequestHandler } from "express";
import { loginUser, logoutUser, publicUser, refreshUser, registerUser } from "../services/auth.service.js";
import { ApiError } from "../utils/api-error.js";
import { sendSuccess } from "../utils/api-response.js";
import { loginSchema, registrationSchema } from "../validators/auth.validator.js";
import { clearRefreshCookie, REFRESH_COOKIE_NAME, setRefreshCookie } from "../utils/auth-cookie.js";

export const register: RequestHandler = async (req, res) => {
  if (!req.is("application/json")) {
    throw new ApiError(415, "UNSUPPORTED_MEDIA_TYPE", "Send the request as application/json.");
  }

  const input = registrationSchema.parse(req.body);
  const user = await registerUser(input);
  res.set("Cache-Control", "no-store");
  sendSuccess(res, "Account registered successfully.", { user }, 201);
};

export const login: RequestHandler = async (req, res) => {
  if (!req.is("application/json")) throw new ApiError(415, "UNSUPPORTED_MEDIA_TYPE", "Send the request as application/json.");
  const result = await loginUser(loginSchema.parse(req.body));
  setRefreshCookie(res, result.refreshToken, result.expiresAt);
  res.set("Cache-Control", "no-store");
  sendSuccess(res, "Login successful.", result.data);
};

export const refresh: RequestHandler = async (req, res) => {
  const result = await refreshUser(req.cookies[REFRESH_COOKIE_NAME]);
  setRefreshCookie(res, result.refreshToken, result.expiresAt);
  res.set("Cache-Control", "no-store");
  sendSuccess(res, "Access token refreshed.", result.data);
};

export const logout: RequestHandler = async (req, res) => {
  await logoutUser(req.cookies[REFRESH_COOKIE_NAME]);
  clearRefreshCookie(res);
  res.set("Cache-Control", "no-store");
  sendSuccess(res, "Logout successful.");
};

export const me: RequestHandler = (req, res) => {
  if (!req.authUser) throw new ApiError(401, "AUTH_REQUIRED", "Authentication is required.");
  res.set("Cache-Control", "no-store");
  sendSuccess(res, "Profile retrieved.", { user: publicUser(req.authUser) });
};
