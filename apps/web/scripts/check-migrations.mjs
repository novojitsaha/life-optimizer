// Guardrail for D1 migrations in a pull request (run by .github/workflows/ci.yml).
//
//   node apps/web/scripts/check-migrations.mjs <base-ref>
//
// Paths are relative to the repository root, whatever the working directory.
//
// Fails when the PR:
//   - edits, renames or deletes a migration that is already on the base branch
//     (D1 never re-runs an applied migration, so the change would silently
//     never reach production);
//   - adds a migration whose number isn't higher than every existing one, or
//     reuses a number, or doesn't follow NNNN_name.sql;
//   - drops or renames a table or column, unless the PR has the
//     "destructive-migration" label (passed in as DESTRUCTIVE_OK=1). Deploys
//     apply migrations before the new code goes live, so the old code briefly
//     runs on the new schema: destructive changes need a careful, two-step plan.
// It also writes a short summary of the PR's migrations for the job summary.
import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";

const base = process.argv[2];
if (!base) throw new Error("usage: check-migrations.mjs <base-ref>");
const root = execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim();
const git = (...args) => execFileSync("git", ["-C", root, ...args], { encoding: "utf8" }).trim();
const DIR = "apps/web/migrations/";
// Where migrations lived before the move to apps/web (pnpm workspace). Moving a
// file from here to DIR unchanged is allowed: D1 tracks applied migrations by
// file name, not path.
const LEGACY_DIR = "migrations/";
const NAME = /^apps\/web\/migrations\/(\d{4})_[a-z0-9_]+\.sql$/;
const LEGACY_NAME = /^migrations\/(\d{4})_[a-z0-9_]+\.sql$/;
const number = (f) => (f.match(NAME) ?? f.match(LEGACY_NAME))?.[1];

const errors = [];
const warnings = [];
const baseFiles = git("ls-tree", "--name-only", "--full-tree", "-r", `${base}`, "--", DIR, LEGACY_DIR)
	.split("\n")
	.filter((f) => f.endsWith(".sql"));
const baseMax = Math.max(0, ...baseFiles.map((f) => Number(number(f) ?? 0)));

const changes = git("diff", "--name-status", "--find-renames", `${base}...HEAD`, "--", DIR, LEGACY_DIR)
	.split("\n")
	.filter(Boolean)
	.map((l) => l.split("\t"));

const added = [];
for (const [status, a, b] of changes) {
	if (status === "A") added.push(a);
	else if (status === "R100" && a.startsWith(LEGACY_DIR) && b === `${DIR}${a.slice(LEGACY_DIR.length)}`) continue;
	else if (status.startsWith("R")) errors.push(`${a} was renamed to ${b}. Applied migrations must not change; add a new migration instead.`);
	else if (status === "D") errors.push(`${a} was deleted. Applied migrations must not change; add a new migration instead.`);
	else errors.push(`${a} was modified. D1 won't re-run an applied migration, so this change would never reach production. Add a new migration instead.`);
}

const seen = new Set(baseFiles.map(number));
for (const f of added.sort()) {
	const m = f.match(NAME);
	if (!m) {
		errors.push(`${f} doesn't follow ${DIR}NNNN_snake_case_name.sql.`);
		continue;
	}
	if (seen.has(m[1])) errors.push(`${f} reuses migration number ${m[1]}.`);
	if (Number(m[1]) <= baseMax) errors.push(`${f} is numbered ${m[1]}, but the base branch already has ${String(baseMax).padStart(4, "0")}. Renumber it above that (rebase first if main moved).`);
	seen.add(m[1]);

	const sql = readFileSync(`${root}/${f}`, "utf8")
		.replace(/--.*$/gm, "")
		.replace(/\/\*[\s\S]*?\*\//g, "");
	const destructive = [
		[/\bDROP\s+TABLE\b/i, "DROP TABLE"],
		[/\bDROP\s+COLUMN\b/i, "DROP COLUMN"],
		[/\bRENAME\s+(TO|COLUMN)\b/i, "RENAME"],
		[/\bDELETE\s+FROM\b/i, "DELETE FROM"],
	].filter(([re]) => re.test(sql));
	if (destructive.length) {
		const what = destructive.map(([, label]) => label).join(", ");
		if (process.env.DESTRUCTIVE_OK === "1") warnings.push(`${f} contains ${what}; allowed by the "destructive-migration" label.`);
		else
			errors.push(
				`${f} contains ${what}. Production migrates before the new code deploys, so the running app briefly sees the new schema. ` +
					`If this is safe (for example a table rebuild that keeps every column, or the old code no longer uses what's removed), add the "destructive-migration" label to the PR and re-run this check.`,
			);
	}
}

const lines = [];
lines.push(added.length ? `### D1 migrations in this PR\n\nThese run against production before the deploy, on merge:\n\n${added.map((f) => `- \`${f}\``).join("\n")}` : "### D1 migrations\n\nThis PR has no new migrations.");
for (const w of warnings) lines.push(`\n> [!WARNING]\n> ${w}`);
for (const e of errors) lines.push(`\n> [!CAUTION]\n> ${e}`);
const summary = lines.join("\n");
console.log(summary);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summary}\n`);
for (const e of errors) console.error(`::error::${e}`);
process.exit(errors.length ? 1 : 0);
