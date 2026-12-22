// One month's or week's goals as a checklist: add a goal (Enter submits), tick
// it off (Space or click), move an open one to the next period, or delete it.
// The parent owns the data; every change goes through the callbacks and is reloaded.
import { Checkbox, CheckboxIndicator } from "@ui-sdk/react/checkbox";
import { Input } from "@ui-sdk/react/input";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@ui-sdk/react/menu";
import { Check, Ellipsis, Plus, Trash2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import { AREAS, type Area } from "@life-optimizer/shared/life";
import { buttonVariants } from "@/components/ui/button";
import { AreaIcon } from "@/components/life/area-icon";
import { Button, SelectField, inputClass, menuItemClass, popupClass } from "@/components/life/ui";
import { cn } from "@/lib/utils";

const areaOptions = AREAS.map((a) => ({ value: a, label: a[0].toUpperCase() + a.slice(1) }));

export interface ChecklistGoal {
	id: string;
	title: string;
	area: Area;
	done_at: string | null;
}

/** A goal's checkbox with its title as the label. */
export function GoalTick({ goal, onToggle }: { goal: Pick<ChecklistGoal, "title" | "done_at">; onToggle: (done: boolean) => void }) {
	return (
		<label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-sm">
			<Checkbox
				checked={!!goal.done_at}
				onCheckedChange={(c) => onToggle(!!c)}
				className="flex size-5 shrink-0 items-center justify-center rounded-md border border-input outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 data-checked:border-primary data-checked:bg-primary data-checked:text-primary-foreground"
			>
				<CheckboxIndicator>
					<Check className="size-3.5" aria-hidden="true" />
				</CheckboxIndicator>
			</Checkbox>
			<span className={cn("min-w-0 flex-1 wrap-anywhere transition-colors", goal.done_at && "text-muted-foreground line-through")}>{goal.title}</span>
		</label>
	);
}

export function GoalChecklist<G extends ChecklistGoal>({
	period,
	goals,
	moveOnLabel,
	placeholder,
	emptyText,
	detail,
	addFields,
	onAdd,
	onToggle,
	onMoveOn,
	onDelete,
}: {
	/** "December" or "this week", used in labels. */
	period: string;
	goals: G[];
	/** Menu text for moving an open goal on, e.g. "Move to next month". */
	moveOnLabel: string;
	placeholder: string;
	emptyText: string;
	/** Shown after a goal's title. */
	detail?: (goal: G) => ReactNode;
	/** Extra fields in the add form, after the area. */
	addFields?: ReactNode;
	onAdd: (title: string, area: Area) => Promise<unknown>;
	onToggle: (goal: G, done: boolean) => void;
	onMoveOn: (goal: G) => void;
	onDelete: (goal: G) => void;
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
		} catch {
			// The parent reports the error; keep the title so it can be tried again.
		} finally {
			setBusy(false);
		}
	};

	return (
		<div className="grid gap-3">
			{goals.length > 0 ? (
				<ul className="grid gap-1" aria-label={`Goals for ${period}, ${done} of ${goals.length} done`}>
					{goals.map((g) => (
						<li key={g.id} className="group flex items-center gap-3 rounded-lg px-1.5 py-1.5 hover:bg-muted/50">
							<GoalTick goal={g} onToggle={(d) => onToggle(g, d)} />
							{detail?.(g)}
							<span className="hidden text-xs text-muted-foreground capitalize sm:inline">{g.area}</span>
							<Menu>
								<MenuTrigger aria-label={`Actions for ${g.title}`} className={cn(buttonVariants({ variant: "ghost", size: "icon-sm" }), "text-muted-foreground")}>
									<Ellipsis />
								</MenuTrigger>
								<MenuContent align="end" sideOffset={4} className={popupClass}>
									{!g.done_at && (
										<MenuItem className={menuItemClass} onSelect={() => onMoveOn(g)}>
											{moveOnLabel}
										</MenuItem>
									)}
									<MenuItem className={cn(menuItemClass, "text-destructive")} data-agent-confirm="Deletes this goal" onSelect={() => onDelete(g)}>
										<Trash2 /> Delete
									</MenuItem>
								</MenuContent>
							</Menu>
						</li>
					))}
				</ul>
			) : (
				<p className="rounded-lg border border-dashed px-3 py-6 text-center text-sm text-muted-foreground">{emptyText}</p>
			)}
			<form
				className="flex flex-wrap items-center gap-2"
				onSubmit={(e) => {
					e.preventDefault();
					void submit();
				}}
			>
				<AreaIcon area={area} />
				<Input aria-label={`New goal for ${period}`} value={title} onChange={(e) => setTitle(e.currentTarget.value)} placeholder={placeholder} maxLength={160} className={cn(inputClass, "h-9 min-w-40 flex-[1_1_10rem]")} />
				<div>
					<SelectField label="Area" inline value={area} onChange={(v) => setArea(v ?? "other")} options={areaOptions} />
				</div>
				{addFields}
				<Button type="submit" disabled={!title.trim() || busy} className="h-9">
					<Plus /> Add
				</Button>
			</form>
		</div>
	);
}
