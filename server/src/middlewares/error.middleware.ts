import type { ErrorRequestHandler, RequestHandler } from "express";
import mongoose from "mongoose";
import { ZodError } from "zod";
import { ApiError } from "../utils/api-error.js";
import { sendError } from "../utils/api-response.js";

export const notFound: RequestHandler = (_req, _res, next) => {
  next(new ApiError(404, "ROUTE_NOT_FOUND", "The requested route was not found."));
};

function normalizeError(error: unknown): ApiError {
  if (error instanceof URIError && "status" in error && error.status === 400) {
    return new ApiError(400, "INVALID_URL", "Invalid URL encoding.");
  }
  if (error instanceof ApiError) return error;

  if (error instanceof ZodError) {
    return new ApiError(400, "VALIDATION_ERROR", "Invalid request data.", error.issues.map(issue => ({
      field: issue.path.map(String).join("."),
      code: issue.code,
    })));
  }
  if (error instanceof mongoose.Error.ValidationError) {
    return new ApiError(400, "VALIDATION_ERROR", "Invalid request data.",
      Object.keys(error.errors).map(field => ({ field, code: "invalid_value" })));
  }
  if (error instanceof mongoose.Error.CastError) {
    return new ApiError(400, "INVALID_VALUE", "Invalid field value.",
      [{ field: error.path, code: "invalid_type" }]);
  }
  if (error instanceof mongoose.mongo.MongoServerError && error.code === 11000) {
    return new ApiError(409, "DUPLICATE_RESOURCE", "A resource with this value already exists.");
  }
  if (error instanceof mongoose.mongo.MongoNetworkError ||
      error instanceof mongoose.mongo.MongoServerSelectionError ||
      error instanceof mongoose.Error.MongooseServerSelectionError) {
    return new ApiError(503, "DATABASE_UNAVAILABLE", "The database is temporarily unavailable.");
  }

  // Express body parsers attach a type and status to known HTTP errors.
  if (error instanceof Error && "type" in error && "status" in error) {
    if (error.type === "entity.parse.failed" && error.status === 400) {
      return new ApiError(400, "INVALID_JSON", "The request body contains invalid JSON.");
    }
    if (error.type === "entity.too.large" && error.status === 413) {
      return new ApiError(413, "PAYLOAD_TOO_LARGE", "The request body exceeds the allowed size.");
    }
    if ((error.type === "encoding.unsupported" || error.type === "charset.unsupported") && error.status === 415) {
      return new ApiError(415, "UNSUPPORTED_MEDIA_TYPE", "Unsupported request encoding.");
    }
  }

  return new ApiError(500, "INTERNAL_SERVER_ERROR", "An unexpected error occurred.");
}

export const errorHandler: ErrorRequestHandler = (error: unknown, req, res, next) => {
  if (res.headersSent) {
    next(error);
    return;
  }

  const apiError = normalizeError(error);
  if (apiError.statusCode >= 500) {
    // Keep credentials, request bodies and database details out of this log.
    console.error("API error", { requestId: res.get("X-Request-Id"), method: req.method, status: apiError.statusCode, code: apiError.code });
  }
  sendError(res, apiError);
};
