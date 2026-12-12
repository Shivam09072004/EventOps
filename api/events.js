import { createEvent } from "./_lib/db.js";

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  try { return res.status(201).json(await createEvent(req.body ?? {})); }
  catch (error) { console.error("events", error); return res.status(400).json({ error: error.message }); }
}
