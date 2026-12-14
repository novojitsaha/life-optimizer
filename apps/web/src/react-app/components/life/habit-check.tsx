// The control that ticks a habit for one day: a toggle for build habits, a
// Clean / Slipped choice for avoid habits, a counter for count habits, and a
// menu to excuse the day or clear it.
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@ui-sdk/react/menu";
import { NumberInput, NumberInputControl, NumberInputDecrement, NumberInputGroup, NumberInputIncrement } from "@ui-sdk/react/number-input";
import { Toggle, ToggleGroup, ToggleIcon } from "@ui-sdk/react/toggle";
import { Check, Ellipsis, Flame, Minus, Plus, X } from "lucide-react";
import type { DayState, HabitLogStatus, HabitWithStats } from "@life-optimizer/shared/life";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { menuItemClass, popupClass } from "./ui";

export type HabitChange = { status: HabitLogStatus; count?: number } | null;

const toggleClass =
	"inline-flex h-8 items-center gap-1.5 rounded-lg border border-border px-2.5 text-[13px] font-medium outline-none transition-colors hover:border-primary/40 hover:bg-primary/5 focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50 [&_svg]:size-4";

export function streakText(h: HabitWithStats): string {
	const n = h.stats.current_streak;
	return `${n} ${h.stats.streak_unit}${n === 1 ? "" : "s"}`;
}

export function HabitCheck({ habit, state, count, onChange, disabled }: { habit: HabitWithStats; state: DayState; count: number; onChange: (c: HabitChange) => void; disabled?: boolean }) {
	const name = habit.name;
	let control;
	if (habit.kind === "avoid") {
		const value = state === "done" ? ["done"] : state === "missed" ? ["missed"] : [];
		control = (
			<ToggleGroup aria-label={`${name} today`} value={value} disabled={disabled} onValueChange={(v) => onChange(v[0] ? { status: v[0] as HabitLogStatus } : null)} className="inline-flex gap-1">
				<Toggle value="done" className={cn(toggleClass, "data-pressed:border-emerald-600/40 data-pressed:bg-emerald-500/15 data-pressed:text-emerald-700 dark:data-pressed:text-emerald-300")}>
					<ToggleIcon>
						<Check />
					</ToggleIcon>
					Clean
				</Toggle>
				<Toggle value="missed" className={cn(toggleClass, "data-pressed:border-destructive/40 data-pressed:bg-destructive/10 data-pressed:text-destructive")}>
					<ToggleIcon>
						<X />
					</ToggleIcon>
					Slipped
				</Toggle>
			</ToggleGroup>
		);
	} else if (habit.target_count > 1) {
		control = (
			<NumberInput
				value={count}
				min={0}
				max={999}
				disabled={disabled}
				onValueChange={(v, details) => {
					if (details.reason === "input-change") return;
					const n = v ?? 0;
					onChange(n > 0 ? { status: "done", count: n } : null);
				}}
			>
				<NumberInputGroup className={cn("inline-flex h-8 items-center rounded-lg border border-border", state === "done" && "border-emerald-600/40 bg-emerald-500/10")}>
					<NumberInputDecrement aria-label={`One less for ${name}`} className="flex h-full w-8 items-center justify-center rounded-l-lg outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50">
						<Minus className="size-3.5" />
					</NumberInputDecrement>
					<NumberInputControl aria-label={`${name} count`} className="h-full w-9 bg-transparent text-center text-sm tabular-nums outline-none" />
					<NumberInputIncrement aria-label={`One more for ${name}`} className="flex h-full w-8 items-center justify-center rounded-r-lg outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50">
						<Plus className="size-3.5" />
					</NumberInputIncrement>
				</NumberInputGroup>
			</NumberInput>
		);
	} else {
		control = (
			<Toggle
				aria-label={`${name} done`}
				pressed={state === "done"}
				disabled={disabled}
				onPressedChange={(p) => onChange(p ? { status: "done" } : null)}
				className={cn(toggleClass, "data-pressed:border-emerald-600/40 data-pressed:bg-emerald-500/15 data-pressed:text-emerald-700 dark:data-pressed:text-emerald-300")}
			>
				<ToggleIcon>
					<Check />
				</ToggleIcon>
				Done
			</Toggle>
		);
	}
	return (
		<div className="flex items-center gap-1">
			{control}
			<Menu
				onAction={(v) => {
					if (v === "clear") onChange(null);
					else onChange({ status: v as HabitLogStatus, count: 0 });
				}}
			>
				<MenuTrigger aria-label={`More for ${name}`} disabled={disabled} className={buttonVariants({ variant: "ghost", size: "icon-sm" })}>
					<Ellipsis />
				</MenuTrigger>
				<MenuContent side="bottom" align="end" sideOffset={4} className={popupClass}>
					<MenuItem value="skipped" className={menuItemClass}>
						Excuse this day
					</MenuItem>
					{habit.kind === "build" && (
						<MenuItem value="missed" className={menuItemClass}>
							Mark missed
						</MenuItem>
					)}
					<MenuItem value="clear" className={menuItemClass}>
						Clear
					</MenuItem>
				</MenuContent>
			</Menu>
		</div>
	);
}

export function StreakBadge({ habit }: { habit: HabitWithStats }) {
	const n = habit.stats.current_streak;
	return (
		<span className={cn("inline-flex items-center gap-1 text-xs tabular-nums", n > 0 ? "text-orange-600 dark:text-orange-400" : "text-muted-foreground")} title={`Best: ${habit.stats.best_streak} ${habit.stats.streak_unit}s`}>
			<Flame className="size-3.5" aria-hidden="true" />
			{streakText(habit)}
		</span>
	);
}

const DOT: Record<DayState, string> = {
	done: "bg-emerald-500",
	partial: "bg-emerald-500/40",
	missed: "bg-destructive/70",
	unlogged: "bg-orange-500/25",
	skipped: "bg-muted-foreground/30",
	open: "bg-transparent ring-1 ring-inset ring-border",
	not_due: "bg-muted",
};

const STATE_WORD: Record<DayState, string> = {
	done: "done",
	partial: "partly done",
	missed: "missed",
	unlogged: "not ticked",
	skipped: "excused",
	open: "open",
	not_due: "not due",
};

/** The last 7 days as small squares (decorative; the words are in the title for pointer users and in a visually hidden list). */
export function WeekStrip({ habit }: { habit: HabitWithStats }) {
	const days = habit.stats.last_7;
	const word = (s: DayState) => (habit.kind === "avoid" && s === "missed" ? "slipped" : habit.kind === "avoid" && s === "done" ? "clean" : STATE_WORD[s]);
	return (
		<div className="flex items-center gap-1">
			<ul className="sr-only">
				{days.map((d) => (
					<li key={d.date}>
						{d.date}: {word(d.state)}
					</li>
				))}
			</ul>
			{days.map((d) => (
				<span key={d.date} aria-hidden="true" title={`${d.date}: ${word(d.state)}`} className={cn("size-3.5 rounded-[4px]", DOT[d.state])} />
			))}
		</div>
	);
}
