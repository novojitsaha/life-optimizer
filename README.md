# Life Optimizer

**Your money, time, habits and meals in one place, with an AI assistant that can see all of it.**

Life Optimizer is a self-hosted personal dashboard that runs entirely on Cloudflare. Upload your bank statements, plan your week, track habits and goals, and plan meals, then ask the assistant things like *"Which subscriptions went up?"* or *"Plan my dinners around my calendar this week."* It comes as a web app and a native iOS and Android app.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/home-dark.png" />
  <img src="docs/screenshots/home.png" alt="Home dashboard: habits, meals, money and goals for the day, and what needs attention across every module" />
</picture>

## Features

- 💸 **Finance.** Drop in bank statement PDFs and get a dashboard of spending by category, monthly trends, top merchants, subscriptions with price-rise warnings, budgets and unusual charges. bunq and Revolut are parsed exactly; other banks are read by AI. Nothing is saved until you review it.
- 📅 **Calendar, habits and goals.** Events with repeats, imported Google calendars, habits with streaks, and goals that track their own progress from check-ins, habits or your spending.
- 🥗 **Meals.** Weekly meal plans fitted to your calendar and nutrition targets, grocery lists priced at your supermarket, a pantry you stock by scanning receipts, batch-cooking sessions and a step-by-step cooking mode with timers.
- 🤖 **Assistant.** A chat that answers with your real numbers through read-only tools, makes changes you can undo, remembers what matters, and writes a short monthly summary. The same tools are served over [MCP](https://modelcontextprotocol.io) for other AI clients.
- 📱 **Mobile app.** A native Expo app for iOS and Android with the same features. See [apps/mobile](apps/mobile).
- 🏠 **Home.** One page with the day's habits, meals and plan, what needs attention across every module, money and goals at a glance, and accent color themes.
- 🔒 **Private by design.** One user, your own Cloudflare account, behind Cloudflare Access. AI cost is tracked per feature.

<p>
  <img src="docs/screenshots/dashboard.png" width="49%" alt="Money overview" />
  <img src="docs/screenshots/themes.png" width="49%" alt="Accent color themes, here teal" />
</p>
<p>
  <img src="docs/screenshots/meals.png" width="49%" alt="Meals: the week's plan, cook sessions and nutrition per day" />
  <img src="docs/screenshots/subscriptions.png" width="49%" alt="Subscriptions" />
</p>

## Built with

[Cloudflare Workers](https://developers.cloudflare.com/workers/) with D1, R2, Workflows, Durable Objects and Workers AI · [Hono](https://hono.dev/) · React and Vite with [shadcn/ui](https://ui.shadcn.com/) and [UI SDK](https://ui-sdk.dev) · the [Agents SDK](https://developers.cloudflare.com/agents/) for chat and MCP · [Expo](https://expo.dev) for mobile.

## Quick start

You need Node.js and a Cloudflare account (Workers AI needs the Workers Paid plan).

```bash
npm install
npm run db:migrate:local
npm run seed:local   # optional: six months of made-up data
npm run dev          # http://localhost:5173
```

Workers AI has no local simulation, so the dev server calls the real models on your account.

Every merge to `main` runs the checks, applies D1 migrations and deploys through GitHub Actions; see [Deploy](docs/architecture.md#deploy) for the secrets it needs. To deploy by hand, log in with `npx wrangler login`, then run `npm run db:migrate:remote` and `npm run deploy`. Put the app behind [Cloudflare Access](https://developers.cloudflare.com/cloudflare-one/policies/access/) on a custom domain.

For the mobile app, see [apps/mobile/README.md](apps/mobile/README.md).

## Development

```bash
npm test             # unit tests (Vitest)
npm run typecheck
npm run lint
npm run eval:chat    # tool-calling eval against the synthetic data
```

## Documentation

- [Architecture](docs/architecture.md): how statements are processed, insights rules, chat, calendar, meals, memory, AI usage, the MCP server and deploys.
- [Mobile parity](docs/mobile-parity.md): which web features the mobile app covers.
- [AGENTS.md](AGENTS.md): conventions for coding agents.

Never commit real bank statements. `.gitignore` blocks PDFs outside `test-fixtures/`.

## License

[MIT](LICENSE)
