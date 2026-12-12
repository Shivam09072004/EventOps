import { updateTask } from "../_lib/db.js";
import { requireUser } from "../_lib/auth.js";

export default async function handler(req, res) {
  if (req.method !== "PATCH") return res.status(405).json({ error: "Method not allowed" });
  try { const user = await requireUser(req, res); if (!user) return; return res.status(200).json(await updateTask({ ...req.body, task_id: req.query.id }, user.id)); }
  catch (error) { console.error("task update", error); return res.status(400).json({ error: error.message }); }
}
