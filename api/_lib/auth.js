import { betterAuth } from "better-auth";
import { toNodeHandler, fromNodeHeaders } from "better-auth/node";
import { getMigrations } from "better-auth/db/migration";
import { Pool } from "pg";

const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 5, idleTimeoutMillis: 10_000, connectionTimeoutMillis: 5_000 });
const baseURL = process.env.BETTER_AUTH_URL || "https://eventops-chi.vercel.app";
if (!process.env.BETTER_AUTH_SECRET || process.env.BETTER_AUTH_SECRET.length < 32) throw new Error("Set BETTER_AUTH_SECRET to a unique secret with at least 32 characters.");

export const auth = betterAuth({
  database: pool,
  baseURL,
  secret: process.env.BETTER_AUTH_SECRET,
  trustedOrigins: [baseURL, "http://localhost:3000", "http://localhost:5173"],
  emailAndPassword: { enabled: true, minPasswordLength: 12, maxPasswordLength: 128 },
  rateLimit: { enabled: true, window: 60, max: 10, storage: "database" },
  advanced: { useSecureCookies: true },
});

let migration;
export async function ensureAuthSchema() {
  if (!process.env.DATABASE_URL || !process.env.BETTER_AUTH_SECRET) throw new Error("Authentication is not configured");
  if (!migration) migration = getMigrations(auth.options).then(({ runMigrations }) => runMigrations());
  try { await migration; } catch (error) { migration = undefined; throw error; }
}

export async function currentUser(req) {
  await ensureAuthSchema();
  const session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) });
  return session?.user ?? null;
}

export async function requireUser(req, res) {
  const user = await currentUser(req);
  if (!user) { res.status(401).json({ error: "Please sign in to continue." }); return null; }
  return user;
}

export async function authHandler(req, res) {
  await ensureAuthSchema();
  return toNodeHandler(auth.handler)(req, res);
}

export { pool };
