import { Router } from "express";
import bcrypt from "bcryptjs";
import { User, serializeUser } from "../models/User.js";
import {
  env,
  getAuthCookieOptions,
  getClearCookieOptions,
} from "../config/env.js";
import { requireAuth, signAuthToken } from "../middleware/auth.js";

const router = Router();

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD_LENGTH = 8;

/**
 * TODO (Phase 1 - Core Logic #1): Implement password hashing with bcryptjs.
 *
 * Purpose:
 *   Asynchronously hashes a plaintext password using `bcryptjs` with the
 *   salt round count configured in `env.bcryptSaltRounds`.
 *
 * Docs:
 *   https://github.com/dcodeIO/bcrypt.js#usage---async
 *   Note: bcrypt silently truncates inputs longer than 72 UTF-8 bytes
 *   (bcryptjs v3 provides `bcrypt.truncates(password)` to detect this if desired).
 *
 * @param {string} plainPassword
 *   Raw user password to hash. Must be a non-empty string.
 * @returns {Promise<string>}
 *   Resolves to the salted bcrypt hash string (e.g., `$2b$12$...`).
 *   Rejects with an Error if `plainPassword` is not a non-empty string.
 *   Side effects: None.
 *
 * Test cases / assertions to write:
 *   1. Returns a string that does NOT equal `plainPassword` and starts with `$2a$` or `$2b$`.
 *   2. Hashing the same password twice produces two different hashes (unique random salts).
 *   3. Embedded cost factor matches `env.bcryptSaltRounds` (e.g., `$12$` for 12 rounds).
 *   4. Rejects when called with `""`, `null`, `undefined`, or a non-string value.
 */
export async function hashPassword(plainPassword) {
  // TODO: Replace this stub with your bcryptjs implementation.
  // Hint: validate `typeof plainPassword === "string" && plainPassword.length > 0`,
  // then `return bcrypt.hash(plainPassword, env.bcryptSaltRounds);`
  void bcrypt;
  void env;
  void plainPassword;
  throw new Error("TODO: implement hashPassword(plainPassword)");
}

/**
 * TODO (Phase 1 - Core Logic #2): Implement password verification with bcryptjs.
 *
 * Purpose:
 *   Asynchronously compares a plaintext login password against a stored
 *   bcrypt hash in constant time.
 *
 * Docs:
 *   https://github.com/dcodeIO/bcrypt.js#usage---async
 *
 * @param {string} plainPassword
 *   Candidate plaintext password submitted at login.
 * @param {string} passwordHash
 *   Stored bcrypt hash from `user.passwordHash`.
 * @returns {Promise<boolean>}
 *   Resolves to `true` if `plainPassword` matches `passwordHash`, `false` otherwise.
 *   Returns `false` (rather than throwing) if either input is missing or not a string.
 *   Side effects: None.
 *
 * Test cases / assertions to write:
 *   1. Returns `true` when given the original password and its `hashPassword()` output.
 *   2. Returns `false` when given a wrong password against a valid hash.
 *   3. Returns `false` when `plainPassword` or `passwordHash` is empty or non-string.
 */
export async function verifyPassword(plainPassword, passwordHash) {
  // TODO: Replace this stub with your bcryptjs implementation.
  // Hint: if either argument is not a non-empty string, return false;
  // otherwise `return bcrypt.compare(plainPassword, passwordHash);`
  void bcrypt;
  void plainPassword;
  void passwordHash;
  throw new Error("TODO: implement verifyPassword(plainPassword, passwordHash)");
}

/**
 * POST /api/auth/register
 * Creates a new user account, sets the httpOnly auth cookie, and returns the sanitized user.
 */
router.post("/register", async (req, res, next) => {
  try {
    const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
    const email =
      typeof req.body?.email === "string"
        ? req.body.email.trim().toLowerCase()
        : "";
    const password =
      typeof req.body?.password === "string" ? req.body.password : "";

    if (!name) {
      return res.status(400).json({ error: "Name is required" });
    }
    if (!EMAIL_REGEX.test(email)) {
      return res.status(400).json({ error: "A valid email address is required" });
    }
    if (password.length < MIN_PASSWORD_LENGTH) {
      return res.status(400).json({
        error: `Password must be at least ${MIN_PASSWORD_LENGTH} characters`,
      });
    }
    if (Buffer.byteLength(password, "utf8") > 72) {
      return res.status(400).json({
        error: "Password must be 72 bytes or fewer",
      });
    }

    const existingUser = await User.exists({ email });
    if (existingUser) {
      return res
        .status(409)
        .json({ error: "An account with this email already exists" });
    }

    const passwordHash = await hashPassword(password);
    const user = await User.create({ name, email, passwordHash });

    const token = signAuthToken({ userId: user._id.toString() });
    res.cookie(env.cookieName, token, getAuthCookieOptions());

    return res.status(201).json({ user: serializeUser(user) });
  } catch (err) {
    if (err?.code === 11000) {
      return res
        .status(409)
        .json({ error: "An account with this email already exists" });
    }
    return next(err);
  }
});

/**
 * POST /api/auth/login
 * Authenticates an existing user, sets the httpOnly auth cookie, and returns the sanitized user.
 */
router.post("/login", async (req, res, next) => {
  try {
    const email =
      typeof req.body?.email === "string"
        ? req.body.email.trim().toLowerCase()
        : "";
    const password =
      typeof req.body?.password === "string" ? req.body.password : "";

    if (!email || !password) {
      return res.status(400).json({ error: "Email and password are required" });
    }

    const user = await User.findOne({ email }).select("+passwordHash");
    if (!user) {
      return res.status(401).json({ error: "Invalid email or password" });
    }

    const isPasswordValid = await verifyPassword(password, user.passwordHash);
    if (!isPasswordValid) {
      return res.status(401).json({ error: "Invalid email or password" });
    }

    const token = signAuthToken({ userId: user._id.toString() });
    res.cookie(env.cookieName, token, getAuthCookieOptions());

    return res.status(200).json({ user: serializeUser(user) });
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/auth/logout
 * Clears the httpOnly auth cookie using matching structural cookie attributes.
 */
router.post("/logout", (_req, res) => {
  res.clearCookie(env.cookieName, getClearCookieOptions());
  return res.status(200).json({ message: "Logged out" });
});

/**
 * GET /api/auth/me
 * Verifies the active session cookie and returns the currently authenticated user.
 */
router.get("/me", requireAuth, async (req, res, next) => {
  try {
    const user = await User.findById(req.userId);
    if (!user) {
      res.clearCookie(env.cookieName, getClearCookieOptions());
      return res.status(401).json({ error: "User not found" });
    }

    return res.status(200).json({ user: serializeUser(user) });
  } catch (err) {
    return next(err);
  }
});

export default router;
