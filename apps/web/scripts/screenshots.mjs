// Screenshots of the main screens for the README / PRs, using headless Google
// Chrome with a throwaway profile. Run against SYNTHETIC data only:
//
//   npm run seed:local && npm run dev      # in another terminal
//   node scripts/screenshots.mjs           # writes docs/screenshots/*.png
//   node scripts/screenshots.mjs usage.png # only the named shots
//
// Never point this at a database with real statements.
import { spawn } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const BASE = process.env.BASE_URL ?? "http://localhost:5173";
const CHROME = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const OUT = new URL("../../../docs/screenshots/", import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });

const shots = [
	{ file: "home.png", path: "/#/", size: [1280, 2050] },
	{ file: "home-dark.png", path: "/#/", size: [1280, 2050], dark: true },
	{ file: "home-mobile.png", path: "/#/", size: [390, 3600] },
	{ file: "themes.png", path: "/#/", size: [1280, 760], accent: "teal", themeMenu: true },
	{ file: "dashboard.png", path: "/#/money?period=2026-10", size: [1280, 2650] },
	{ file: "dashboard-dark.png", path: "/#/money?period=2026-10", size: [1280, 2650], dark: true },
	{ file: "transactions.png", path: "/#/transactions?month=2026-10&merchant=albert%20heijn,jumbo", size: [1280, 1250] },
	{ file: "flagged.png", path: "/#/transactions?flagged=1", size: [1280, 1100] },
	{ file: "merchant.png", path: "/#/merchant/albert%20heijn?tab=variants", size: [1280, 1150] },
	{ file: "subscriptions.png", path: "/#/subscriptions", size: [1280, 1200] },
	{ file: "budgets.png", path: "/#/budgets?month=2026-10", size: [1280, 1650] },
	{ file: "statements.png", path: "/#/statements", size: [1280, 1250] },
	{ file: "dashboard-mobile.png", path: "/#/money?period=2026-10", size: [390, 2600] },
	{ file: "meals.png", path: "/#/meals", size: [1280, 1300] },
	{ file: "weekly-goals.png", path: "/#/weeks", size: [1280, 800] },
	{ file: "monthly-goals.png", path: "/#/months?year=2026&month=2026-12", size: [1280, 1000] },
	{ file: "year-recap.png", path: "/#/months?year=2026&view=recap", size: [1280, 1750] },
	{ file: "today.png", path: "/#/today", size: [1280, 1000] },
	{ file: "usage.png", path: "/#/usage", size: [1280, 2200] },
	{ file: "memory.png", path: "/#/memory", size: [1280, 800] },
	{ file: "usage-dark.png", path: "/#/usage", size: [1280, 2200], dark: true },
];
// The chat needs an existing conversation: CHAT_ID=<id> node scripts/screenshots.mjs chat.png
if (process.env.CHAT_ID) shots.push({ file: "chat.png", path: `/#/chat?c=${process.env.CHAT_ID}`, size: [1280, 1100] });

// Each shot runs in a fresh headless Chrome driven over the DevTools protocol:
// reduced motion (charts and counters render in their final state), real
// waiting for data to load, and an optional accent theme or open theme menu.
// Optional file names as arguments take only those shots.
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const only = process.argv.slice(2);
let port = 9400;
for (const s of shots.filter((x) => !only.length || only.includes(x.file))) {
	const profile = mkdtempSync(join(tmpdir(), "shot-"));
	const debugPort = port++;
	const chrome = spawn(CHROME, ["--headless=new", `--user-data-dir=${profile}`, "--no-first-run", "--hide-scrollbars", `--remote-debugging-port=${debugPort}`, "about:blank"], { stdio: "ignore" });
	try {
		let page;
		for (let i = 0; i < 50 && !page; i++) {
			await sleep(200);
			page = await fetch(`http://127.0.0.1:${debugPort}/json`)
				.then((r) => r.json())
				.then((t) => t.find((x) => x.type === "page"))
				.catch(() => undefined);
		}
		const ws = new WebSocket(page.webSocketDebuggerUrl);
		await new Promise((r) => (ws.onopen = r));
		let id = 0;
		const pending = new Map();
		ws.onmessage = (m) => {
			const d = JSON.parse(m.data);
			pending.get(d.id)?.(d.result);
			pending.delete(d.id);
		};
		const send = (method, params = {}) => new Promise((r) => (pending.set(++id, r), ws.send(JSON.stringify({ id, method, params }))));
		const [width, height] = s.size;
		await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 2, mobile: width < 600 });
		await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: s.dark ? "dark" : "light" }, { name: "prefers-reduced-motion", value: "reduce" }] });
		await send("Page.navigate", { url: BASE + s.path });
		await sleep(1500);
		await send("Runtime.evaluate", { expression: `localStorage.setItem("vite-ui-theme", "system"); localStorage.setItem("life-accent", ${JSON.stringify(s.accent ?? "violet")}); location.reload()` });
		await sleep(s.wait ?? 6000);
		if (s.themeMenu) {
			await send("Runtime.evaluate", { expression: `[...document.querySelectorAll("button")].find((b) => b.textContent.includes("Theme and colors"))?.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerType: "mouse" }))` });
			await sleep(1000);
		}
		const { data } = await send("Page.captureScreenshot", { format: "png" });
		writeFileSync(join(OUT, s.file), Buffer.from(data, "base64"));
		ws.close();
		console.log(`docs/screenshots/${s.file}`);
	} finally {
		chrome.kill();
		await sleep(300);
		rmSync(profile, { recursive: true, force: true });
	}
}
