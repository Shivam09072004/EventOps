import { createTask } from "./_lib/db.js";
import { requireUser } from "./_lib/auth.js";

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  try { const user = await requireUser(req, res); if (!user) return; return res.status(201).json(await createTask(req.body ?? {}, user.id)); }
  catch (error) { console.error("tasks", error); return res.status(400).json({ error: error.message }); }
}
