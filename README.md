# EventOps

EventOps is a small event-planning workspace designed for the Volopay Product & Tech assignment. Claude creates event plans and tasks through MCP; EventOps stores them, lets a person review and edit task status, and keeps them available online. The app contains no AI model calls or AI API keys.

## Deploy with GitHub and Vercel

1. Create a GitHub repository and push the contents of this folder to its root.
2. In Vercel, import that GitHub repository.
3. In the Vercel project's Storage/Marketplace area, install and connect a Neon Postgres database. Vercel should add `DATABASE_URL` to the project environment. If it does not, add the pooled Neon connection string as `DATABASE_URL` in Project Settings → Environment Variables, for Preview and Production.
4. Deploy. The first API request creates the `events` and `tasks` tables and seeds one clearly fictional Northstar demo event. `schema.sql` documents the schema.
5. Open the deployment URL. The app calls Vercel Functions under `/api/` and reads/writes the connected Postgres database.

No build command or framework preset is required. Vercel serves `index.html` and `app.js` as static assets and deploys the `api/` handlers as Node.js Functions. For local development, run `npm install`, then `npx vercel dev` from this folder after adding `DATABASE_URL` to `.env.local`.

## Connect Claude to MCP

After deployment, the Streamable HTTP MCP endpoint is:

```text
https://YOUR-VERCEL-DOMAIN/api/mcp
```

Add that URL as a remote MCP connector in Claude. It supports `initialize`, `tools/list`, and `tools/call` over HTTP POST. Available tools are:

- `list_events`
- `create_event`
- `list_tasks`
- `create_task`
- `update_task`

Example request to Claude: “Create a 100-person product launch at The Grand Hall on 2027-06-12. Add tasks for catering, sound, signage, and guest check-in with sensible deadlines.” Claude should call EventOps tools; the saved event and tasks then appear in the dashboard.

## Demo data and access

The dashboard and MCP endpoint are public after deployment. Anyone who can reach the endpoint can create events and update tasks, so use invented demo details only. Do not put real attendee, customer, payment, or confidential business information into this evaluation app.

## Files

- `index.html`, `app.js`: responsive dashboard and browser interactions.
- `api/`: Vercel API Functions for state, event/task writes, and MCP.
- `api/_lib/db.js`: Neon Postgres access, schema initialization, and demo seed.
- `schema.sql`: readable database schema.
- `.env.example`: placeholder environment variable name; never put a real database URL in GitHub.
