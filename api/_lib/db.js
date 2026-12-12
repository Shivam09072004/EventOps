import { neon } from "@neondatabase/serverless";

const SEED_EVENT_ID = "00000000-0000-4000-8000-000000000026";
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
  const found = await sql`SELECT id FROM events WHERE id = ${SEED_EVENT_ID}::uuid`;
  if (!found.length) {
    await sql`INSERT INTO events (id,name,event_date,venue,guest_count)
      VALUES (${SEED_EVENT_ID}::uuid,'Northstar Product Launch','2027-01-12','The Grand Hall',100)`;
    for (const [title, detail, due, priority, completed] of seedTasks) {
      await sql`INSERT INTO tasks (event_id,title,detail,due_date,priority,completed)
        VALUES (${SEED_EVENT_ID}::uuid,${title},${detail},${due}::date,${priority},${completed})`;
    }
  }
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

export async function getState() {
  await ensureDatabase();
  const sql = database();
  const events = await sql`SELECT id,name,event_date,venue,guest_count FROM events ORDER BY created_at DESC`;
  const tasks = await sql`SELECT id,event_id,title,detail,due_date,priority,completed FROM tasks ORDER BY created_at DESC`;
  const taskGroups = new Map();
  for (const task of tasks) {
    const list = taskGroups.get(task.event_id) ?? [];
    list.push(mapTask(task)); taskGroups.set(task.event_id, list);
  }
  return { events: events.map(e => ({ ...mapEvent(e), tasks: taskGroups.get(e.id) ?? [] })) };
}

export async function listEvents() {
  const { events } = await getState();
  return events.map(({ tasks, ...event }) => ({ ...event, task_count: tasks.length, completed: tasks.filter(t => t.done).length }));
}

export async function createEvent(args) {
  await ensureDatabase();
  const name = String(args.event_name ?? args.name ?? "").trim();
  if (!name) throw new Error("Event name is required");
  const sql = database();
  const rows = await sql`INSERT INTO events (name,event_date,venue,guest_count)
    VALUES (${name},${args.event_date || args.date || null},${args.venue || ""},${Number(args.expected_guests ?? args.guests) || 0})
    RETURNING id,name,event_date,venue,guest_count`;
  const event = mapEvent(rows[0]);
  for (const task of args.tasks ?? []) await createTask({ event_id: event.id, title: task.title, due_date: task.due_date, priority: task.priority });
  return { ...event, tasks: [] };
}

export async function listTasks(args = {}) {
  await ensureDatabase();
  const sql = database();
  const rows = args.event_id
    ? await sql`SELECT id,event_id,title,detail,due_date,priority,completed FROM tasks WHERE event_id=${args.event_id}::uuid ORDER BY created_at DESC`
    : await sql`SELECT id,event_id,title,detail,due_date,priority,completed FROM tasks ORDER BY created_at DESC`;
  return rows.map(mapTask);
}

export async function createTask(args) {
  await ensureDatabase();
  const title = String(args.title ?? args.name ?? "").trim();
  if (!title) throw new Error("Task title is required");
  const sql = database();
  const rows = args.event_id
    ? await sql`INSERT INTO tasks(event_id,title,detail,due_date,priority)
        VALUES(${args.event_id}::uuid,${title},${args.owner || "Planning · Alex Morgan"},${args.due_date || args.due || null},${args.priority === "High" ? "High" : "Normal"})
        RETURNING id,event_id,title,detail,due_date,priority,completed`
    : await sql`INSERT INTO tasks(event_id,title,detail,due_date,priority)
        VALUES(${SEED_EVENT_ID}::uuid,${title},${args.owner || "Planning · Alex Morgan"},${args.due_date || args.due || null},${args.priority === "High" ? "High" : "Normal"})
        RETURNING id,event_id,title,detail,due_date,priority,completed`;
  return mapTask(rows[0]);
}

export async function updateTask(args) {
  await ensureDatabase();
  const id = args.task_id ?? args.id;
  if (!id) throw new Error("task_id is required");
  const sql = database();
  const rows = await sql`UPDATE tasks SET
    title=COALESCE(${args.title ?? null},title),
    due_date=CASE WHEN ${args.due_date !== undefined} THEN ${args.due_date || null}::date ELSE due_date END,
    priority=COALESCE(${args.priority ?? null},priority),
    completed=COALESCE(${args.completed ?? args.done ?? null},completed)
    WHERE id=${id}::uuid
    RETURNING id,event_id,title,detail,due_date,priority,completed`;
  if (!rows.length) throw new Error("Task not found");
  return mapTask(rows[0]);
}
