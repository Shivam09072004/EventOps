import { randomBytes, createHash } from "node:crypto";
import { database, ensureDatabase } from "./_lib/db.js";
import { requireUser } from "./_lib/auth.js";

export default async function handler(req, res) {
  try {
    const user = await requireUser(req, res);
    if (!user) return;
    await ensureDatabase();
    const sql = database();
    if (req.method === "GET") {
      const tokens = await sql`SELECT id,label,created_at,last_used_at FROM mcp_tokens WHERE user_id=${user.id} AND revoked_at IS NULL ORDER BY created_at DESC`;
      return res.status(200).json({ tokens });
    }
    if (req.method === "POST") {
      const label = String(req.body?.label || "Claude").trim().slice(0, 60) || "Claude";
      const token = `evt_${randomBytes(32).toString("base64url")}`;
      const hash = createHash("sha256").update(token).digest("hex");
      const rows = await sql`INSERT INTO mcp_tokens(user_id,token_hash,label) VALUES(${user.id},${hash},${label}) RETURNING id,label,created_at`;
      return res.status(201).json({ token, ...rows[0], message: "Copy this token now. It cannot be viewed again." });
    }
    if (req.method === "DELETE") {
      const id = String(req.query.id || "");
      if (!id) return res.status(400).json({ error: "Token id is required." });
      const rows = await sql`UPDATE mcp_tokens SET revoked_at=now() WHERE id=${id}::uuid AND user_id=${user.id} AND revoked_at IS NULL RETURNING id`;
      return rows.length ? res.status(200).json({ ok: true }) : res.status(404).json({ error: "Token not found." });
    }
    res.setHeader("Allow", "GET, POST, DELETE");
    return res.status(405).json({ error: "Method not allowed" });
  } catch (error) {
    console.error("mcp tokens", error);
    return res.status(500).json({ error: "Could not manage MCP tokens." });
  }
}
