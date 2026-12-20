// One month's goals as a checklist: add a goal (Enter submits), tick it off
// (Space or click), move an open one to next month, or delete it. The parent
// owns the data; every change goes through the callbacks and is reloaded.
import { Checkbox, CheckboxIndicator } from "@ui-sdk/react/checkbox";
import { Input } from "@ui-sdk/react/input";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@ui-sdk/react/menu";
import { Check, Ellipsis, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { AREAS, type Area } from "@life-optimizer/shared/life";
import type { MonthGoal } from "@life-optimizer/shared/months";
import { buttonVariants } from "@/components/ui/button";
import { AreaIcon } from "@/components/life/area-icon";
import { Button, SelectField, inputClass, menuItemClass, popupClass } from "@/components/life/ui";
import { cn } from "@/lib/utils";

const areaOptions = AREAS.map((a) => ({ value: a, label: a[0].toUpperCase() + a.slice(1) }));

export function MonthChecklist({
	monthName,
	goals,
	canMoveOn,
	onAdd,
	onToggle,
	onMoveOn,
	onDelete,
}: {
	/** "December", used in labels. */
	monthName: string;
	goals: MonthGoal[];
	/** Show "Move to next month" for open goals. */
	canMoveOn: boolean;
	onAdd: (title: string, area: Area) => Promise<unknown>;
	onToggle: (goal: MonthGoal, done: boolean) => void;
	onMoveOn: (goal: MonthGoal) => void;
	onDelete: (goal: MonthGoal) => void;
}) {
	const [title, setTitle] = useState("");
	const [area, setArea] = useState<Area>("other");
	const [busy, setBusy] = useState(false);
	const done = goals.filter((g) => g.done_at).length;

	const submit = async () => {
		const t = title.trim();
		if (!t) return;
		setBusy(true);
		try {
			await onAdd(t, area);
			setTitle("");
		} finally {
			setBusy(false);
		}
	};

	return (
		<div className="grid gap-3">
			{goals.length > 0 ? (
				<ul className="grid gap-1" aria-label={`${monthName} goals, ${done} of ${goals.length} done`}>
					{goals.map((g) => (
						<li key={g.id} className="group flex items-center gap-3 rounded-lg px-1.5 py-1.5 hover:bg-muted/50">
							<label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-sm">
								<Checkbox
									checked={!!g.done_at}
									onCheckedChange={(c) => onToggle(g, !!c)}
									className="flex size-5 shrink-0 items-center justify-center rounded-md border border-input outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 data-checked:border-primary data-checked:bg-primary data-checked:text-primary-foreground"
								>
									<CheckboxIndicator>
										<Check className="size-3.5" aria-hidden="true" />
									</CheckboxIndicator>
								</Checkbox>
								<span className={cn("min-w-0 flex-1 transition-colors", g.done_at && "text-muted-foreground line-through")}>{g.title}</span>
							</label>
							<span className="hidden text-xs text-muted-foreground capitalize sm:inline">{g.area}</span>
							<Menu>
								<MenuTrigger aria-label={`Actions for ${g.title}`} className={cn(buttonVariants({ variant: "ghost", size: "icon-sm" }), "text-muted-foreground")}>
									<Ellipsis />
								</MenuTrigger>
								<MenuContent align="end" sideOffset={4} className={popupClass}>
									{canMoveOn && !g.done_at && (
										<MenuItem className={menuItemClass} onClick={() => onMoveOn(g)}>
											Move to next month
										</MenuItem>
									)}
									<MenuItem className={cn(menuItemClass, "text-destructive")} data-agent-confirm="Deletes this monthly goal" onClick={() => onDelete(g)}>
										<Trash2 /> Delete
									</MenuItem>
								</MenuContent>
							</Menu>
						</li>
					))}
				</ul>
			) : (
				<p className="rounded-lg border border-dashed px-3 py-6 text-center text-sm text-muted-foreground">No goals for {monthName} yet. Add two or three things you want to get done.</p>
			)}
			<form
				className="flex flex-wrap items-center gap-2"
				onSubmit={(e) => {
					e.preventDefault();
					void submit();
				}}
			>
				<AreaIcon area={area} />
				<Input aria-label={`New goal for ${monthName}`} value={title} onChange={(e) => setTitle(e.currentTarget.value)} placeholder="Run a 10K, read two books…" maxLength={160} className={cn(inputClass, "h-9 min-w-40 flex-[1_1_10rem]")} />
				<div>
					<SelectField label="Area" inline value={area} onChange={(v) => setArea(v ?? "other")} options={areaOptions} />
				</div>
				<Button type="submit" disabled={!title.trim() || busy} className="h-9">
					<Plus /> Add
				</Button>
			</form>
		</div>
	);
}
