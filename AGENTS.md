# Agent instructions

## Frontend: build with UI SDK

All new frontend work (components, pages, interactions) follows UI SDK's agent workflow: https://ui-sdk.dev/docs/agents/build-with-an-agent. Read that page before starting frontend work.

- **Docs first.** UI SDK (`@ui-sdk/react` + `@ui-sdk/core`, React 19+) is a library of behaviors (popups, lists, grids, typeahead, ...) that you assemble into components. Read `node_modules/@ui-sdk/react/docs/llms.txt` to see what is available; for custom components read `docs/core.md` (behaviors) and `docs/rendering.md` (rendering primitives) in the same package. These docs match the installed version, so prefer them over memory. If the packages aren't installed yet, install both with `pnpm --filter @life-optimizer/web add`; if the install is blocked (for example by a release-age policy), stop and ask.
- **Skill.** If your agent supports skills, install it with `npx skills@latest add vercel-labs/ui --skill ui-sdk`. Otherwise read the copy in `node_modules/@ui-sdk/core/skills/`.
- **Describe the interaction before coding:** what opens, what owns the value (parent or component), keyboard behavior (arrows, Enter, Escape, focus moves) and what screen readers announce.
- **Start small:** build a minimal version with one example usage, reusing public UI SDK components and behaviors where they fit, then iterate in small, specific changes.
- **Style with the existing design system:** Tailwind v4 tokens in `apps/web/src/react-app/index.css` and the look of the shadcn/ui components in `apps/web/src/react-app/components/ui/`. Keep existing shadcn components; don't rewrite working UI just to switch libraries unless asked.
- **Test before calling it done:** check the interaction (focus, keyboard, empty states, announcements) with `@ui-sdk/core/testing` where it applies, run `pnpm typecheck`, `pnpm lint` and the relevant tests, and report anything you couldn't verify.

# Repository layout

A pnpm workspace (use `pnpm`, not npm):

- `apps/web`: the Cloudflare Worker (`src/worker`), the React web app (`src/react-app`), `wrangler.jsonc` and the D1 migrations. Run wrangler from here.
- `apps/mobile`: the Expo app (see its own AGENTS.md).
- `packages/shared` (`@life-optimizer/shared`): types, request schemas and categories used by the Worker, the web app and the mobile app. Import as `@life-optimizer/shared/<module>`.

# Cloudflare Workers

STOP. Your knowledge of Cloudflare Workers APIs and limits may be outdated. Always retrieve current documentation before any Workers, KV, R2, D1, Durable Objects, Queues, Vectorize, AI, or Agents SDK task.

## Docs

- https://developers.cloudflare.com/workers/
- MCP: `https://docs.mcp.cloudflare.com/mcp`

For all limits and quotas, retrieve from the product's `/platform/limits/` page. eg. `/workers/platform/limits`

## Commands

Run these in `apps/web`.

| Command | Purpose |
|---------|---------|
| `pnpm exec wrangler dev` | Local development |
| `pnpm exec wrangler deploy` | Deploy to Cloudflare |
| `pnpm exec wrangler types` | Generate TypeScript types |

Run `wrangler types` after changing bindings in wrangler.jsonc.

## Local Explorer (Debugging & Inspection)

When running `npx wrangler dev`, a Local Explorer API is available for inspecting and debugging local Workers, bindings, and storage state. The API base URL is printed in the terminal when the dev server starts.

Key endpoints (relative to the dev server URL):

| Endpoint | Description |
|----------|-------------|
| `GET /cdn-cgi/local/explorer/api/local/workers` | List local Workers and their bindings |
| `GET /cdn-cgi/local/explorer/api/storage/kv/namespaces` | List KV namespaces |
| `GET /cdn-cgi/local/explorer/api/d1/database` | List D1 databases |
| `GET /cdn-cgi/local/explorer/api/r2/buckets` | List R2 buckets |
| `GET /cdn-cgi/local/explorer/api/workers/durable_objects/namespaces` | List Durable Object namespaces |
| `GET /cdn-cgi/local/explorer/api/workflows` | List Workflows |
| `POST /cdn-cgi/local/explorer/api/local/observability/query` | Run a read-only SQL query (SELECT/WITH only) over captured request traces and console logs. Tables: `spans`, `logs` (read attributes via `json(attributes)`). Example: `curl -X POST <base>/cdn-cgi/local/explorer/api/local/observability/query -H 'Content-Type: application/json' -d '{"sql":"SELECT service, name, outcome, duration_ms FROM spans WHERE parent_id IS NULL LIMIT 20"}'` |
| `POST /cdn-cgi/local/explorer/api/local/observability/clear` | Clear all captured traces and logs |

If the routes above don't cover what you need, fetch the full OpenAPI schema (large - use only as a last resort): `GET /cdn-cgi/local/explorer/api`

Use the Local Explorer to debug issues by inspecting storage state (KV keys, D1 rows, R2 objects, DO storage), viewing Worker bindings, and querying request traces and logs captured during the dev session.

## Node.js Compatibility

https://developers.cloudflare.com/workers/runtime-apis/nodejs/

## Errors

- **Error 1102** (CPU/Memory exceeded): Retrieve limits from `/workers/platform/limits/`
- **All errors**: https://developers.cloudflare.com/workers/observability/errors/

## Product Docs

Retrieve API references and limits from:
`/kv/` · `/r2/` · `/d1/` · `/durable-objects/` · `/queues/` · `/vectorize/` · `/workers-ai/` · `/agents/`

## Best Practices (conditional)

If the application uses Durable Objects or Workflows, refer to the relevant best practices:

- Durable Objects: https://developers.cloudflare.com/durable-objects/best-practices/rules-of-durable-objects/
- Workflows: https://developers.cloudflare.com/workflows/build/rules-of-workflows/
