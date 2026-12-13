const $ = (selector) => document.querySelector(selector);
let db = { events: [] };
let active = null;
let filter = "all";
let currentView = "overview";
let signedInUser = null;
let tourStep = 0;
let tourSteps = [];
const pendingTaskStates = new Map();
const pendingTaskWrites = new Set();

const today = new Date();
const dateLabel = (value) => {
  if (!value) return "Not set";
  const date = new Date(`${value}T12:00:00`);
  return Number.isNaN(date.getTime()) ? "Not set" : date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
};
const fullDateLabel = (value) => {
  if (!value) return "Date to be confirmed";
  return new Date(`${value}T12:00:00`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" });
};
const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);

function updateGreeting() {
  const firstName = (signedInUser?.name || signedInUser?.email || "there").trim().split(/[\s@]/)[0];
  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  $("#greeting").textContent = `${greeting}, ${firstName}`;
  $("#currentDate").textContent = new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" });
}

async function api(url, method = "GET", data) {
  const response = await fetch(url, {
    method,
    headers: { "content-type": "application/json" },
    body: data ? JSON.stringify(data) : undefined,
    credentials: "same-origin",
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || body.message || "Request failed");
  return body;
}

function toast(message) {
  const element = $("#toast");
  element.textContent = message;
  element.classList.add("show");
  clearTimeout(window.toastTimer);
  window.toastTimer = setTimeout(() => element.classList.remove("show"), 2400);
}

function close(selector) { $(selector).classList.remove("open"); }
function open(selector) { $(selector).classList.add("open"); }

function updateStats() {
  const allTasks = db.events.flatMap((event) => event.tasks || []);
  const openTasks = allTasks.filter((task) => !task.done);
  const dueSoon = openTasks.filter((task) => {
    if (!task.due) return false;
    const due = new Date(`${task.due}T23:59:59`);
    const days = (due - new Date()) / 86400000;
    return days >= 0 && days <= 7;
  }).length;
  const completed = allTasks.filter((task) => task.done).length;
  const values = document.querySelectorAll(".stat .number");
  const labels = document.querySelectorAll(".stat .statline");
  const notes = document.querySelectorAll(".stat .note");
  values[0].textContent = db.events.length;
  values[1].textContent = openTasks.length;
  values[2].textContent = dueSoon;
  values[3].textContent = allTasks.length ? `${completed} / ${allTasks.length}` : "—";
  labels[0].childNodes[0].textContent = "Events";
  labels[1].childNodes[0].textContent = "Open tasks";
  labels[2].childNodes[0].textContent = "Due in 7 days";
  labels[3].childNodes[0].textContent = "Tasks complete";
  notes[0].textContent = "In your workspace";
  notes[1].textContent = "Across all events";
  notes[2].textContent = "Coming up next";
  notes[3].textContent = allTasks.length ? `${Math.round(completed / allTasks.length * 100)}% of your plan` : "Add your first task";
  $("#eventCount").textContent = db.events.length;
  $("#taskCountNav").textContent = openTasks.length;
  const notificationDot = $("#notifications .dot");
  if (notificationDot) notificationDot.hidden = openTasks.length === 0;
}

function renderTaskRows(tasks, showEvent = false) {
  if (!tasks.length) return '<div class="empty">No tasks yet. Add a task to make the next step clear.</div>';
  return tasks.map(({ task, event }) => `
    <div class="task ${task.done ? "done" : ""}">
      <button class="check ${task.done ? "done" : ""}" data-task="${esc(task.id)}" aria-label="${task.done ? "Reopen" : "Complete"} ${esc(task.name)}" aria-pressed="${task.done}" aria-busy="${pendingTaskStates.has(task.id)}">${task.done ? "✓" : ""}</button>
      <div class="task-copy"><div class="taskname">${esc(task.name)}</div><div class="tasksub">${showEvent ? `${esc(event.name)} · ` : ""}${esc(task.detail || "Planning")}</div></div>
      <span class="due ${!task.done && task.priority === "High" ? "soon" : ""}">${esc(dateLabel(task.due))}</span>
      <span class="tag ${task.done ? "done" : task.priority === "High" ? "high" : "normal"}">${task.done ? "Complete" : esc(task.priority || "Normal")}</span>
      <button class="more" data-edit-task="${esc(task.id)}" aria-label="Edit ${esc(task.name)}" title="Edit task">···</button>
    </div>`).join("");
}

function findTask(taskId) {
  return db.events.flatMap((event) => event.tasks || []).find((item) => item.id === taskId);
}

function syncTaskCheckbox(taskId) {
  const task = findTask(taskId);
  if (!task) return;
  document.querySelectorAll("[data-task]").forEach((button) => {
    if (button.dataset.task !== taskId) return;
    button.classList.toggle("done", task.done);
    button.textContent = task.done ? "✓" : "";
    button.setAttribute("aria-label", `${task.done ? "Reopen" : "Complete"} ${task.name}`);
    button.setAttribute("aria-pressed", String(task.done));
    button.setAttribute("aria-busy", String(pendingTaskStates.has(taskId)));
    const row = button.closest(".task");
    if (!row) return;
    row.classList.toggle("done", task.done);
    const tag = row.querySelector(".tag");
    if (tag) {
      tag.className = `tag ${task.done ? "done" : task.priority === "High" ? "high" : "normal"}`;
      tag.textContent = task.done ? "Complete" : task.priority || "Normal";
    }
    row.querySelector(".due")?.classList.toggle("soon", !task.done && task.priority === "High");
    const visibleByFilter = filter === "all" || (filter === "done" ? task.done : !task.done);
    if (!visibleByFilter && (currentView === "overview" || currentView === "my-tasks")) row.remove();
  });
  const owningEvent = db.events.find((item) => item.tasks?.some((entry) => entry.id === taskId));
  const eventCard = owningEvent && Array.from(document.querySelectorAll("[data-event-card]")).find((card) => card.dataset.eventCard === owningEvent.id);
  if (eventCard && owningEvent) {
    const tasks = owningEvent.tasks || [];
    const completed = tasks.filter((item) => item.done).length;
    const progress = eventCard.querySelector(".event-progress i");
    if (progress) progress.style.width = (tasks.length ? completed / tasks.length * 100 : 0) + "%";
    const summary = eventCard.querySelector(".event-progress-row span");
    if (summary) summary.textContent = completed + " of " + tasks.length + " tasks complete";
  }
  updateStats();
  if (currentView === "overview") renderAside();
}

async function persistTaskState(taskId, lastSaved) {
  if (pendingTaskWrites.has(taskId)) return;
  pendingTaskWrites.add(taskId);
  try {
    while (pendingTaskStates.has(taskId)) {
      const requested = pendingTaskStates.get(taskId).desired;
      await api(`/api/tasks/${encodeURIComponent(taskId)}`, "PATCH", { completed: requested });
      lastSaved = requested;
      if (pendingTaskStates.get(taskId)?.desired === requested) pendingTaskStates.delete(taskId);
    }
  } catch (error) {
    const task = findTask(taskId);
    pendingTaskStates.delete(taskId);
    if (task) task.done = lastSaved;
    syncTaskCheckbox(taskId);
    toast(`Could not save task: ${error.message}`);
  } finally {
    pendingTaskWrites.delete(taskId);
    syncTaskCheckbox(taskId);
  }
}

function toggleTask(taskId) {
  const task = findTask(taskId);
  if (!task) return;
  const existing = pendingTaskStates.get(taskId);
  const lastSaved = existing ? existing.lastSaved : task.done;
  task.done = !task.done;
  pendingTaskStates.set(taskId, { desired: task.done, lastSaved });
  syncTaskCheckbox(taskId);
  toast(task.done ? "Task marked complete" : "Task reopened");
  void persistTaskState(taskId, lastSaved);
}

document.addEventListener("click", (event) => {
  const button = event.target instanceof Element ? event.target.closest("[data-task]") : null;
  if (!button) return;
  event.preventDefault();
  toggleTask(button.dataset.task);
}, true);

document.addEventListener("click", (event) => {
  const button = event.target instanceof Element ? event.target.closest("[data-edit-task]") : null;
  if (!button) return;
  const task = findTask(button.dataset.editTask);
  if (!task) return;
  $("#editTaskId").value = task.id;
  $("#editTaskName").value = task.name;
  $("#editTaskDate").value = task.due || "";
  $("#editTaskPriority").value = task.priority || "Normal";
  open("#editTaskBack");
}, true);

function renderAside() {
  const aside = $("#dynamicAside");
  aside.innerHTML = '<div class="panel"><div class="panelhead"><div><h2>Coming up</h2><small>Your next open tasks</small></div></div><div id="sideUpcoming" class="timeline"></div></div><div class="panel"><div class="panelhead"><div><h2>Your events</h2><small>Open a plan to continue</small></div><button class="textbtn" data-view-all-events>All events</button></div><div id="sideEvents" class="vendors"></div></div>';
  const pending = db.events.flatMap((event) => (event.tasks || []).filter((task) => !task.done).map((task) => ({ task, event })))
    .sort((a, b) => (a.task.due || "9999").localeCompare(b.task.due || "9999")).slice(0, 4);
  const events = db.events.slice(0, 4);
  $("#sideUpcoming").innerHTML = pending.length ? pending.map(({ task, event }) => `<div class="timelineitem"><div class="timeicon">◷</div><div><b>${esc(task.name)}</b><p>${esc(event.name)}</p><time>${esc(fullDateLabel(task.due))}</time></div></div>`).join("") : '<div class="empty compact">No upcoming tasks. Add one when you are ready.</div>';
  $("#sideEvents").innerHTML = events.length ? events.map((event) => `<button class="event-mini" data-open-event="${esc(event.id)}"><span class="event-mini-mark">${esc(event.name.slice(0, 1).toUpperCase())}</span><span><b>${esc(event.name)}</b><small>${esc(dateLabel(event.date))} · ${event.tasks?.length || 0} tasks</small></span><span aria-hidden="true">›</span></button>`).join("") : '<div class="empty compact">Your events will appear here.</div>';
  $("#sideEvents").querySelectorAll("[data-open-event]").forEach((button) => { button.onclick = () => setView("overview", button.dataset.openEvent); });
  aside.querySelector("[data-view-all-events]").onclick = () => setView("all-events");
}

function renderOverview() {
  const hasEvents = db.events.length > 0;
  const showDashboard = currentView === "overview" && hasEvents;
  $("#dashboardContent").hidden = !showDashboard;
  $("#emptyState").hidden = currentView !== "overview" || hasEvents;
  $("#contentView").hidden = currentView === "overview";
  if (currentView !== "overview") return;
  active = db.events.find((event) => event.id === active?.id) || db.events[0] || null;
  if (!hasEvents) { updateStats(); return; }

  const eventsHost = $("#dashboardEvents");
  eventsHost.innerHTML = db.events.map((event) => {
    const tasks = event.tasks || [];
    const completed = tasks.filter((task) => task.done).length;
    const progress = tasks.length ? Math.round(completed / tasks.length * 100) : 0;
    const state = tasks.length && completed === tasks.length ? "On track" : tasks.length ? "In progress" : "Getting started";
    return '<button type="button" class="dashboard-event ' + (event.id === active.id ? "selected" : "") + '" data-select-event="' + esc(event.id) + '" data-event-card="' + esc(event.id) + '" aria-pressed="' + (event.id === active.id) + '">' +
      '<div class="event-topline"><span class="event-symbol">' + esc(event.name.slice(0, 1).toUpperCase()) + '</span><span class="event-status">' + state + '</span></div>' +
      '<h3>' + esc(event.name) + '</h3><div class="event-meta"><span>▦ ' + esc(fullDateLabel(event.date)) + '</span><span>⌖ ' + esc(event.venue || "Venue to be confirmed") + '</span></div>' +
      '<div class="event-progress-row"><span>' + completed + ' of ' + tasks.length + ' tasks complete</span><span>' + progress + '%</span></div><div class="event-progress"><i style="width:' + progress + '%"></i></div>' +
      '<span class="event-select-hint">' + (event.id === active.id ? "Selected for quick task entry" : "Select to add a task") + '</span></button>';
  }).join("");

  const allTasks = db.events.flatMap((event) => (event.tasks || []).map((task) => ({ task, event })));
  const visibleTasks = allTasks.filter(({ task }) => filter === "all" || (filter === "done" ? task.done : !task.done));
  $("#tasks").innerHTML = renderTaskRows(visibleTasks, true);
  $("#taskCount").textContent = allTasks.length + " tasks · " + active.name;
  $("#taskContext").textContent = "New task goes to " + active.name;
  document.querySelectorAll(".filter[data-filter]").forEach((button) => button.classList.toggle("on", button.dataset.filter === filter));
  eventsHost.querySelectorAll("[data-select-event]").forEach((button) => button.addEventListener("click", () => {
    active = db.events.find((event) => event.id === button.dataset.selectEvent) || active;
    renderOverview();
  }));
  updateStats();
  renderAside();
}
function renderCollectionView() {
  const container = $("#contentView");
  if (currentView === "all-events") {
    container.innerHTML = `<div class="view-heading"><div><div class="eyebrow">YOUR WORKSPACE</div><h1>All events</h1><p>Every event you’re planning, in one place.</p></div><button class="primary" id="viewNewEvent">＋ New event</button></div>
      ${db.events.length ? `<div class="event-grid">${db.events.map((event) => { const tasks = event.tasks || []; const done = tasks.filter((task) => task.done).length; return `<article class="event-card"><div class="event-card-top"><span class="event-mini-mark">${esc(event.name.slice(0, 1).toUpperCase())}</span><span class="event-date">${esc(fullDateLabel(event.date))}</span></div><h2>${esc(event.name)}</h2><p>${esc(event.venue || "Venue to be confirmed")} · ${Number(event.guests) || 0} guests</p><div class="event-card-progress"><span>${done} of ${tasks.length} tasks complete</span><span>${tasks.length} tasks</span></div><button class="textbtn" data-open-event="${esc(event.id)}">Open event →</button></article>`; }).join("")}</div>` : '<div class="empty-panel"><h2>Your first event starts here</h2><p>Create an event yourself or ask Claude to create one through MCP.</p><button class="primary" id="viewNewEventEmpty">Create your first event</button></div>'}`;
    $("#viewNewEvent")?.addEventListener("click", () => open("#eventBack"));
    $("#viewNewEventEmpty")?.addEventListener("click", () => open("#eventBack"));
    container.querySelectorAll("[data-open-event]").forEach((button) => { button.onclick = () => setView("overview", button.dataset.openEvent); });
  } else if (currentView === "my-tasks") {
    const tasks = db.events.flatMap((event) => (event.tasks || []).map((task) => ({ task, event })))
      .filter(({ task }) => filter === "all" || (filter === "done" ? task.done : !task.done));
    container.innerHTML = `<div class="view-heading"><div><div class="eyebrow">YOUR WORKSPACE</div><h1>My tasks</h1><p>See your next actions across every event.</p></div><div class="filters"><button class="filter ${filter === "all" ? "on" : ""}" data-task-filter="all">All</button><button class="filter ${filter === "open" ? "on" : ""}" data-task-filter="open">To do</button><button class="filter ${filter === "done" ? "on" : ""}" data-task-filter="done">Done</button></div></div><div class="panel task-panel">${renderTaskRows(tasks, true)}</div>`;
    container.querySelectorAll("[data-task-filter]").forEach((button) => { button.onclick = () => { filter = button.dataset.taskFilter; render(); }; });
  } else if (currentView === "vendors") {
    container.innerHTML = `<div class="view-heading"><div><div class="eyebrow">YOUR WORKSPACE</div><h1>Vendors</h1><p>Keep vendor follow-ups attached to the event they belong to.</p></div></div><div class="empty-panel"><div class="empty-icon">♧</div><h2>Vendor records are not set up yet</h2><p>EventOps currently tracks event plans and tasks. Add vendor follow-ups as tasks, such as “Confirm catering menu” or “Check AV setup.”</p><button class="primary" id="vendorAddTask" ${active ? "" : "disabled"}>＋ Add a task to ${active ? esc(active.name) : "an event"}</button></div>`;
    $("#vendorAddTask")?.addEventListener("click", () => active ? open("#taskBack") : setView("all-events"));
  } else if (currentView === "settings") {
    container.innerHTML = `<div class="view-heading"><div><div class="eyebrow">YOUR WORKSPACE</div><h1>Settings</h1><p>Manage your EventOps account and Claude connection.</p></div></div><div class="settings-card"><div><span class="settings-label">ACCOUNT</span><h2>${esc(signedInUser?.name || "Your account")}</h2><p>${esc(signedInUser?.email || "")}</p></div><div class="settings-actions"><button class="secondary" id="settingsMcp">Claude MCP access</button><button class="secondary" id="settingsSignOut">Sign out</button></div></div>`;
    $("#settingsMcp")?.addEventListener("click", () => mcpButton.click());
    $("#settingsSignOut")?.addEventListener("click", () => $("#signOut").click());
  } else {
    container.innerHTML = `<div class="view-heading"><div><div class="eyebrow">EVENTOPS GUIDE</div><h1>Help center</h1><p>Get started with your event workspace.</p></div><button class="secondary" id="helpTour">Take the product tour</button></div><div class="help-grid"><article><span>01</span><h2>Ask Claude to plan</h2><p>Connect Claude to EventOps through MCP, then ask it to create an event and planning tasks.</p></article><article><span>02</span><h2>Review your event</h2><p>Your saved event and task list appear in EventOps, where you can track progress.</p></article><article><span>03</span><h2>Keep the plan current</h2><p>Complete tasks, edit task details, or add new steps as plans change.</p></article></div>`;
    $("#helpTour")?.addEventListener("click", startTour);
  }
}

function render() {
  updateStats();
  if (currentView === "overview") renderOverview();
  else renderCollectionView();
  document.querySelectorAll(".navitem[data-view]").forEach((button) => {
    const selected = button.dataset.view === currentView;
    button.classList.toggle("on", selected);
    button.setAttribute("aria-current", selected ? "page" : "false");
  });
  $("#viewTitle").textContent = currentView === "all-events" ? "All events" : currentView === "my-tasks" ? "My tasks" : currentView === "vendors" ? "Vendors" : currentView === "settings" ? "Settings" : currentView === "help" ? "Help center" : "Overview";
}

async function refresh(selectId) {
  const state = await api("/api/state");
  db = state && Array.isArray(state.events) ? state : { events: [] };
  active = db.events.find((event) => event.id === selectId) || db.events[0] || null;
  render();
}

function setView(view, eventId) {
  currentView = view;
  if (eventId) active = db.events.find((event) => event.id === eventId) || active;
  if (view === "overview") filter = "all";
  render();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

document.querySelectorAll(".navitem[data-view]").forEach((button) => button.addEventListener("click", () => setView(button.dataset.view)));
document.querySelectorAll(".filter[data-filter]").forEach((button) => button.addEventListener("click", () => {
  filter = button.dataset.filter;
  document.querySelectorAll(".filter[data-filter]").forEach((filterButton) => filterButton.classList.toggle("on", filterButton.dataset.filter === filter));
  renderOverview();
}));

$("#newEvent").onclick = $("#sideNew").onclick = $("#emptyCreateEvent").onclick = () => open("#eventBack");
$("#emptyConnectClaude").onclick = () => { mcpButton.click(); };
$("#viewAllEventsDash").onclick = () => setView("all-events");
$("#notifications").onclick = () => {
  const openCount = db.events.flatMap((event) => event.tasks || []).filter((task) => !task.done).length;
  if (!openCount) return toast("You’re all caught up. No open tasks.");
  filter = "open";
  setView("my-tasks");
  toast(`${openCount} open task${openCount === 1 ? "" : "s"} in your workspace`);
};
const workspacePicker = $("#workspacePicker");
workspacePicker.addEventListener("click", () => setView("settings"));
workspacePicker.addEventListener("keydown", (event) => {
  if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setView("settings"); }
});
$("#cancelEvent").onclick = () => close("#eventBack");
$("#eventBack").onclick = (event) => { if (event.target.id === "eventBack") close("#eventBack"); };
$("#eventForm").onsubmit = async (event) => {
  event.preventDefault();
  try {
    const created = await api("/api/events", "POST", { name: $("#eventName").value.trim(), date: $("#eventDate").value, venue: $("#venue").value.trim(), guests: Number($("#guests").value) || 0 });
    await refresh(created.id);
    setView("overview", created.id);
    close("#eventBack");
    event.target.reset();
    toast("Your event is ready to plan");
  } catch (error) { toast(error.message); }
};

$("#addTask").onclick = () => open("#taskBack");
$("#cancelTask").onclick = () => close("#taskBack");
$("#taskBack").onclick = (event) => { if (event.target.id === "taskBack") close("#taskBack"); };
$("#taskForm").onsubmit = async (event) => {
  event.preventDefault();
  if (!active) return toast("Create an event before adding tasks");
  try {
    await api("/api/tasks", "POST", { event_id: active.id, name: $("#taskName").value.trim(), due: $("#taskDate").value, priority: $("#priority").value });
    await refresh(active.id);
    event.target.reset(); close("#taskBack"); toast("Task added to your plan");
  } catch (error) { toast(error.message); }
};

$("#editTaskCancel").onclick = () => close("#editTaskBack");
$("#editTaskBack").onclick = (event) => { if (event.target.id === "editTaskBack") close("#editTaskBack"); };
$("#editTaskForm").onsubmit = async (event) => {
  event.preventDefault();
  const id = $("#editTaskId").value;
  try {
    await api(`/api/tasks/${encodeURIComponent(id)}`, "PATCH", { title: $("#editTaskName").value.trim(), due_date: $("#editTaskDate").value, priority: $("#editTaskPriority").value });
    await refresh(active?.id); close("#editTaskBack"); toast("Task updated");
  } catch (error) { toast(error.message); }
};

$("#search").onclick = () => {
  const query = window.prompt("Search event and task names");
  if (!query) return;
  const foundTask = db.events.flatMap((event) => event.tasks || []).find((task) => task.name.toLowerCase().includes(query.toLowerCase()));
  const foundEvent = db.events.find((event) => event.name.toLowerCase().includes(query.toLowerCase()));
  if (foundTask) {
    const taskEvent = db.events.find((event) => (event.tasks || []).some((task) => task.id === foundTask.id));
    if (taskEvent) {
      setView("overview", taskEvent.id);
      requestAnimationFrame(() => document.querySelector(`[data-task="${CSS.escape(foundTask.id)}"]`)?.scrollIntoView({ behavior: "smooth", block: "center" }));
    }
    toast(`Opened task: ${foundTask.name}`);
  }
  else if (foundEvent) { setView("overview", foundEvent.id); toast(`Opened event: ${foundEvent.name}`); }
  else toast("No matching event or task");
};

let authMode = "signin";
async function authRequest(path, data) {
  const response = await fetch(`/api/auth/${path}`, { method: data ? "POST" : "GET", headers: data ? { "content-type": "application/json" } : {}, body: data ? JSON.stringify(data) : undefined, credentials: "same-origin" });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.message || body.error || "Sign-in failed");
  return body;
}

