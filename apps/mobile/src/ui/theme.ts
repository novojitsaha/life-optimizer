// Colours from the web app's design tokens (src/react-app/index.css, oklch
// converted to hex) and the category palette from src/react-app/theme.ts.
import { useColorScheme } from "react-native";
import { CATEGORIES, GROUPS, type GroupName } from "@life-optimizer/shared/categories";

const light = {
	background: "#fafafd",
	foreground: "#141521",
	card: "#ffffff",
	primary: "#5648d0",
	primaryForeground: "#fafaff",
	muted: "#f2f2f7",
	mutedForeground: "#666876",
	accent: "#eeeffc",
	destructive: "#e7000b",
	border: "#e3e3e9",
	positive: "#008140",
	negative: "#d02b31",
	warning: "#be7200",
};
export type Colors = typeof light;
const dark: Colors = {
	background: "#0d0e14",
	foreground: "#f1f1f6",
	card: "#16161e",
	primary: "#928efe",
	primaryForeground: "#14131f",
	muted: "#21222b",
	mutedForeground: "#9fa0ae",
	accent: "#28293c",
	destructive: "#ff6467",
	border: "#2d2d38",
	positive: "#46ce83",
	negative: "#fd7273",
	warning: "#edb345",
};

export function useColors(): Colors & { dark: boolean } {
	const scheme = useColorScheme();
	return scheme === "dark" ? { ...dark, dark: true } : { ...light, dark: false };
}

/** oklch → sRGB hex (React Native has no oklch). */
function oklch(L: number, C: number, H: number): string {
	const h = (H * Math.PI) / 180;
	const a = C * Math.cos(h);
	const b = C * Math.sin(h);
	const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
	const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
	const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
	const rgb = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
	return `#${rgb
		.map((x) => {
			const c = Math.max(0, Math.min(1, x));
			const g = c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;
			return Math.round(g * 255)
				.toString(16)
				.padStart(2, "0");
		})
		.join("")}`;
}

const GROUP_BASE: Record<GroupName, [string, string]> = {
	"Home & bills": ["#2a78d6", "#3987e5"],
	"Food & drink": ["#eb6834", "#d95926"],
	"Transport & travel": ["#1baf7a", "#199e70"],
	Shopping: ["#eda100", "#c98500"],
	"Health & leisure": ["#e87ba4", "#d55181"],
	"Other spending": ["#008300", "#2f9e2f"],
};
const HUE: Record<GroupName, number> = {
	"Home & bills": 255,
	"Food & drink": 42,
	"Transport & travel": 165,
	Shopping: 78,
	"Health & leisure": 355,
	"Other spending": 142,
};
const STEPS_LIGHT = [0.58, 0.72, 0.45, 0.82];
const STEPS_DARK = [0.66, 0.8, 0.52, 0.88];

const CATEGORY_COLORS: Record<string, [string, string]> = (() => {
	const out: Record<string, [string, string]> = {};
	for (const g of GROUPS) {
		g.categories.forEach((c, i) => {
			out[c] = i === 0 ? GROUP_BASE[g.name] : [oklch(STEPS_LIGHT[i], 0.15, HUE[g.name]), oklch(STEPS_DARK[i], 0.14, HUE[g.name])];
		});
	}
	out.Income = ["#6250d6", "#9085e9"];
	out.Transfers = ["#8a8984", "#8f8f97"];
	return out;
})();

export const categoryColor = (category: string, isDark: boolean) => (CATEGORY_COLORS[category] ?? ["#b5b4ae", "#5c5c62"])[isDark ? 1 : 0];
export const groupColor = (group: GroupName, isDark: boolean) => GROUP_BASE[group][isDark ? 1 : 0];
export { CATEGORIES, GROUPS };
