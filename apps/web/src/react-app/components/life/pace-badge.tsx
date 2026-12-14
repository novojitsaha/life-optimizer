import { Badge } from "@/components/ui/badge";

const PACE_LABEL = { ahead: "Ahead", on_track: "On track", behind: "Behind", achieved: "Achieved" } as const;

export function PaceBadge({ pace }: { pace: keyof typeof PACE_LABEL | null }) {
	if (!pace) return null;
	const cls = pace === "behind" ? "border-transparent bg-amber-500/15 text-amber-800 dark:text-amber-300" : "border-transparent bg-emerald-500/10 text-emerald-800 dark:text-emerald-300";
	return (
		<Badge variant="outline" className={cls}>
			{PACE_LABEL[pace]}
		</Badge>
	);
}
