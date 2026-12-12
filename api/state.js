import { getState } from "./_lib/db.js";

export default async function handler(req, res) {
  if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed" });
  try { return res.status(200).json(await getState()); }
  catch (error) { console.error("state", error); return res.status(500).json({ error: error.message }); }
}
