import { neon } from "@neondatabase/serverless";
import { ensureAuthSchema } from "./auth.js";

const seedTasks = [
  ["Finalize keynote run of show", "Program · Alex Morgan", "2027-01-06", "High", false],
  ["Confirm final guest count with venue", "Guests · Alex Morgan", "2027-01-08", "High", false],
  ["Approve welcome signage proof", "Signage · Paper & Pine", "2027-01-07", "Normal", false],
  ["Share dietary requirements with catering", "Catering · Alex Morgan", "2027-01-09", "Normal", false],
  ["Test presentation and confidence monitor", "Production · Soundform AV", "2027-01-10", "Normal", false],
  ["Prepare check-in list and name badges", "Guest experience · Alex Morgan", "2027-01-11", "Normal", false],
  ["Confirm floral delivery window", "Florals · Fieldwork Studio", "2027-01-10", "Normal", false],
  ["Send final briefing to event team", "Team · Alex Morgan", "2027-01-11", "Normal", true],
  ["Sign off venue floor plan", "Venue · The Grand Hall", "2027-01-03", "Normal", true],
  ["Book photographer", "Photo · Lumen House", "2027-01-02", "Normal", true],
];

let sqlClient;
let ready;

export function database() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set. Connect a Neon Postgres database in Vercel.");
  sqlClient ??= neon(process.env.DATABASE_URL);
  return sqlClient;
}

export async function ensureDatabase() {
  if (!ready) ready = initializeDatabase();
  try { await ready; } catch (error) { ready = undefined; throw error; }
}

async function initializeDatabase() {
  await ensureAuthSchema();
  const sql = database();
  await sql`CREATE TABLE IF NOT EXISTS events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    event_date DATE,
    venue TEXT NOT NULL DEFAULT '',
    guest_count INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`;
  await sql`CREATE TABLE IF NOT EXISTS tasks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    detail TEXT NOT NULL DEFAULT 'Planning',
    due_date DATE,
    priority TEXT NOT NULL DEFAULT 'Normal' CHECK (priority IN ('Normal','High')),
    completed BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`;
  await sql`ALTER TABLE events ADD COLUMN IF NOT EXISTS owner_id TEXT REFERENCES "user"(id) ON DELETE CASCADE`;
  await sql`CREATE INDEX IF NOT EXISTS events_owner_created_idx ON events(owner_id, created_at DESC)`;
  await sql`CREATE INDEX IF NOT EXISTS tasks_event_created_idx ON tasks(event_id, created_at DESC)`;
  await sql`CREATE TABLE IF NOT EXISTS mcp_tokens (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    label TEXT NOT NULL DEFAULT 'Claude',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_used_at TIMESTAMPTZ,
    revoked_at TIMESTAMPTZ
  )`;
}

const dateOnly = (value) => {
  if (!value) return "";
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  const text = String(value);
  if (/^\d{4}-\d{2}-\d{2}/.test(text)) return text.slice(0, 10);
  const parsed = new Date(text);
  return Number.isNaN(parsed.getTime()) ? "" : parsed.toISOString().slice(0, 10);
};
const mapEvent = (e) => ({ id: e.id, name: e.name, date: dateOnly(e.event_date), venue: e.venue, guests: e.guest_count });
const mapTask = (t) => ({ id: t.id, event_id: t.event_id, name: t.title, detail: t.detail, due: dateOnly(t.due_date), priority: t.priority, done: t.completed });

async function removeLegacyDemoEvent(userId) {
  const sql = database();
  const demoEvents = await sql`SELECT id FROM events
    WHERE owner_id=${userId} AND name='Northstar Product Launch'
      AND event_date='2027-01-12'::date AND venue='The Grand Hall' AND guest_count=100`;
  const expected = new Set(seedTasks.map(([title]) => title));
  for (const event of demoEvents) {
    const tasks = await sql`SELECT title FROM tasks WHERE event_id=${event.id}`;
    if (tasks.length !== expected.size || tasks.some(({ title }) => !expected.has(title))) continue;
    await sql`DELETE FROM events WHERE id=${event.id} AND owner_id=${userId}`;
  }
}

