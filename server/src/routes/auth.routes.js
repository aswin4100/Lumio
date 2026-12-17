import { Router } from "express";
import bcrypt from "bcryptjs";
import { User, serializeUser } from "../models/User.js";
import {
  env,
  getAuthCookieOptions,
  getClearCookieOptions,
} from "../config/env.js";
import { requireAuth, signAuthToken } from "../middleware/auth.js";
import { validateAuthPayload } from "../utils/validation.js";

const router = Router();

/**
 * Asynchronously hashes a plaintext password using `bcryptjs` with the
 * configured salt round count (`env.bcryptSaltRounds`).
 *
 * @param {string} plainPassword
 * @returns {Promise<string>}
 */
export async function hashPassword(plainPassword) {
  if (typeof plainPassword !== "string" || plainPassword.length === 0) {
    throw new Error("Password must be a non-empty string");
  }
  return bcrypt.hash(plainPassword, env.bcryptSaltRounds);
}

/**
 * Asynchronously compares a plaintext login password against a stored bcrypt
 * hash in constant time. Returns `false` if either argument is missing/invalid.
 *
 * @param {string} plainPassword
 * @param {string} passwordHash
 * @returns {Promise<boolean>}
 */
export async function verifyPassword(plainPassword, passwordHash) {
  if (
    typeof plainPassword !== "string" ||
    plainPassword.length === 0 ||
    typeof passwordHash !== "string" ||
    passwordHash.length === 0
  ) {
    return false;
  }
  return bcrypt.compare(plainPassword, passwordHash);
}

/**
 * POST /api/auth/register
 * Creates a new user account, sets the httpOnly auth cookie, and returns the sanitized user.
 */
router.post("/register", async (req, res, next) => {
  try {
    const validation = validateAuthPayload("register", req.body);
    if (!validation.ok) {
      return res.status(400).json({ error: validation.error });
    }
    const { name, email, password } = validation.value;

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
    const validation = validateAuthPayload("login", req.body);
    if (!validation.ok) {
      return res.status(400).json({ error: validation.error });
    }
    const { email, password } = validation.value;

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
