import { Hono } from "hono";
import { getDB, findUser } from "../db.js";
import { simulatedDelay } from "../utils/delay.js";

export const authRoutes = new Hono();

// Mock token: base64 of JSON payload. No real signing — this is a mock.
function makeToken(userId: string): string {
  const payload = JSON.stringify({ sub: userId, iat: Date.now() });
  return Buffer.from(payload, "utf-8").toString("base64");
}

function parseToken(token: string): { sub: string } | null {
  try {
    const decoded = Buffer.from(token, "base64").toString("utf-8");
    const payload = JSON.parse(decoded);
    if (payload && typeof payload.sub === "string") return payload;
    return null;
  } catch {
    return null;
  }
}

// ── POST /api/v1/auth/login ─────────────────────────────────────────
authRoutes.post("/auth/login", async (c) => {
  await simulatedDelay();
  const body = await c.req.json<{ email?: string; password?: string }>();

  if (!body.email || !body.password) {
    return c.json({ error: "Email and password are required" }, 400);
  }

  const db = getDB();
  const user = [...db.users.values()].find(
    (u) => u.email.toLowerCase() === body.email!.toLowerCase(),
  );

  if (!user || body.password !== "123456") {
    return c.json({ error: "Invalid credentials" }, 401);
  }

  const token = makeToken(user.id);
  return c.json({ token, user });
});

// ── GET /api/v1/auth/me ─────────────────────────────────────────────
authRoutes.get("/auth/me", async (c) => {
  await simulatedDelay();

  const authHeader = c.req.header("Authorization");
  if (!authHeader?.startsWith("Bearer ")) {
    return c.json({ error: "Missing or invalid Authorization header" }, 401);
  }

  const token = authHeader.slice(7);
  const payload = parseToken(token);
  if (!payload) {
    return c.json({ error: "Invalid token" }, 401);
  }

  const user = findUser(payload.sub);
  if (!user) {
    return c.json({ error: "User not found" }, 404);
  }

  return c.json({ user });
});
