export type ErrorDetail = {
  field: string;
  code: string;
};

/** An expected API failure whose message is safe to return to a client. */
export class ApiError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
    public readonly details?: readonly ErrorDetail[],
  ) {
    super(message);
    this.name = "ApiError";
    if (!Number.isInteger(statusCode) || statusCode < 400 || statusCode > 599) {
      throw new RangeError("ApiError requires an HTTP error status");
    }
  }
}
