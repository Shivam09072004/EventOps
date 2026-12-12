# EventOps

EventOps is a browser-based event-planning workspace built for the Volopay Product & Tech assignment. A person manages events and tasks in the dashboard, while Claude can use the same workspace through the MCP endpoint. EventOps does not call an AI model or require AI API keys.

## Deploy with GitHub and Vercel

1. Push this repository to GitHub and import it into Vercel.
2. Connect a Neon Postgres database. Make sure Vercel has the pooled connection string as `DATABASE_URL`.
3. In Vercel → Project Settings → Environment Variables, set `BETTER_AUTH_SECRET` to a unique random secret of at least 32 characters and `BETTER_AUTH_URL` to the canonical deployment URL without a trailing slash. Add these to Production, and to Preview/Development if you use those environments. Never commit the real secret.
4. Deploy. The first authenticated API request creates the auth, event, task, and token tables. Each new account gets a private workspace with fictional starter data.
5. Open the Vercel URL from a desktop or laptop browser and create an account. The responsive dashboard is served as static files; its `/api/` routes run as Vercel Node.js Functions.

For local development, copy `.env.example` to `.env.local`, fill in a database URL, a separate random `BETTER_AUTH_SECRET`, and `BETTER_AUTH_URL=http://localhost:3000`. Then run `npm install` and `npx vercel dev`.

## Connect Claude to MCP

The endpoint is:

```text
https://YOUR-VERCEL-DOMAIN/api/mcp
```

Sign in to EventOps and choose **MCP access** to create a personal Claude token. Copy the token while it is shown; EventOps stores only its hash and cannot display it again. Configure Claude's remote MCP connector with the endpoint URL and the token as a Bearer token. You can revoke tokens from the same panel. MCP event and task tools act only within the token owner's workspace.

Available tools: `list_events`, `create_event`, `list_tasks`, `create_task`, and `update_task`.

## Accounts and data protection

Email/password sign-up and sign-in use Better Auth, 12-character minimum passwords, secure session cookies, and rate limits. Event and task API queries are scoped to the signed-in account. The MCP endpoint requires a personal Bearer token and uses the same account scope. Password reset and email verification are not configured because no email delivery provider is connected; add a transactional email provider before relying on account recovery or verified email ownership.

## Files

- `index.html`, `app.js`: responsive dashboard and browser interactions.
- `api/auth/`: sign-up, sign-in, session, and sign-out endpoints.
- `api/_lib/auth.js`: Better Auth sessions and user lookup.
- `api/_lib/db.js`: Neon access, account-scoped event/task queries, and starter data.
- `api/mcp-tokens.js`: personal MCP token creation and revocation.
- `api/`: Vercel Functions for application and MCP APIs.
- `schema.sql`: event/task schema reference.
- `.env.example`: environment variable template; do not put real secrets in GitHub.
