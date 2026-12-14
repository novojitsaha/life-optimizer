import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import type { DayOverviewResponse, GoalWithProgress } from "@life-optimizer/shared/life";
import { nextEvent, toWall } from "@/lib/dates";
import { needsCheckIn } from "@/lib/habits";
import { href } from "@/router";

/** Prefer time-sensitive commitments, then an action that helps a lagging goal. */
export function NextStep({ day, goals, now }: { day: DayOverviewResponse; goals: GoalWithProgress[]; now: number }) {
	const event = nextEvent(day.events, now);
	const behind = goals.filter((g) => g.progress.pace === "behind");
	const pending = day.habits.filter(needsCheckIn);
	const linked = pending.find((h) => behind.some((g) => g.id === h.goal_id));
	const style = "inline-flex max-w-full items-center gap-1 rounded text-sm underline-offset-4 hover:underline [&_svg]:size-4 [&_svg]:shrink-0";
	if (event && (!linked || Date.parse(event.start) <= now + 3_600_000)) {
		const when = Date.parse(event.start) <= now ? "Now" : "Next at " + toWall(event.start, day.timezone).slice(11);
		return (
			<a className={style} href={href("/calendar", { date: day.today, view: "day" })}>
				<span className="truncate">{when} · <strong className="font-semibold">{event.title}</strong></span>
				<ArrowUpRight aria-hidden />
			</a>
		);
	}

	const habit = linked ?? pending.find((h) => h.stats.today_count > 0) ?? pending[0];
	if (habit) {
		const jump = () => {
			const row = document.getElementById("daily-" + habit.id);
			row?.scrollIntoView({ block: "center" });
			const control = row?.querySelector("input") ?? row?.querySelector("button");
			control?.focus({ preventScroll: true });
		};
		return (
			<button className={style} onClick={jump}>
				<span className="truncate">Check in · <strong className="font-semibold">{habit.name}</strong></span>
				<ArrowDownRight aria-hidden />
			</button>
		);
	}
	if (behind.length) {
		return (
			<a className={style} href={href("/goals", { goal: behind[0].id })}>
				<span className="truncate">Review goal · <strong className="font-semibold">{behind[0].title}</strong></span>
				<ArrowUpRight aria-hidden />
			</a>
		);
	}
	return <span className="text-sm">{day.habits.some((h) => h.stats.due_today) ? "No more habit check-ins today." : "No habits due today."}</span>;
}
