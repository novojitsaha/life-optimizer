import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@ui-sdk/react/collapsible";
import { ArrowUpRight, Bell, ChevronDown, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export interface Reminder {
	key: string;
	icon: LucideIcon;
	text: string;
	to: string;
	tone: "warning" | "negative" | "brand";
}

const tone = { warning: "text-warning", negative: "text-negative", brand: "text-primary" };

export function Reminders({ items }: { items: Reminder[] }) {
	if (!items.length) return null;
	const label = `${items.length} ${items.length === 1 ? "item needs" : "items need"} your attention`;
	const summary = [...new Set(items.map(({ to }) => to.split("?")[0].slice(2)))];
	return (
		<Collapsible className="rounded-xl border border-amber-600/20 bg-[#fff9ef] text-sm dark:bg-amber-400/5">
			<CollapsibleTrigger aria-label={label} className="group flex w-full items-center gap-3 rounded-xl px-4 py-3 text-left transition-colors hover:bg-amber-500/5 sm:px-5">
				<Bell className="size-[18px] shrink-0 text-amber-700 dark:text-amber-400" aria-hidden />
				<span className="font-medium">{label}</span>
				<span className="hidden truncate border-l border-amber-600/25 pl-3 text-muted-foreground capitalize sm:inline">{summary.join(" · ")}</span>
				<ChevronDown aria-hidden className="ml-auto size-4 shrink-0 transition-transform group-aria-expanded:rotate-180" />
			</CollapsibleTrigger>
			<CollapsiblePanel className="h-(--collapsible-panel-height) overflow-hidden transition-[height] duration-200 data-starting-style:h-0 data-ending-style:h-0">
				<ul className="mx-3 grid gap-x-5 border-t border-amber-600/20 py-2 lg:grid-cols-2">
					{items.map((item) => (
						<li key={item.key}>
							<a href={item.to} className="group flex items-start gap-2.5 rounded-lg p-2 transition-colors hover:bg-card/80">
								<item.icon className={cn("mt-0.5 size-4 shrink-0", tone[item.tone])} aria-hidden />
								<span className="min-w-0">{item.text}</span>
								<ArrowUpRight aria-hidden className="ml-auto size-4 shrink-0 text-muted-foreground group-hover:text-primary" />
							</a>
						</li>
					))}
				</ul>
			</CollapsiblePanel>
		</Collapsible>
	);
}
