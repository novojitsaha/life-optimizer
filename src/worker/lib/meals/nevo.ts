// Parser for the NEVO (Dutch food composition database, RIVM) download.
// Used by scripts/import-nevo.ts; kept free of imports so Node can load it
// directly. NEVO values are stored as published: RIVM's terms of use forbid
// changing them, and output must credit "NEVO online version <v>, RIVM,
// Bilthoven". The 'processed' hint is our own addition, kept in its own column.

export interface NevoFood {
	code: string;
	name: string;
	name_nl: string | null;
	food_group: string | null;
	kcal_100g: number | null;
	protein_100g: number | null;
	carbs_100g: number | null;
	fat_100g: number | null;
	fiber_100g: number | null;
	sugar_100g: number | null;
}

/** Split one delimited line, honouring double quotes. */
export function splitLine(line: string, delim: string): string[] {
	const out: string[] = [];
	let cur = "";
	let quoted = false;
	for (let i = 0; i < line.length; i++) {
		const ch = line[i];
		if (quoted) {
			if (ch === '"' && line[i + 1] === '"') {
				cur += '"';
				i++;
			} else if (ch === '"') quoted = false;
			else cur += ch;
		} else if (ch === '"' && cur === "") quoted = true;
		else if (ch === delim) {
			out.push(cur);
			cur = "";
		} else cur += ch;
	}
	out.push(cur);
	return out.map((s) => s.trim());
}

export function detectDelimiter(header: string): string {
	const counts = ["|", ";", "\t", ","].map((d) => [d, header.split(d).length] as const);
	return counts.sort((a, b) => b[1] - a[1])[0][0];
}

/** "12,5" or "12.5" → 12.5; empty, "-" or text → null. Trace values ("sp", "tr") → 0. */
export function parseNumber(raw: string | undefined): number | null {
	if (raw == null) return null;
	const s = raw.trim().replace(/^"|"$/g, "");
	if (!s || s === "-") return null;
	if (/^(sp|tr|trace)$/i.test(s)) return 0;
	const n = Number(s.replace(/\s/g, "").replace(",", "."));
	return Number.isFinite(n) ? n : null;
}

// Header matchers. NEVO headers look like "ENERCC (kcal)", "PROT (g)",
// "NEVO-code", "Voedingsmiddelnaam/Dutch food name", "Engelse naam/Food name",
// "Voedingsmiddelgroep", "Food group".
const COLUMNS: Record<keyof NevoFood, RegExp> = {
	code: /^nevo[-_ ]?code/i,
	name: /(engelse naam|^food name|english name)/i,
	name_nl: /(voedingsmiddelnaam|dutch food name)/i,
	food_group: /^(food group|engelse.*groep)$/i,
	kcal_100g: /^ENERCC\b/i,
	protein_100g: /^PROT\b/i,
	carbs_100g: /^CHO\b/i,
	fat_100g: /^FAT\b/i,
	fiber_100g: /^FIBT\b/i,
	sugar_100g: /^SUGAR\b/i,
};
const DUTCH_GROUP = /^voedingsmiddelgroep/i;

export function columnIndex(headers: string[]): Partial<Record<keyof NevoFood, number>> {
	const out: Partial<Record<keyof NevoFood, number>> = {};
	for (const [key, re] of Object.entries(COLUMNS) as [keyof NevoFood, RegExp][]) {
		const i = headers.findIndex((h) => re.test(h));
		if (i >= 0) out[key] = i;
	}
	if (out.food_group === undefined) {
		const i = headers.findIndex((h) => DUTCH_GROUP.test(h));
		if (i >= 0) out.food_group = i;
	}
	return out;
}

