/** An error that is safe to show to the client. */
export class HttpError extends Error {
  constructor(status, message, code = 'error') {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
  }
}

/** A failed call to the Higgsfield API. */
export class HiggsfieldError extends Error {
  constructor(message, { status = null, code = 'higgsfield_error', retryable = false, retryAfterMs = null } = {}) {
    super(message);
    this.name = 'HiggsfieldError';
    this.status = status;
    this.code = code;
    this.retryable = retryable;
    this.retryAfterMs = retryAfterMs;
  }
}
