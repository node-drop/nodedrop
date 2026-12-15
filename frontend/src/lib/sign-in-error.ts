type SignInFailure = {
  status?: number;
  code?: string;
  error?: { code?: string; details?: { retryAfter?: number } };
};

/** Keep provider payloads and server diagnostics out of component state. */
export class SignInError extends Error {
  readonly code: string;
  readonly retryAfter: number;
  readonly status: number;

  constructor(failure: SignInFailure, retryHeader?: string | null) {
    const status = failure.status ?? 0;
    const code = failure.error?.code ?? failure.code;
    const limited = status === 429;
    const invalid = status === 401 || code === "INVALID_EMAIL_OR_PASSWORD" ||
      code === "INVALID_CREDENTIALS" || code === "USER_NOT_FOUND";
    super(limited ? "Too many login attempts." : invalid ? "Invalid email or password" : "Login failed. Please try again.");
    this.status = status;
    this.code = limited ? "RATE_LIMIT_EXCEEDED" : invalid ? "INVALID_CREDENTIALS"
      : code === "EMAIL_NOT_VERIFIED" || code === "ACCOUNT_DISABLED" ? code : "SIGN_IN_FAILED";
    const seconds = retryHeader && !/^\d+$/.test(retryHeader)
      ? (Date.parse(retryHeader) - Date.now()) / 1000
      : Number(retryHeader || failure.error?.details?.retryAfter);
    this.retryAfter = limited ? (Number.isFinite(seconds) && seconds > 0 ? Math.ceil(seconds) : 60) : 0;
  }
}