function setAuthMode(mode) {
  authMode = mode;
  const signup = mode === "signup";
  $("#authTitle").textContent = signup ? "Create your workspace" : "Welcome back";
  $("#authIntro").textContent = signup ? "Set up a private place for your event plans." : "Sign in to open your private event workspace.";
  $("#nameField").hidden = !signup;
  $("#authName").required = signup;
  $("#authPassword").autocomplete = signup ? "new-password" : "current-password";
  $("#authPassword").minLength = signup ? 12 : 1;
  $("#authSubmit").textContent = signup ? "Create account" : "Sign in";
  $("#authSwitchText").textContent = signup ? "Already have an account?" : "New to EventOps?";
  $("#authSwitch").textContent = signup ? "Sign in" : "Create an account";
  $("#authError").textContent = "";
}

async function showWorkspace(user) {
  signedInUser = user;
  $("#authGate").hidden = true;
  $("#appShell").hidden = false;
  const label = user.name || user.email || "Your workspace";
  $("#userName").textContent = label;
  $("#userEmail").textContent = user.email || "Private workspace";
  $("#avatar").textContent = label.split(/\s+/).map((part) => part[0]).join("").slice(0, 2).toUpperCase();
  $("#workspaceName").textContent = `${label.split(/\s+/)[0]}’s workspace`;
  $("#workspaceInitial").textContent = label.slice(0, 1).toUpperCase();
  updateGreeting();
  currentView = "overview";
  await refresh().catch((error) => toast(`Could not load EventOps: ${error.message}`));
  if (!localStorage.getItem("eventops-tour-seen")) setTimeout(startTour, 500);
}

