import { Apple, BookOpen, BriefcaseBusiness, Dumbbell, HeartHandshake, HeartPulse, Moon, Sprout, Wallet, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

const areas: Record<string, [LucideIcon, string]> = {
	fitness: [Dumbbell, "bg-orange-500/12 text-orange-700 dark:text-orange-300"],
	nutrition: [Apple, "bg-lime-500/15 text-lime-800 dark:text-lime-300"],
	health: [HeartPulse, "bg-sky-500/12 text-sky-700 dark:text-sky-300"],
	sleep: [Moon, "bg-indigo-500/12 text-indigo-700 dark:text-indigo-300"],
	learning: [BookOpen, "bg-violet-500/12 text-violet-700 dark:text-violet-300"],
	finance: [Wallet, "bg-blue-500/10 text-blue-700 dark:text-blue-300"],
	work: [BriefcaseBusiness, "bg-amber-500/15 text-amber-800 dark:text-amber-300"],
	relationships: [HeartHandshake, "bg-rose-500/12 text-rose-700 dark:text-rose-300"],
	other: [Sprout, "bg-primary/10 text-primary"],
};

export function AreaIcon({ area }: { area: string | null }) {
	const [Icon, color] = area && Object.prototype.hasOwnProperty.call(areas, area) ? areas[area] : areas.other;
	return (
		<span className={cn("grid size-9 shrink-0 place-items-center rounded-xl", color)} aria-hidden>
			<Icon className="size-[18px]" />
		</span>
	);
}
