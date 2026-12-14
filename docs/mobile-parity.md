# Mobile app parity

The Expo app in [`apps/mobile`](../apps/mobile) brings the web app (life.novojitsaha.com) to iOS and Android. This document lists every web screen and feature and where the mobile app stands on it. Update it in the same commit as the mobile change.

**Status:** ✅ done · 🟡 partial (what's missing is noted) · ⬜ not started · ➖ not planned for mobile (reason given)

Both apps talk to the same Worker API (`/api/*`, `/agents/*`) and share the response types in `packages/shared` (`@life-optimizer/shared`), so a feature is "done" when the mobile screen covers the same reads and writes as the web page.

## Foundation

| Feature | Web | Mobile | Notes |
|---|---|---|---|
| Server address + Cloudflare Access | Browser session (Access cookie) | ✅ | Native apps have no Access cookie, so the app sends an Access service token (`CF-Access-Client-Id` / `-Secret`) kept in the keychain. Set in More → Settings. |
| Navigation | Sidebar (Insights, Life, Money, Data) + hash routes | ✅ | Native tabs (Today, Calendar, Money, Meals, More), each a stack. |
| Light / dark theme | Theme toggle | ✅ | Follows the system setting; colours are converted from the web's oklch tokens. |
| Accent color themes | Theme menu | ⬜ | The app uses the default accent. |
| Shared API types | `packages/shared` | ✅ | Imported as `@life-optimizer/shared/*`, a pnpm workspace package. |
| Pull to refresh, loading and error states | — | ✅ | Errors that come from Access point to Settings. |

## Insights

| Screen / feature | Web | Mobile | Notes |
|---|---|---|---|
| **Home** | `#/` | ⬜ | New on the web: pulse row, attention list, today's plan, money, goals and four-week consistency. The Today tab covers the day's habits, events and meals in the meantime. |
| **Dashboard** | `#/money` | ✅ | |
| Period picker (month / all time) | ✓ | ✅ | |
| KPIs: spent, income, net, transfers, vs previous month | ✓ | ✅ | |
| AI monthly summary (digest) | ✓ | ✅ | |
| Spending by category (donut + list), tap to filter transactions | ✓ | ✅ | |
| Biggest changes vs last month | ✓ | ✅ | |
| Monthly spending (stacked by group), income vs spending | ✓ | 🟡 | Simpler bar charts with the same data; no hover tooltips. |
| Top merchants → merchant page | ✓ | ✅ | |
| Flagged charges, dismiss a flag | ✓ | ✅ | |
| **Chat** | `#/chat` | 🟡 | See the rows below. |
| Conversation list, rename, delete | ✓ | ✅ | |
| Streaming answers | WebSocket, HTTP fallback | 🟡 | HTTP stream only (`/http-chat`); no WebSocket, so no live sync between two open devices. |
| Tool-call details ("Used …") | ✓ | 🟡 | A label per tool with the raw input and output; the web's rich per-tool views are not ported. |
| AI action cards with Undo | ✓ | ✅ | |
| Copy / regenerate / stop | ✓ | ✅ | |
| **Memory** | `#/memory` | ✅ | |
| Notes by kind; add, edit, delete | ✓ | ✅ | |

## Life

| Screen / feature | Web | Mobile | Notes |
|---|---|---|---|
| **Today** | `#/today` | ✅ | |
| Change day (prev / next / pick) | ✓ | ✅ | |
| Tick habits (done / missed / skipped, counts) | ✓ | ✅ | |
| Day's events | ✓ | ✅ | |
| Goals behind pace or due soon | ✓ | ✅ | |
| Meals today: log eaten / skipped, reminders | ✓ | ✅ | |
| **Calendar** | `#/calendar` | ✅ | |
| Month, week and day views; habit ring per day | ✓ | ✅ | |
| Add, edit, delete events; repeat rules | ✓ | ✅ | |
| Edit scope for repeats (this / following / all) | ✓ | ✅ | |
| Imported Google calendars: add, sync, toggle, delete | ✓ | ✅ | |
| **Habits** | `#/habits` | ✅ | |
| List with streaks, 7-day strip | ✓ | ✅ | |
| Add / edit habit (build/avoid, schedule, target, goal) | ✓ | ✅ | |
| History calendar, tick past days | ✓ | ✅ | |
| Archive / delete | ✓ | ✅ | |
| **Goals** | `#/goals` | ✅ | |
| List with progress and pace; filter by status | ✓ | ✅ | |
| Goal detail: chart, check-ins, linked habits | ✓ | ✅ | |
| Check in; delete a check-in | ✓ | ✅ | |
| Add / edit goal (manual, habits, finance, nutrition metrics) | ✓ | ✅ | |
| **Meals** | `#/meals` | ✅ | |
| Plan tab: week plan, warnings, confirm plan, grocery store | ✓ | ✅ | |
| Cook sessions: schedule, open cooking mode | ✓ | ✅ | |
| Week in review | ✓ | ✅ | |
| Today tab: eaten vs target, log meals | ✓ | ✅ | |
| Groceries: checklist by aisle, prices, budget | ✓ | ✅ | |
| Pantry: stock by location, use-by, forecast, freezer buffer | ✓ | ✅ | |
| Receipts: scan photo / PDF, list, delete | ✓ | ✅ | Camera, photo library or PDF. |
| Recipes: detail, rate, archive | ✓ | ✅ | Mobile also lets you rate and archive from the recipe sheet. |
| **Cooking mode** | `#/meals/cook` | ✅ | Keeps the screen awake; timers buzz and show an alert. |
| Timeline, scaled ingredients, steps with timers | ✓ | ✅ | Timers run while the app is open; there are no background notifications yet. |
| Record batch (portions, freeze, cooked weight) | ✓ | ✅ | |

## Money

| Screen / feature | Web | Mobile | Notes |
|---|---|---|---|
| **Transactions** | `#/transactions` | ✅ | |
| Search; filter by month, category, merchant, recurring, flagged | ✓ | ✅ | |
| Change category (one / whole merchant) | ✓ | ✅ | |
| Mark as monthly recurring | ✓ | ✅ | |
| **Merchant** | `#/merchant/:key` | ✅ | |
| Totals, spent per month, transactions | ✓ | ✅ | |
| Rename, merge into another, split off a name variant | ✓ | ✅ | |
| **Subscriptions** | `#/subscriptions` | ✅ | |
| Recurring list with monthly / yearly totals, warnings | ✓ | ✅ | |
| Suggestions: confirm or dismiss; remove recurring | ✓ | ✅ | |
| **Budgets** | `#/budgets` | ✅ | |
| Set overall and per-category budgets | ✓ | ✅ | |
| Month-by-month comparison | ✓ | ✅ | |

## Data

| Screen / feature | Web | Mobile | Notes |
|---|---|---|---|
| **Statements** | `#/statements` | 🟡 | See upload below. |
| Upload PDF | ✓ (scans rendered to images in the browser) | 🟡 | PDFs are sent as they are. Scanned PDFs need page images, which the web renders with pdf.js, so OCR of scans works on the web only. |
| List with status, progress, delete | ✓ | ✅ | |
| Statement transactions | ✓ | ✅ | |
| **Review statement** | `#/statements/review` | ✅ | |
| Change suggested categories, apply to merchant, confirm / discard | ✓ | ✅ | |
| **AI usage** | `#/usage` | ✅ | |
| Cost this month / all time, by feature, over time, recent calls, cache hit rate | ✓ | ✅ | |

## Web-only

| Feature | Mobile | Why |
|---|---|---|
| Command menu (⌘K) | ➖ | Keyboard-first; the tab bar and More hub cover navigation on a phone. |
| Light / dark toggle | ➖ | The app follows the system light / dark setting. |

## Next up

- The Home dashboard and accent color themes.
- Rich tool-result views in chat (charts and tables per tool), ported from `components/chat/tool-views.tsx`.
- Rendering scanned statement pages to images on the device so OCR works from the phone.
- Local notifications for cooking timers and meal reminders.
