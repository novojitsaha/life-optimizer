// Imports the NEVO food composition table (RIVM) into the `ingredients` table.
//
// 1. Request the dataset at https://www.rivm.nl/en/dutch-food-composition-database
//    (free, after accepting the terms of use) and unzip it.
// 2. Run with the CSV/TXT file (if you only have the Excel file, save the main
//    sheet as CSV first):
//
//      node scripts/import-nevo.ts <NEVO2025.csv> [--version 2025/9.0] [--remote]
//
// Without --remote it writes to the local D1 database. Re-running updates rows
// in place (ids are "nevo-<code>"), so recipes keep their links.
//
// Terms: NEVO values may not be changed, and any output based on them must
// credit "NEVO online version 2025/9.0, RIVM, Bilthoven".

import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { nevoSql, parseNevo } from "../src/worker/lib/meals/nevo.ts";

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith("--") && args[args.indexOf(a) - 1] !== "--version");
if (!file) {
	console.error("Usage: node scripts/import-nevo.ts <NEVO.csv> [--version 2025/9.0] [--remote]");
	process.exit(1);
}
const vAt = args.indexOf("--version");
const version = vAt >= 0 ? args[vAt + 1] : "2025/9.0";
const remote = args.includes("--remote");

const buf = readFileSync(file);
// NEVO files have been published in both UTF-8 and Windows-1252.
let text = buf.toString("utf8");
if (text.includes("\uFFFD")) text = new TextDecoder("windows-1252").decode(buf);

const foods = parseNevo(text);
console.log(`Parsed ${foods.length} foods from ${file}.`);
if (!foods.length) process.exit(1);

const out = join(mkdtempSync(join(tmpdir(), "nevo-")), "nevo.sql");
writeFileSync(out, nevoSql(foods, version));
execFileSync("npx", ["wrangler", "d1", "execute", "DB", remote ? "--remote" : "--local", "--file", out], { stdio: "inherit" });
console.log(`Imported ${foods.length} NEVO ${version} foods into ${remote ? "the remote" : "the local"} database.`);
