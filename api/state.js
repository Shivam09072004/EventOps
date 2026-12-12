import { getState } from "./_lib/db.js";
import { requireUser } from "./_lib/auth.js";

export default async function handler(req, res) {
  if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed" });
  try { const user = await requireUser(req, res); if (!user) return; return res.status(200).json(await getState(user.id)); }
  catch (error) { console.error("state", error); return res.status(500).json({ error: "Could not load your workspace." }); }
}