export async function getState(userId) {
  await ensureDatabase();
  await removeLegacyDemoEvent(userId);
  const sql = database();
  const events = await sql`SELECT id,name,event_date,venue,guest_count FROM events WHERE owner_id=${userId} ORDER BY created_at DESC`;
  const tasks = await sql`SELECT t.id,t.event_id,t.title,t.detail,t.due_date,t.priority,t.completed FROM tasks t JOIN events e ON e.id=t.event_id WHERE e.owner_id=${userId} ORDER BY t.created_at DESC`;
  const taskGroups = new Map();
  for (const task of tasks) {
    const list = taskGroups.get(task.event_id) ?? [];
    list.push(mapTask(task)); taskGroups.set(task.event_id, list);
  }
  return { events: events.map(e => ({ ...mapEvent(e), tasks: taskGroups.get(e.id) ?? [] })) };
}

export async function listEvents(userId) {
  const { events } = await getState(userId);
  return events.map(({ tasks, ...event }) => ({ ...event, task_count: tasks.length, completed: tasks.filter(t => t.done).length }));
}

export async function createEvent(args, userId) {
  await ensureDatabase();
  const name = String(args.event_name ?? args.name ?? "").trim();
  if (!name) throw new Error("Event name is required");
  const sql = database();
  const rows = await sql`INSERT INTO events (owner_id,name,event_date,venue,guest_count)
    VALUES (${userId},${name},${args.event_date || args.date || null},${String(args.venue || "").slice(0,200)},${Math.max(0,Math.min(100000,Number(args.expected_guests ?? args.guests) || 0))})
    RETURNING id,name,event_date,venue,guest_count`;
  const event = mapEvent(rows[0]);
  for (const task of (args.tasks ?? []).slice(0,100)) await createTask({ event_id: event.id, title: task.title, due_date: task.due_date, priority: task.priority }, userId);
  return { ...event, tasks: [] };
}

export async function listTasks(args = {}, userId) {
  await ensureDatabase();
  const sql = database();
  const rows = args.event_id
    ? await sql`SELECT t.id,t.event_id,t.title,t.detail,t.due_date,t.priority,t.completed FROM tasks t JOIN events e ON e.id=t.event_id WHERE e.owner_id=${userId} AND t.event_id=${args.event_id}::uuid ORDER BY t.created_at DESC`
    : await sql`SELECT t.id,t.event_id,t.title,t.detail,t.due_date,t.priority,t.completed FROM tasks t JOIN events e ON e.id=t.event_id WHERE e.owner_id=${userId} ORDER BY t.created_at DESC`;
  return rows.map(mapTask);
}

export async function createTask(args, userId) {
  await ensureDatabase();
  const title = String(args.title ?? args.name ?? "").trim();
  if (!title) throw new Error("Task title is required");
  const sql = database();
  const rows = args.event_id
    ? await sql`INSERT INTO tasks(event_id,title,detail,due_date,priority)
        SELECT e.id,${title.slice(0,300)},${String(args.owner || "Planning").slice(0,120)},${args.due_date || args.due || null},${args.priority === "High" ? "High" : "Normal"} FROM events e WHERE e.id=${args.event_id}::uuid AND e.owner_id=${userId}
        RETURNING id,event_id,title,detail,due_date,priority,completed`
    : await sql`INSERT INTO tasks(event_id,title,detail,due_date,priority)
        SELECT e.id,${title.slice(0,300)},${String(args.owner || "Planning").slice(0,120)},${args.due_date || args.due || null},${args.priority === "High" ? "High" : "Normal"} FROM events e WHERE e.id=(SELECT id FROM events WHERE owner_id=${userId} ORDER BY created_at ASC LIMIT 1)
        RETURNING id,event_id,title,detail,due_date,priority,completed`;
  if (!rows.length) throw new Error("Event not found in your workspace");
  return mapTask(rows[0]);
}

export async function updateTask(args, userId) {
  await ensureDatabase();
  const id = args.task_id ?? args.id;
  if (!id) throw new Error("task_id is required");
  const sql = database();
  const rows = await sql`UPDATE tasks SET
    title=COALESCE(${args.title ?? null},title),
    due_date=CASE WHEN ${args.due_date !== undefined} THEN ${args.due_date || null}::date ELSE due_date END,
    priority=COALESCE(${args.priority ?? null},priority),
    completed=COALESCE(${args.completed ?? args.done ?? null},completed)
    WHERE id=${id}::uuid AND event_id IN (SELECT id FROM events WHERE owner_id=${userId})
    RETURNING id,event_id,title,detail,due_date,priority,completed`;
  if (!rows.length) throw new Error("Task not found");
  return mapTask(rows[0]);
}