$("#authSwitch").onclick = () => setAuthMode(authMode === "signup" ? "signin" : "signup");
$("#authForm").onsubmit = async (event) => {
  event.preventDefault();
  $("#authError").textContent = "";
  $("#authSubmit").disabled = true;
  try {
    const email = $("#authEmail").value.trim().toLowerCase();
    const password = $("#authPassword").value;
    const result = await authRequest(authMode === "signup" ? "sign-up/email" : "sign-in/email", authMode === "signup" ? { name: $("#authName").value.trim(), email, password } : { email, password });
    await showWorkspace(result.user);
  } catch (error) { $("#authError").textContent = error.message; }
  finally { $("#authSubmit").disabled = false; }
};
$("#signOut").onclick = async () => {
  try {
    await authRequest("sign-out", {});
    signedInUser = null;
    $("#appShell").hidden = true;
    $("#authGate").hidden = false;
    setAuthMode("signin");
  } catch (error) { toast(error.message); }
};

const mcpButton = document.createElement("button");
mcpButton.className = "textbtn";
mcpButton.id = "mcpAccess";
mcpButton.textContent = "Claude MCP access";
mcpButton.style.marginRight = "8px";
$("#newEvent").before(mcpButton);
const tokenBack = document.createElement("div");
tokenBack.className = "back";
tokenBack.innerHTML = '<div class="modal"><h2>Claude MCP access</h2><p>Create a private token to connect Claude to this workspace.</p><div id="tokenContent" class="tokenbox"></div><div class="modalactions"><button type="button" class="cancel" id="tokenClose">Close</button><button type="button" class="submit" id="tokenCreate">Create token</button></div></div>';
document.body.append(tokenBack);
async function loadTokens() {
  const box = $("#tokenContent"); box.textContent = "Loading…";
  try {
    const data = await api("/api/mcp-tokens"); box.innerHTML = "";
    if (!data.tokens.length) { box.textContent = "No active Claude tokens."; return; }
    for (const token of data.tokens) {
      const row = document.createElement("div"); row.className = "tokenrow";
      const title = document.createElement("span"); title.textContent = `${token.label} · added ${new Date(token.created_at).toLocaleDateString()}`;
      const revoke = document.createElement("button"); revoke.className = "textbtn"; revoke.textContent = "Revoke";
      revoke.onclick = async () => { try { await fetch(`/api/mcp-tokens?id=${encodeURIComponent(token.id)}`, { method: "DELETE" }); await loadTokens(); toast("Token revoked"); } catch { toast("Could not revoke token"); } };
      row.append(title, revoke); box.append(row);
    }
  } catch (error) { box.textContent = error.message; }
}
mcpButton.onclick = () => { tokenBack.classList.add("open"); loadTokens(); };
$("#tokenClose").onclick = () => tokenBack.classList.remove("open");
tokenBack.onclick = (event) => { if (event.target === tokenBack) tokenBack.classList.remove("open"); };
$("#tokenCreate").onclick = async () => {
  try {
    const result = await api("/api/mcp-tokens", "POST", { label: "Claude" });
    const box = $("#tokenContent"); box.innerHTML = "";
    const note = document.createElement("p"); note.textContent = "Copy this token now. For safety, EventOps will not show it again.";
    const raw = document.createElement("code"); raw.className = "tokenraw"; raw.textContent = result.token;
    const url = document.createElement("code"); url.className = "tokenraw"; url.textContent = `${location.origin}/api/mcp`;
    box.append(note, raw, document.createTextNode("MCP URL"), url); toast("Claude token created");
  } catch (error) { toast(error.message); }
};

