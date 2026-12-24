import { type Response, Router, urlencoded } from "express";
import { z } from "zod";
import { signToken } from "../lib/auth.js";
import { prisma } from "../lib/db.js";
import { startEmailRequest } from "../lib/email-limiter.js";
import {
  consumeEmailToken,
  sendPasswordResetEmail,
  sendVerificationEmail,
} from "../lib/email-tokens.js";
import { AppError } from "../lib/errors.js";
import { loginSucceeded, startLoginAttempt } from "../lib/login-limiter.js";
import { hashPassword, verifyPassword } from "../lib/passwords.js";
import {
  issueRefreshToken,
  revokeAllSessions,
  revokeSession,
  rotateRefreshToken,
} from "../lib/refresh-tokens.js";
import { confirmPage, verifiedPage } from "../lib/verify-page.js";
import { requireAuth } from "../middleware/auth.js";

// No role field: Zod drops unknown keys, so nobody can register themselves as ADMIN.
const registerBody = z.object({
  email: z.email().toLowerCase(),
  // argon2 has no 72-byte limit like bcrypt, but a cap stops huge passwords tying up the CPU.
  password: z.string().min(8).max(128),
  name: z.string().trim().min(1).max(100),
});

const loginBody = z.object({
  email: z.email().toLowerCase(),
  password: z.string().min(1).max(128),
});

const refreshBody = z.object({ refreshToken: z.string().min(1).max(200) });

// base64url only: the GET page puts it into HTML.
const verifyInput = z.object({
  token: z.string().regex(/^[A-Za-z0-9_-]{1,200}$/),
});

const forgotBody = z.object({ email: z.email().toLowerCase() });

const resetBody = z.object({
  token: z.string().min(1).max(200),
  password: registerBody.shape.password,
});

// Sending can fail (SMTP down). The account still exists, and the user can ask for a new email.
const logMailError = (err: unknown) =>
  console.error("Could not send email:", err);

/** 429 when this inbox or IP has asked for too many emails. */
function limitEmails(res: Response, ip: string | undefined, email: string) {
  const wait = startEmailRequest(ip ?? "unknown", email);
  if (wait > 0) {
    res.set("Retry-After", String(wait));
    throw new AppError(
      429,
      "TOO_MANY_REQUESTS",
      "Too many emails requested. Try again later",
    );
  }
}

export const authRouter = Router();

authRouter.post("/register", async (req, res) => {
  const { email, password, name } = registerBody.parse(req.body);
  const passwordHash = await hashPassword(password);
  // A taken email hits the unique constraint: P2002, so 409.
  const user = await prisma.user.create({
    data: { email, passwordHash, name },
  });
  const refreshToken = await issueRefreshToken(user.id);
  await sendVerificationEmail(user).catch(logMailError);
  res.status(201).json({ accessToken: signToken(user), refreshToken, user });
});

authRouter.post("/login", async (req, res) => {
  const { email, password } = loginBody.parse(req.body);
  // req.ip is the client's address (see TRUST_PROXY in app.ts when running behind a proxy).
  const ip = req.ip ?? "unknown";
  const wait = startLoginAttempt(ip, email);
  if (wait > 0) {
    // Retry-After tells the client how many seconds until it can try again.
    res.set("Retry-After", String(wait));
    throw new AppError(
      429,
      "TOO_MANY_ATTEMPTS",
      "Too many login attempts. Try again later",
    );
  }
  const user = await prisma.user.findUnique({
    where: { email },
    omit: { passwordHash: false },
  });
  // Always run verify, even with no user, so both failures take the same time.
  const ok = await verifyPassword(user?.passwordHash, password);
  // Same answer for "no such user" and "wrong password", so the response doesn't reveal which emails exist.
  if (!user || !ok) {
    throw new AppError(
      401,
      "INVALID_CREDENTIALS",
      "Email or password is incorrect",
    );
  }
  loginSucceeded(ip, email);
  const { passwordHash: _, ...safeUser } = user;
  // Every login starts a new session (a new token family), so each device can log out on its own.
  const refreshToken = await issueRefreshToken(user.id);
  res.json({ accessToken: signToken(user), refreshToken, user: safeUser });
});

// No bearer token needed: the access token has usually expired by the time a client calls this.
authRouter.post("/refresh", async (req, res) => {
  const { refreshToken } = refreshBody.parse(req.body);
  const { user, refreshToken: next } = await rotateRefreshToken(refreshToken);
  res.json({ accessToken: signToken(user), refreshToken: next });
});

// 204 even for an unknown token: logging out twice isn't an error.
authRouter.post("/logout", async (req, res) => {
  const { refreshToken } = refreshBody.parse(req.body);
  await revokeSession(refreshToken);
  res.status(204).end();
});

authRouter.post("/logout-all", requireAuth, async (req, res) => {
  await revokeAllSessions(req.user!.id);
  res.status(204).end();
});

// The link in the email. It only shows a button: a GET must not change anything, and mail
// scanners open links on their own.
authRouter.get("/verify-email", (req, res) => {
  const { token } = verifyInput.parse(req.query);
  res.type("html").send(confirmPage(token));
});

// Using the token proves the user reads that inbox. JSON from API clients, a form post from the page.
authRouter.post(
  "/verify-email",
  urlencoded({ extended: false }),
  async (req, res) => {
    const { token } = verifyInput.parse(req.body);
    const userId = await consumeEmailToken(token, "VERIFY_EMAIL");
    const user = await prisma.user.update({
      where: { id: userId },
      data: { emailVerifiedAt: new Date() },
    });
    // The page's form gets a page back; API clients get the user.
    if (req.accepts(["json", "html"]) === "html") {
      res.type("html").send(verifiedPage());
      return;
    }
    res.json(user);
  },
);

authRouter.post("/verify-email/resend", requireAuth, async (req, res) => {
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: req.user!.id },
  });
  if (user.emailVerifiedAt) {
    throw new AppError(409, "ALREADY_VERIFIED", "Email is already verified");
  }
  limitEmails(res, req.ip, user.email);
  await sendVerificationEmail(user);
  res.status(204).end();
});

// Always 204, whether or not the email has an account, so this can't be used to find accounts.
// The email goes out in the background: waiting for SMTP would make "account exists" slower.
authRouter.post("/forgot-password", async (req, res) => {
  const { email } = forgotBody.parse(req.body);
  // Before the lookup, so a 429 doesn't depend on whether the account exists.
  limitEmails(res, req.ip, email);
  const user = await prisma.user.findUnique({ where: { email } });
  if (user) sendPasswordResetEmail(user).catch(logMailError);
  res.status(204).end();
});

authRouter.post("/reset-password", async (req, res) => {
  const { token, password } = resetBody.parse(req.body);
  // Hash first: argon2 is slow, and the transaction shouldn't hold its locks while it runs.
  const passwordHash = await hashPassword(password);

  await prisma.$transaction(async (tx) => {
    const userId = await consumeEmailToken(token, "RESET_PASSWORD", tx);
    await tx.user.update({ where: { id: userId }, data: { passwordHash } });
    // The reset link came through the inbox, so the address is proven too.
    await tx.user.updateMany({
      where: { id: userId, emailVerifiedAt: null },
      data: { emailVerifiedAt: new Date() },
    });
    // Log out every session: if the password leaked, the attacker's refresh tokens die here.
    await tx.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  });
  res.status(204).end();
});

authRouter.get("/me", requireAuth, async (req, res) => {
  const user = await prisma.user.findUnique({ where: { id: req.user!.id } });
  if (!user) throw new AppError(404, "NOT_FOUND", "User not found");
  res.json(user);
});
