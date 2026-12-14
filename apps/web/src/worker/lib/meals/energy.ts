// Energy needs and macro targets from a body profile and a goal. The agent
// calls this (suggest_targets), explains it, and saves what the user agrees
// to with set_nutrition_targets. Every number here is a starting point that
// the weekly weigh-ins correct.

export type Activity = "sedentary" | "light" | "moderate" | "active" | "very_active";

export const ACTIVITY_FACTOR: Record<Activity, number> = {
	sedentary: 1.2,
	light: 1.375,
	moderate: 1.55,
	active: 1.725,
	very_active: 1.9,
};

/** kcal in 1 kg of body fat, the usual planning figure. */
export const KCAL_PER_KG = 7700;

/** Resting energy (Mifflin-St Jeor), kcal/day. */
export function bmr(p: { weight_kg: number; height_cm: number; age: number; sex: "male" | "female" }): number {
	return 10 * p.weight_kg + 6.25 * p.height_cm - 5 * p.age + (p.sex === "male" ? 5 : -161);
}

export interface TargetInput {
	weight_kg: number;
	height_cm: number;
	age: number;
	sex: "male" | "female";
	activity: Activity;
	/** Planned change in kg per week: negative to lose, positive to gain, 0 to keep. */
	rate_kg_per_week: number;
	/** Extra kcal on training days, added as carbs. Default 0 (no separate target). */
	training_extra_kcal?: number;
	/** Protein in g per kg body weight; default by goal (2.0 losing, 1.8 gaining, 1.6 keeping). */
	protein_g_per_kg?: number;
}

export interface SuggestedTargets {
	bmr: number;
	tdee: number;
	kcal: number;
	protein_g: number;
	carbs_g: number;
	fat_g: number;
	fiber_g: number;
	training?: { kcal: number; carbs_g: number };
	/** The weekly change these targets really aim for, after the safety limits. */
	rate_kg_per_week: number;
	notes: string[];
	reasoning: string;
}

const round5 = (n: number) => Math.round(n / 5) * 5;
const round50 = (n: number) => Math.round(n / 50) * 50;

/**
 * Daily targets. Limits: a deficit of at most 25% of maintenance and not below
 * 1500 kcal (men) / 1200 kcal (women); a surplus of at most 500 kcal. Fat is
 * 25% of energy, at least 0.6 g/kg; carbs fill the rest; fibre 14 g per 1000 kcal.
 */
export function suggestTargets(p: TargetInput): SuggestedTargets {
	const notes: string[] = [];
	const base = bmr(p);
	const tdee = base * ACTIVITY_FACTOR[p.activity];
	let delta = (p.rate_kg_per_week * KCAL_PER_KG) / 7;
	const floor = p.sex === "male" ? 1500 : 1200;
	if (delta < 0) {
		const maxDeficit = Math.min(tdee * 0.25, tdee - floor);
		if (-delta > maxDeficit) {
			delta = -Math.max(0, maxDeficit);
			notes.push(`Capped the deficit at ${Math.round(-delta)} kcal/day (at most 25% below maintenance and not under ${floor} kcal).`);
		}
	} else if (delta > 500) {
		delta = 500;
		notes.push("Capped the surplus at 500 kcal/day; faster gain is mostly fat.");
	}
	const kcal = round50(tdee + delta);
	const perKg = p.protein_g_per_kg ?? (p.rate_kg_per_week < 0 ? 2.0 : p.rate_kg_per_week > 0 ? 1.8 : 1.6);
	const protein_g = round5(perKg * p.weight_kg);
	const fat_g = round5(Math.max((kcal * 0.25) / 9, 0.6 * p.weight_kg));
	const carbs_g = round5(Math.max(0, (kcal - protein_g * 4 - fat_g * 9) / 4));
	const fiber_g = Math.round((kcal / 1000) * 14);
	const rate = Math.round(((delta * 7) / KCAL_PER_KG) * 100) / 100;
	const extra = p.training_extra_kcal ?? 0;
	const training = extra > 0 ? { kcal: round50(kcal + extra), carbs_g: round5(carbs_g + extra / 4) } : undefined;
	const goal = rate < 0 ? `lose ${-rate} kg/week` : rate > 0 ? `gain ${rate} kg/week` : "keep weight";
	const reasoning = `Maintenance ≈ ${Math.round(tdee)} kcal (BMR ${Math.round(base)} × ${ACTIVITY_FACTOR[p.activity]} for ${p.activity.replace("_", " ")}); ${goal} → ${kcal} kcal. Protein ${perKg} g/kg, fat 25% of energy, carbs the rest.`;
	return { bmr: Math.round(base), tdee: Math.round(tdee), kcal, protein_g, carbs_g, fat_g, fiber_g, training, rate_kg_per_week: rate, notes, reasoning };
}

/** Weekly rate needed to go from one weight to another by a date. */
export function rateFor(fromKg: number, toKg: number, days: number): number {
	if (days <= 0) return 0;
	return Math.round(((toKg - fromKg) / days) * 7 * 100) / 100;
}
