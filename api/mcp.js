import { createEvent, createTask, listEvents, listTasks, updateTask, database, ensureDatabase } from "./_lib/db.js";
import { createHash } from "node:crypto";

const tools = [
  { name: "list_events", description: "List EventOps events and their progress.", inputSchema: { type: "object", properties: {}, additionalProperties: false } },
  {
    name: "create_event",
    description: "Create an event workspace with date, venue, guest count, and optional starter tasks.",
    inputSchema: {
      type: "object",
      properties: {
        event_name: { type: "string", minLength: 1 },
        event_date: { type: "string", description: "YYYY-MM-DD" },
        venue: { type: "string" },
        expected_guests: { type: "integer", minimum: 1 },
        tasks: {
          type: "array",
          items: {
            type: "object",
            properties: {
              title: { type: "string" },
              due_date: { type: "string" },
              priority: { type: "string", enum: ["Normal", "High"] },
            },
            required: ["title"],
            additionalProperties: false,
          },
        },
      },
      required: ["event_name"],
      additionalProperties: false,
    },
  },
  { name: "list_tasks", description: "List planning tasks, optionally for one event.", inputSchema: { type: "object", properties: { event_id: { type: "string" } }, additionalProperties: false } },
  { name: "create_task", description: "Add an editable planning task to an event.", inputSchema: { type: "object", properties: { event_id: { type: "string" }, title: { type: "string", minLength: 1 }, due_date: { type: "string" }, priority: { type: "string", enum: ["Normal", "High"] }, owner: { type: "string" } }, required: ["title"], additionalProperties: false } },
  { name: "update_task", description: "Edit a task title, date, priority, or completion status.", inputSchema: { type: "object", properties: { task_id: { type: "string" }, title: { type: "string" }, due_date: { type: "string" }, priority: { type: "string", enum: ["Normal", "High"] }, completed: { type: "boolean" } }, required: ["task_id"], additionalProperties: false } },
];

async function run(name, args, userId) {
  if (name === "list_events") return listEvents(userId);
  if (name === "create_event") return createEvent(args, userId);
  if (name === "list_tasks") return listTasks(args, userId);
  if (name === "create_task") return createTask(args, userId);
  if (name === "update_task") return updateTask(args, userId);
  throw new Error(`Unknown tool: ${name}`);
}

function jsonRpc(res, id, result) { return res.status(200).json({ jsonrpc: "2.0", id, result }); }

export default async function handler(req, res) {
  if (req.method !== "POST") { res.setHeader("Allow", "POST"); return res.status(405).json({ error: "MCP uses POST" }); }
  try {
    const bearer = /^Bearer\s+(.+)$/i.exec(req.headers.authorization ?? "")?.[1];
    if (!bearer) { res.setHeader("WWW-Authenticate", 'Bearer realm="EventOps MCP"'); return res.status(401).json({ error: "A personal MCP token is required." }); }
    await ensureDatabase();
    const hash = createHash("sha256").update(bearer).digest("hex");
    const rows = await database()`SELECT user_id,id FROM mcp_tokens WHERE token_hash=${hash} AND revoked_at IS NULL`;
    if (!rows.length) { res.setHeader("WWW-Authenticate", 'Bearer realm="EventOps MCP", error="invalid_token"'); return res.status(401).json({ error: "Invalid or revoked MCP token." }); }
    req.eventopsUserId = rows[0].user_id;
    await database()`UPDATE mcp_tokens SET last_used_at=now() WHERE id=${rows[0].id}::uuid`;
  } catch (error) { console.error("mcp auth", error); return res.status(503).json({ error: "MCP authentication is temporarily unavailable." }); }
  const message = req.body;
  if (!message || message.jsonrpc !== "2.0" || typeof message.method !== "string") return res.status(400).json({ error: "Invalid JSON-RPC request" });
  const id = message.id ?? null;
  if (message.method === "notifications/initialized" || message.method.startsWith("notifications/")) return res.status(202).end();
  if (message.method === "initialize") {
    const requested = message.params?.protocolVersion;
    const supported = ["2025-11-25", "2025-06-18", "2024-11-05"];
    const protocolVersion = supported.includes(requested) ? requested : supported[0];
    return jsonRpc(res, id, { protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "eventops", version: "1.0.0" } });
  }
  if (message.method === "ping") return jsonRpc(res, id, {});
  if (message.method === "tools/list") return jsonRpc(res, id, { tools });
  if (message.method === "tools/call") {
    try {
      const value = await run(message.params?.name, message.params?.arguments ?? {}, req.eventopsUserId);
      return jsonRpc(res, id, { content: [{ type: "text", text: JSON.stringify(value) }], structuredContent: { result: value } });
    } catch (error) {
      return jsonRpc(res, id, { content: [{ type: "text", text: error.message }], isError: true });
    }
  }
  return res.status(200).json({ jsonrpc: "2.0", id, error: { code: -32601, message: "Method not found" } });
}