function startTour() {
  if ($("#appShell").hidden) return;
  tourSteps = [
    { target: "#navMenu", title: "Move around your workspace", text: "Open your events, see all your tasks, and find account settings from this menu." },
    { target: db.events.length ? "#heroPanel" : "#emptyState", title: db.events.length ? "All your events" : "Start with an event", text: db.events.length ? "Your event plans, dates, venues, and progress are shown together here. Select one to add a task." : "Create an event here, or ask Claude to make one after connecting MCP." },
    { target: db.events.length ? "#taskPanel" : "#emptySteps", title: "Keep the next steps clear", text: db.events.length ? "Filter tasks, complete them, or use the menu to edit a task’s name, due date, and priority." : "Claude-created tasks will show here after you create your first event." },
    { target: "#mcpAccess", title: "Connect Claude when you’re ready", text: "Create a private EventOps token here, add the MCP URL to Claude, then ask Claude to create an event." },
  ];
  tourStep = 0;
  $("#tourShade").hidden = false;
  $("#tourCard").hidden = false;
  drawTourStep();
}

function drawTourStep() {
  document.querySelectorAll(".tour-highlight").forEach((element) => element.classList.remove("tour-highlight"));
  const step = tourSteps[tourStep];
  const target = document.querySelector(step.target);
  if (target && !target.hidden) {
    target.classList.add("tour-highlight");
    target.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }
  $("#tourStepCount").textContent = `Step ${tourStep + 1} of ${tourSteps.length}`;
  $("#tourTitle").textContent = step.title;
  $("#tourText").textContent = step.text;
  $("#tourBack").disabled = tourStep === 0;
  $("#tourNext").textContent = tourStep === tourSteps.length - 1 ? "Finish tour" : "Next";
}

function finishTour() {
  document.querySelectorAll(".tour-highlight").forEach((element) => element.classList.remove("tour-highlight"));
  $("#tourShade").hidden = true;
  $("#tourCard").hidden = true;
  localStorage.setItem("eventops-tour-seen", "1");
}

$("#tourSkip").onclick = finishTour;
$("#tourClose").onclick = finishTour;
$("#tourBack").onclick = () => { if (tourStep > 0) { tourStep -= 1; drawTourStep(); } };
$("#tourNext").onclick = () => { if (tourStep < tourSteps.length - 1) { tourStep += 1; drawTourStep(); } else finishTour(); };
$("#startTour").onclick = startTour;
$("#tourShade").onclick = finishTour;

async function bootAuth() {
  try {
    const session = await authRequest("get-session");
    if (session?.user) await showWorkspace(session.user);
    else { $("#authGate").hidden = false; $("#appShell").hidden = true; }
  } catch (error) { $("#authGate").hidden = false; $("#appShell").hidden = true; $("#authError").textContent = error.message; }
}

bootAuth();