/** Parse the NEVO CSV/TXT export. Throws when the code, name or energy column is missing. */
export function parseNevo(text: string): NevoFood[] {
	const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter((l) => l.trim());
	if (!lines.length) return [];
	const delim = detectDelimiter(lines[0]);
	const headers = splitLine(lines[0], delim);
	const col = columnIndex(headers);
	const missing = (["code", "kcal_100g", "protein_100g", "carbs_100g", "fat_100g"] as const).filter((k) => col[k] === undefined);
	if (col.name === undefined && col.name_nl === undefined) missing.unshift("name" as never);
	if (missing.length) throw new Error(`NEVO file is missing columns: ${missing.join(", ")}. Headers found: ${headers.join(" | ")}`);
	const get = (cells: string[], k: keyof NevoFood) => (col[k] === undefined ? undefined : cells[col[k]!]);
	const out: NevoFood[] = [];
	for (const line of lines.slice(1)) {
		const cells = splitLine(line, delim);
		const code = get(cells, "code")?.trim();
		const name = (get(cells, "name") || get(cells, "name_nl"))?.trim();
		if (!code || !name) continue;
		out.push({
			code,
			name,
			name_nl: get(cells, "name_nl")?.trim() || null,
			food_group: get(cells, "food_group")?.trim() || null,
			kcal_100g: parseNumber(get(cells, "kcal_100g")),
			protein_100g: parseNumber(get(cells, "protein_100g")),
			carbs_100g: parseNumber(get(cells, "carbs_100g")),
			fat_100g: parseNumber(get(cells, "fat_100g")),
			fiber_100g: parseNumber(get(cells, "fiber_100g")),
			sugar_100g: parseNumber(get(cells, "sugar_100g")),
		});
	}
	return out;
}

/**
 * A first guess at whether a food group is processed, for the planner's
 * "fresh over processed" preference. Unknown groups return null; the agent or
 * user can correct single ingredients.
 */
export function processedHint(group: string | null): 0 | 1 | null {
	if (!group) return null;
	const g = group.toLowerCase();
	if (/(prepared|meal|snack|pastr|cake|biscuit|sweet|sugar|confection|sauce|soup|savoury|alcohol|beverage|drink|spread|meat products|vleeswaren|bereid|gebak|koek|snoep|saus|soep|dranken)/.test(g)) return 1;
	if (/(vegetable|fruit|potato|legume|pulse|egg|fish|meat|poultry|cereal|grain|nut|seed|milk|cheese|dairy|groente|fruit|aardappel|peulvrucht|eieren|vis|vlees|graan|noten|zaden|melk|kaas)/.test(g)) return 0;
	return null;
}

const sqlStr = (v: string | null) => (v == null ? "NULL" : `'${v.replace(/'/g, "''")}'`);
const sqlNum = (v: number | null) => (v == null ? "NULL" : String(v));

/**
 * SQL that upserts the foods into `ingredients` (source 'nevo'), keyed on the
 * NEVO code. Ids are stable ("nevo-<code>") so re-imports update in place and
 * recipe links survive.
 */
export function nevoSql(foods: NevoFood[], version: string): string {
	const rows = foods.map(
		(f) =>
			`INSERT INTO ingredients (id, name, name_nl, source, source_ref, source_version, food_group, processed, kcal_100g, protein_100g, carbs_100g, fat_100g, fiber_100g, sugar_100g) VALUES (` +
			[sqlStr(`nevo-${f.code}`), sqlStr(f.name), sqlStr(f.name_nl), "'nevo'", sqlStr(f.code), sqlStr(version), sqlStr(f.food_group), sqlNum(processedHint(f.food_group)), sqlNum(f.kcal_100g), sqlNum(f.protein_100g), sqlNum(f.carbs_100g), sqlNum(f.fat_100g), sqlNum(f.fiber_100g), sqlNum(f.sugar_100g)].join(", ") +
			`) ON CONFLICT (id) DO UPDATE SET name = excluded.name, name_nl = excluded.name_nl, source_version = excluded.source_version, food_group = excluded.food_group, kcal_100g = excluded.kcal_100g, protein_100g = excluded.protein_100g, carbs_100g = excluded.carbs_100g, fat_100g = excluded.fat_100g, fiber_100g = excluded.fiber_100g, sugar_100g = excluded.sugar_100g, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now');`,
	);
	return rows.join("\n") + "\n";
}
