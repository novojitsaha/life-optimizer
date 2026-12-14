// Accent colour themes. The hue drives every tinted token in index.css
// ([data-accent] on <html>); `swatch` is only for the picker.
export const ACCENTS = [
	{ id: "forest", label: "Forest", swatch: "#126451" },
	{ id: "violet", label: "Violet", swatch: "oklch(0.58 0.2 281)" },
	{ id: "blue", label: "Blue", swatch: "oklch(0.58 0.2 255)" },
	{ id: "teal", label: "Teal", swatch: "oklch(0.58 0.14 195)" },
	{ id: "green", label: "Green", swatch: "oklch(0.58 0.16 150)" },
	{ id: "orange", label: "Orange", swatch: "oklch(0.62 0.18 45)" },
	{ id: "rose", label: "Rose", swatch: "oklch(0.58 0.19 8)" },
	{ id: "pink", label: "Pink", swatch: "oklch(0.58 0.2 340)" },
	{ id: "slate", label: "Slate", swatch: "oklch(0.5 0.045 260)" },
] as const;

export type Accent = (typeof ACCENTS)[number]["id"];

export const DEFAULT_ACCENT: Accent = "forest";
export const ACCENT_STORAGE_KEY = "life-accent";

export const isAccent = (v: unknown): v is Accent => ACCENTS.some((a) => a.id === v);

export function applyAccent(accent: Accent) {
	const root = document.documentElement;
	if (accent === DEFAULT_ACCENT) root.removeAttribute("data-accent");
	else root.setAttribute("data-accent", accent);
}
