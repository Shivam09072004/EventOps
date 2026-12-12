import { authHandler } from "../_lib/auth.js";

export const config = { api: { bodyParser: false } };

export default async function handler(req, res) {
  try { return await authHandler(req, res); }
  catch (error) { console.error("auth get-session", error); return res.status(500).json({ error: "Authentication is temporarily unavailable." }); }
}
