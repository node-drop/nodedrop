import { createTransport } from "nodemailer";

const expiryMinutes = 30;
export const resetPasswordTokenExpiresIn = expiryMinutes * 60;

/** Build reset links from the installation origin, never a request-supplied redirect. */
export function smtpSettings(env: NodeJS.ProcessEnv) {
  const host = env.SMTP_HOST?.trim();
  if (!host) return undefined;
  const from = env.SMTP_FROM?.trim();
  const port = Number(env.SMTP_PORT || 587);
  const secure = port === 465;
  if (!from || /[\r\n]/.test(from) || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("Provide SMTP_FROM and a valid SMTP_PORT");
  }
  if (!!env.SMTP_USER !== !!env.SMTP_PASSWORD) {
    throw new Error("Set SMTP_USER and SMTP_PASSWORD together");
  }
  const origin = new URL(env.FRONTEND_URL || "http://localhost:3000").origin;
  const transport = createTransport({
    host, port, secure,
    requireTLS: !secure && env.SMTP_REQUIRE_TLS !== "false",
    auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASSWORD } : undefined,
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
    disableFileAccess: true,
    disableUrlAccess: true,
  });

  return { transport, origin, from };
}

export function createResetMailer(env: NodeJS.ProcessEnv) {
  const settings = smtpSettings(env);
  if (!settings) return undefined;
  const { transport, origin, from } = settings;
  return async ({ user, token }: { user: { email: string }; token: string }) => {
    const link = new URL("/reset-password", origin);
    link.searchParams.set("token", token);
    // Keep SMTP latency and failures out of the public, account-neutral response.
    void transport.sendMail({
      from,
      to: { name: "", address: user.email },
      subject: "Reset your NodeDrop password",
      text: [
        "Use this link to choose a new NodeDrop password.",
        link.href,
        "The link expires in " + expiryMinutes + " minutes and can be used once.",
        "If you did not request this change, you can ignore this message.",
      ].join("\n\n"),
    }).catch(() => console.error("[Auth] Password reset email delivery failed"));
  };
}
