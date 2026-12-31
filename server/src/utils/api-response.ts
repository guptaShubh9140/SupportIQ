import type { Response } from "express";
import type { ApiError } from "./api-error.js";

export function sendSuccess<T>(res: Response, message: string, data?: T, statusCode = 200) {
  return res.status(statusCode).json({
    success: true,
    message,
    ...(data === undefined ? {} : { data }),
  });
}

export function sendError(res: Response, error: ApiError) {
  return res.set("Cache-Control", "no-store").status(error.statusCode).json({
    success: false,
    code: error.code,
    message: error.message,
    ...(error.details === undefined ? {} : { details: error.details }),
  });
}
