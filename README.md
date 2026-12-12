# EventOps local build

A small event operations dashboard with a local data store and MCP tools. The app does not call an AI model or require any AI API key.

## Run the app

Install Node.js 20 or newer, then in this folder run:

```powershell
node server.mjs
```

Open http://127.0.0.1:4173 in your browser. Event and task changes are stored in data.json in this folder.

## MCP endpoint

The server exposes a stateless MCP endpoint at:

```
http://127.0.0.1:4173/mcp
```

Available tools: list_events, create_event, list_tasks, create_task, and update_task. For a local MCP client that accepts remote HTTP servers, use this URL. A public deployment is required for Claude web and for reviewers to connect remotely.

## Assignment status

The dashboard and local MCP service are ready for local demonstration. The remaining deployment step needs the Site source repository host to be reachable from this environment. The Site is registered as a private project; it has not been published.
