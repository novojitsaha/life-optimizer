# Architecture

How Life Optimizer works under the hood. The [README](../README.md) is the short tour; this is the reference for contributors.

- [Stack and bindings](#stack-and-bindings)
- [How statement processing works](#how-statement-processing-works)
- [Insights](#insights)
- [Chat](#chat)
- [Calendar, habits and goals](#calendar-habits-and-goals)
- [Memory, monthly summaries and the cache](#memory-monthly-summaries-and-the-cache)
- [AI usage](#ai-usage)
- [MCP server](#mcp-server)
- [Mobile app](#mobile-app)
- [Test fixtures](#test-fixtures)
- [Deploy](#deploy)
- [Resource names](#resource-names)

## Stack and bindings

Everything runs in a single [Cloudflare Worker](https://developers.cloudflare.com/workers/), scaffolded from Cloudflare's [`vite-react-template`](https://github.com/cloudflare/templates/tree/main/vite-react-template):

- **API:** [Hono](https://hono.dev/) (`apps/web/src/worker/`)
- **Frontend:** React + Vite single-page app (`apps/web/src/react-app/`) built with [shadcn/ui](https://ui.shadcn.com/) (Tailwind CSS v4, Radix), [shadcn Charts](https://ui.shadcn.com/charts) (Recharts) and [TanStack Table](https://tanstack.com/table)
- **D1** (`DB`): SQL database for transactions and analysis results
- **R2** (`STATEMENTS`): storage for uploaded bank statements
- **Workers AI** (`AI`): one multimodal model, [`@cf/deepseek-ai/deepseek-v4.1-flash-1017`](https://developers.cloudflare.com/workers-ai/models/deepseek-v4.1-flash-1017/), reads scanned pages, extracts transactions and categorizes them. It requires the Workers Paid plan.

The deployed app is served only on a custom domain behind Cloudflare Access. `workers.dev` and preview URLs are turned off.

## How statement processing works

**bunq and Revolut statements are read without AI.** A deterministic parser in `apps/web/src/worker/parsers/` takes the PDF's positioned text (unpdf). It reads the columns in code and validates the result:
- the number of dated rows matches the number of parsed transactions;
- for bunq, money in and money out match the statement's own totals;
- for Revolut, every row's running balance follows from the one before;
- opening balance plus all transactions equals closing balance, to the cent.

If validation fails, or the bank isn't supported, the AI extraction below is used, and the statement records which path was taken (`extraction_method`). AI is then only used to categorize merchants it hasn't seen before. Merchants keep the category they already have. To add a bank, implement `BankParser` (`detect()` and `parse()`) and register it in `apps/web/src/worker/parsers/index.ts`.

The steps below are the AI path.

1. **Upload** (`POST /api/statements`, multipart): the browser checks the PDF with [pdf.js](https://mozilla.github.io/pdf.js/). If it has no text layer (a scan), the browser renders up to 10 pages to JPEG and sends them along. The PDF goes to R2 at `statements/{id}.pdf`, a row goes into D1, and a [Workflow](https://developers.cloudflare.com/workflows/) instance starts.
2. **Text**: [`env.AI.toMarkdown()`](https://developers.cloudflare.com/workers-ai/features/markdown-conversion/) extracts the PDF text. It isn't an AI model and is free for PDFs. For scans, the model transcribes each page image instead.
3. **Extraction**: the text is split into ~8k-character chunks that the model processes in parallel with a JSON schema (`response_format`). A separate call reads the header: bank, account, period and balances. Output is validated with zod. Signs are corrected from the running balance where the statement prints one. A chunk that returns fewer rows than the text clearly contains is retried with more reasoning effort.
4. **Categories**: each unique counterparty is categorized once, in a separate call, from a fixed list (see `packages/shared/src/categories.ts`).
5. **Checks and storage**: if the statement shows opening and closing balances, the transactions must add up; otherwise the statement gets a warning. Transactions are inserted with a `dedupe_hash` (account, date, amount, occurrence), so re-uploading overlapping statements doesn't double-count.
6. **Review**: the statement then waits with status "Needs review" (`statement_reviews` and `pending_transactions` hold the draft). The review page (`#/statements/review?id=…`) lists every transaction with its suggested category, which you can change (with an offer to apply the change to the merchant's other rows). Only **Confirm and save** (`POST /api/statements/:id/confirm`) inserts the transactions, dedupes them against stored ones and writes the monthly summaries. Transactions already saved from an overlapping statement are shown read-only with their stored category. **Discard statement** deletes it without saving anything.

Statements API: `GET /api/statements`, `GET /api/statements/:id` (with transactions), `DELETE /api/statements/:id`. Overlapping statements are fine. Each statement is linked to all of its transactions (`statement_transactions`). Deleting one only removes transactions that no other statement contains.

## Insights

- **Dashboard** (`GET /api/dashboard?period=YYYY-MM|all`):
  - Spent, income and net, compared with the previous month.
  - Spending by category, as a donut and a full list.
  - Change vs last month per category.
  - Monthly trend and income vs spending.
  - Top merchants and flagged charges.
  - Transfers (between own accounts, to and from friends) are never counted as spending or income.
- **Transactions** (`GET /api/transactions`):
  - Search, plus filters by month, category, merchant (multi-select), recurring and flagged. Filters are kept in the URL.
  - Changing a category applies to one transaction or to the whole merchant. A merchant-wide change is remembered for future uploads (`merchant_overrides`).
- **Merchants:** variants of a name are grouped under one merchant ("AH", "AH to go 5812" and "Albert Heijn" all become Albert Heijn). Merchants can be renamed or merged, and a name variant can be split off again. These choices are stored in `merchant_aliases` and `merchant_variant_rules` and applied when data is read, so future uploads follow them. Each merchant page shows its totals, spending per month, name variants and transactions.
- **Subscriptions:**
  - **Marking:** you mark a payment as monthly recurring. Future charges from the same merchant within 10% of the previous charge match automatically.
  - **Warnings:** the page warns when the price goes up or a charge is overdue.
  - **Suggestions:** merchants charged a similar amount in 3+ months are suggested, and only marked once you confirm.
- **Budgets:** a monthly budget per category, plus an overall one, compared with each completed month.
- **Unusual charges** (`apps/web/src/worker/lib/analytics.ts`, `FLAG_RULES`). A flag can be dismissed.
  - More than 2.5× the merchant's median earlier charge, with at least 3 earlier charges and at least €20.
  - A first payment to a merchant of €250 or more, once there is 30 days of history.
  - The same merchant and amount within 2 days, for amounts of €10 or more.
  - A recurring charge that went up.
  - Bank fees.

## Chat

The **Chat** page answers questions about your money ("How much did I spend at Albert Heijn in October?", "Which subscriptions went up?"). It uses Cloudflare's Agents SDK:

- **One `ChatAgent` Durable Object per conversation** (`apps/web/src/worker/chat/agent.ts`, an `AIChatAgent`). Messages are stored in its SQLite and stream to the browser over a WebSocket at `/agents/chat-agent/<conversation id>` (behind Access like the rest of the app). The `conversations` table in D1 lists them; chats can be renamed and deleted.
- **HTTP fallback.** Some networks (corporate web filters such as Zscaler) block WebSockets: the socket never connects or is cut, and the question never reaches the Worker. If the socket doesn't open within 5 seconds or drops before an answer arrives, the page switches to `POST /agents/chat-agent/<id>/http-chat`, answered as a server-sent event stream (AI SDK `DefaultChatTransport`), resends the unsent question, and uses HTTP straight away for the next 24 hours. Both paths read and write the same saved conversation (`apps/web/src/react-app/lib/chat-connection.tsx`, `ChatAgent.onRequest`). Errors are shown with a Retry button.
- **The model answers by calling the read-only finance tools** listed under "MCP server" below. Under each answer, "Used …" expands to show the tool calls and their results. The model can't change data.
- **Model:** DeepSeek V4.1 Flash with low reasoning (`CHAT_MODEL` in `apps/web/src/worker/chat/core.ts`). `pnpm --filter @life-optimizer/web eval:chat` checks tool calling on 22 questions (16 finance, 6 calendar, habit and goal) against the synthetic data (real Workers AI, about $0.01 per run); pass `EVAL_MODELS="@cf/a,@cf/b"` to compare models.

## Calendar, habits and goals

Stored in the same D1 database (`apps/web/migrations/0006_life_calendar_habits_goals.sql`); the rules are pure functions in `apps/web/src/worker/lib/life/` with unit tests. Local dates use the time zone in `settings` (default `Europe/Amsterdam`).

- **Habits.** A habit is *build* (do it: gym, read) or *avoid* (stay away from a vice: no sugar). Each is due daily, on chosen weekdays, or N times a week, optionally with a daily count (8 glasses). You tick each day: done (avoid: stayed clean), missed (avoid: slipped) or skipped (excused). Streaks count due days in a row (weeks for N-times-a-week habits); today not ticked yet doesn't break a streak, a missed or unticked past day does, and skipped days are passed over. Streaks and rates are computed when read, never stored.
- **Goals** have a target and an optional deadline. Progress comes from manual check-ins (latest value, like weight, or the sum, like km run), from linked habits (completion rate), or from the transactions (for example "Restaurants under €150 a month", computed with the dashboard's own functions). Pace compares progress with a straight line from start to deadline: within 10% is on track.
- **Calendar.** Own events, one-off or repeating (RRULE, computed with [`rrule`](https://github.com/jkbrzt/rrule) in the event's wall-clock time, so 09:00 stays 09:00 across daylight saving). One occurrence can be moved or cancelled; "this and following" splits the series.
- **Google Calendar import.** Add the calendar's "Secret address in iCal format" (Google Calendar → Settings → your calendar → Integrate calendar). It's fetched when added, every 30 minutes by a Cron Trigger, and on "Sync now". Each sync replaces that calendar's events (ids come from the iCal UID, so they stay stable); repeats, EXDATE and moved occurrences are kept. Imported events are read-only here. The secret address is stored in D1 and never sent back to the browser.
- **Chat.** Every question starts with today's date, the active goals, today's habits and today's events. The chat can also **change things**: `create_event`, `update_event` and `delete_event` (own events only) and `log_habit`. Each change is stored in `ai_actions` with what was there before and shows in the chat as a card with an **Undo** button (`POST /api/ai-actions/:id/undo`). These write tools are chat-only; `/mcp` stays read-only.
- **Pages.** *Today* (tick the day's habits, the day's plan, goals behind pace), *Calendar* (month, week and day views; a ring on each day shows the habits done; add, move or delete events, and for a repeating event choose this one, this and following, or all; the calendar button manages imported Google calendars), *Habits* (streaks, a 7-day strip, add/edit, a history calendar to tick past days, archive) and *Goals* (progress and pace, a chart of check-ins or months, check in). The interface is built with [UI SDK](https://ui-sdk.dev) behavior components styled with Tailwind; see `AGENTS.md`.
- **Supermarket products (meals).** Grocery list lines get a product, pack count, estimated price, bonus offer and aisle from your grocery store: Albert Heijn by default, or Jumbo, Lidl, Aldi, Plus, Dirk, Vomar, Hoogvliet, SPAR, Poiesz or DekaMarkt. Pick it with the "Grocery store" menu on the Meals page (Plan and Groceries tabs) or tell the assistant while planning; it is the `grocery_store` planning rule. Only the ingredients the meal plans need are looked up, through [Apify](https://apify.com)'s `harvestedge/dutch-supermarkets-all-11` actor, asked for that store only: when a grocery list is built (ingredients without a product there seen in the last 6 days) and on Saturdays by the cron for the planned meals, so bonus offers are current for Sunday. That actor returns no barcodes, so ingredient macros come from NEVO; `APIFY_AH_ACTOR=studio-amba/albert-heijn-scraper` switches to an AH-only actor that does (packaged products then get Open Food Facts macros). Set it up with `wrangler secret put APIFY_TOKEN`; `POST /api/products/refresh` runs the lookup now. Without the token, lists stay generic. In chat: `search_products`, `find_store_products`, and `link_product` to pin a product to an ingredient. Receipts are still read as Albert Heijn receipts.
- **Cooking and the meal log (meals).** `schedule_cook_sessions` (or *Schedule* on the Plan tab) puts batch-cooking blocks in the calendar: by default `cook_sessions_per_week` sessions, each the day before its part of the week, moved off days away and past busy times, with a timeline and what to freeze. Meals past the fridge limit are cooked in a later session when there is one, else frozen. *Cooking mode* (`#/meals/cook?session=` or `?recipe=`) shows the timeline, scaled ingredients, steps with timers, and records the batch (portions, boxes to freeze, grams per box from the cooked weight). Planned meals then eat from those boxes. *Today* logs planned meals with one tap (eaten or skipped, with Undo); off-plan meals are logged in the chat (`log_meal`, estimated macros marked as estimates). `meal_day` gives the chat the day's eaten vs target and the boxes in stock; `create_nutrition_goal` adds goals measured from the log. API: `GET /api/meals/day`, `POST`/`DELETE /api/meal-logs`, `GET`/`POST /api/cook-sessions`, `GET /api/cook-sessions/:id`, `GET`/`POST /api/batches`.
- **Pantry and receipts (meals).** The *Pantry* tab shows what's at home (fridge, freezer, cupboard) with use-by dates, what runs out before this week's planned meals, and the freezer buffer (cooked portions vs `freezer_buffer_portions`). Cooking a batch and eating a planned fresh meal take the recipe's ingredients out (removing the log puts them back); `update_pantry` in chat handles the rest. *Scan a receipt* reads a photo or the AH app's PDF with the Workers AI model, matches lines to products and ingredients, adds them to the pantry with a use-by estimate, ticks the week's grocery list, and links the receipt to its Albert Heijn bank payment (same amount, up to 4 days later; retried when statements arrive). Receipt files go to R2 under `receipts/`. API: `GET`/`POST /api/pantry`, `PATCH`/`DELETE /api/pantry/:id`, `GET`/`POST /api/receipts`, `GET`/`DELETE /api/receipts/:id`.
- **Brief, grocery run and weekly review (meals).** The chat's daily context and the Today meals card carry the day's reminders: the cook session, boxes to move from the freezer to the fridge tonight for tomorrow, and food to use up. Confirming a plan puts the grocery run in the calendar (rules `grocery_day`, `grocery_time`, `grocery_minutes`; default Sunday 11:00 before the week). `weekly_review` (and *Week in review* on the Plan tab) covers days on target, average kcal and protein, meals as planned, skipped and off-plan, restaurant and delivery spend from the bank transactions, groceries vs the budget, wasted boxes, recipes to rate, weight change and nutrition goals; on the weekend the chat offers it before planning. API: `GET /api/meals/review?week=`.
- **API:** `GET /api/today?date=`, `/api/events` (`GET ?from=&to=&q=`, `POST`, `PATCH`/`DELETE /:id?scope=this|following|all&occurrence=`), `/api/habits` (+ `GET /days?from=&to=` per-day due/done counts, `PUT`/`DELETE /:id/logs/:date`), `/api/goals` (+ `/:id/checkins`), `/api/calendars` (+ `/:id/sync`), `/api/settings`.

## Memory, monthly summaries and the cache

- **Highlights (Memory page).** Five minutes after a conversation goes quiet, the chat agent sends the new messages and the existing notes to the AI, which returns at most a few short notes: goals ("keep eating out under €150 a month"), facts the statements can't show ("the De Key payment on the 1st is rent"), answer preferences, and conclusions worth recalling. Notes that repeat an existing one are skipped or update it. They are stored in the `memories` table, and every new question starts with all goals and preferences plus the latest notes (30 at most). The Memory page lists them by kind; you can add, edit and delete notes. Vectorize isn't used: at this size all notes fit in the prompt. If notes grow into the hundreds, semantic lookup with Vectorize would be the next step.
- **Monthly summaries.** After a statement is processed, the Workflow computes facts for each month it covers (totals, change vs the previous month, biggest category changes, new merchants, subscription warnings, unusual charges) and the AI writes 3–5 bullets from them (`digests` table). The dashboard shows them as the "AI summary" card. A summary is only rewritten when its month's facts change (for example after a category change), and then in the background when the dashboard asks for it. The chat starts with the latest month's summary and can read others with the `get_digest` tool (also on MCP).
- **Tool cache.** Tool results are cached by tool and arguments in `tool_cache`, valid for the current `data_version`. Any change to the data (an upload, a delete, a category, merchant, recurring, budget or flag change) bumps `data_version` and clears the cache, so answers never use old numbers. Every tool call is logged in `tool_calls`; the AI usage page shows the hit rate for the chat and the MCP server.

## AI usage

Every Workers AI call (statement reading, categorization, chat, highlights, monthly summaries) is stored in the `ai_usage` table with its tokens and cost. The **AI usage** page (`GET /api/usage`) shows this month's and all-time cost, cost per day or month by feature, chat conversations and questions, and averages per conversation and per statement. There is no spending cap. Prices per model live in `PRICING` in `apps/web/src/worker/lib/usage.ts`.

## MCP server

`/mcp` is a stateless [MCP](https://modelcontextprotocol.io) server (Streamable HTTP, built with Cloudflare's Agents SDK `createMcpHandler`). It exposes the same read-only tools the in-app chat uses (`apps/web/src/worker/lib/tools.ts` and `apps/web/src/worker/lib/life/tools.ts`):

| Tool | What it returns |
|---|---|
| `get_overview` | Totals for a month or period, change vs the previous month, top categories and merchants, months with data |
| `search_transactions` | Matching transactions by merchant, category, period, amount or text, with totals |
| `spending_by_category` | Spending per category with shares |
| `compare_periods` | Two months compared per category or merchant |
| `merchant_detail` | One merchant's totals, monthly spending, recurring status and latest transactions |
| `subscriptions` | Recurring payments, monthly and yearly totals, price-increase and missed-charge warnings |
| `budget_status` | Budgets vs spending for a month |
| `unusual_charges` | Flagged charges and why |
| `get_digest` | A month's AI summary and the facts it was written from |
| `day_overview` | One day: events, every habit's state and streak, goals behind pace or due within 14 days |
| `get_agenda` | Events between two dates (repeats expanded), grouped by day, with ids for changes |
| `habit_status` | Habits with schedule, today's state, current and best streak, 7/30-day rates, days since the last slip |
| `habit_history` | One habit day by day |
| `goal_status` | Goals with current value, pace, deadline, linked habits and last check-in |

The tools run fixed queries; the model never writes SQL. Check them locally with `node apps/web/scripts/mcp-check.mjs` while `pnpm dev` runs.

**Access.** `/mcp` is on life.novojitsaha.com, so the Cloudflare Access application protects it like the rest of the app: a browser session works, an AI client without one gets the Access login page. To connect an external client (Claude, ChatGPT, an IDE) later, choose one of:

- **Cloudflare Access as the OAuth server (recommended):** Cloudflare Access can secure MCP servers for remote clients, so the client signs in with your identity provider through Access. Check the current Zero Trust docs for MCP server applications when setting this up; it should need no code change.
- **Service token:** for a client that can send custom headers, create an Access service token and add a Service Auth policy; the client sends `CF-Access-Client-Id` and `CF-Access-Client-Secret`.
- **OAuth in the Worker:** wrap the handler with `@cloudflare/workers-oauth-provider` and pass the user via `authContext` (see Cloudflare's "Build a remote MCP server" guide).

Remember that a connected AI provider receives the data its tool calls return.

## Mobile app

The Expo app in [`apps/mobile`](../apps/mobile) is a native client for the same Worker API. It is a separate package in the pnpm workspace and is not part of the Worker build (the Worker and web app live in `apps/web`).

- **Shared types.** Screens import response types from the workspace package `@life-optimizer/shared` (`packages/shared`), the same module the Worker and web app use.
- **Auth.** There is no Access cookie in a native app, so every request carries an Access service token (`CF-Access-Client-Id`, `CF-Access-Client-Secret`) stored with `expo-secure-store`. A Service Auth policy on the Access application lets it through.
- **Chat.** Uses the agent's HTTP endpoint (`POST /agents/chat-agent/<id>/http-chat`, server-sent events) through the AI SDK's `DefaultChatTransport` with `expo/fetch`; history comes from `GET /agents/chat-agent/<id>/get-messages`.
- **Uploads.** Statements and receipts are sent as multipart `FormData` with the file's URI. Scanned statements need page images that the web renders with pdf.js, so OCR of scans is web-only for now.

Feature coverage is tracked in [mobile-parity.md](mobile-parity.md); setup is in [apps/mobile/README.md](../apps/mobile/README.md).

## Test fixtures

In `apps/web`:

```bash
pnpm fixtures      # regenerate the synthetic statements in test-fixtures/
pnpm test:e2e      # with `pnpm dev` running: upload the fixtures and score extraction
pnpm test:overlap  # with `pnpm dev` running: overlapping statements, both upload orders, deletes
```

Local D1, R2 and Workflow state is kept in `apps/web/.wrangler/`. After changing `wrangler.jsonc`, regenerate binding types with `pnpm --filter @life-optimizer/web cf-typegen`.

`test-fixtures/` contains made-up statements in different layouts (ING-, Revolut- and Bunq-like, plus an image-only "scanned" one) with their ground truth in `test-fixtures/expected/`. Never commit real bank statements; `.gitignore` blocks PDFs outside `test-fixtures/`.

## Deploy

Every merge to `main` deploys automatically (`.github/workflows/deploy.yml`), in this order, each step only if the previous one passed:

1. **Checks:** typecheck, lint, tests, build.
2. **Database:** if migrations are pending, record a D1 Time Travel bookmark (shown in the run summary, for `wrangler d1 time-travel restore`), apply them, then confirm none are left. A failed migration is rolled back by D1 and stops the run, so new code never goes live on an old schema.
3. **Deploy:** `pnpm run deploy`.

Pull requests get the same checks (`.github/workflows/ci.yml`) plus a migration guardrail (`apps/web/scripts/check-migrations.mjs`). It fails a PR that edits, renames or deletes an existing migration, adds one with a duplicate or out-of-order number, or drops/renames/deletes data. Because production migrates *before* the new code is live, the old code briefly runs on the new schema. Keep migrations additive. For a deliberate destructive change (a table rebuild, or removing something the live code no longer uses), add the `destructive-migration` label to the PR. CI also applies every migration to a fresh local D1 to prove the SQL runs.

The workflow needs two repository secrets (Settings → Secrets and variables → Actions):

- `CLOUDFLARE_ACCOUNT_ID`: the account that owns the Worker, D1 database and R2 bucket.
- `CLOUDFLARE_API_TOKEN`: an account API token from the "Edit Cloudflare Workers" template, plus **Account → D1 → Edit**, scoped to that account and the `novojitsaha.com` zone.

To deploy by hand instead, log in with `pnpm --filter @life-optimizer/web exec wrangler login`, run `pnpm db:migrate:remote`, then `pnpm run deploy`. A manual run of the Deploy workflow (Actions → Deploy → Run workflow) does the same thing.

## Resource names

This repository was called `personal-finance-app`. The Cloudflare resources keep their original names (Worker `personal-finance-app`, D1 `personal-finance-db`, R2 `personal-finance-statements`): renaming the Worker would deploy a new one without the chat Durable Objects' data, and renaming D1 or R2 means creating new ones and copying the data over.
