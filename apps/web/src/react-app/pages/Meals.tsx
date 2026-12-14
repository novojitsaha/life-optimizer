// Meals: the week's plan, its grocery list, the pantry and the recipe library. Planning
// and recipe writing happen in the chat; this page shows the result and lets
// the user confirm the plan and tick off groceries.
import { SegmentedControl, SegmentedControlIndicator, SegmentedControlItem } from "@ui-sdk/react/segmented-control";
import { ChevronLeft, ChevronRight, MessageSquare } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { SUPERMARKETS, SUPERMARKET_CODES, type GroceryItem, type GroceryList, type PlanView, type Recipe, type Supermarket } from "@life-optimizer/shared/meals";
import { confirmMealPlan, getGroceryList, getMealPlan, getMealProfile, listRecipes, updateMealProfile } from "@/api";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader } from "@/components/page-header";
import { Button, SelectField, segmentedClass, segmentedIndicatorClass, segmentedItemClass } from "@/components/life/ui";
import { CookSessions } from "@/components/meals/cook-sessions";
import { GroceryChecklist } from "@/components/meals/grocery-checklist";
import { PantryView } from "@/components/meals/pantry-view";
import { PlanWeek } from "@/components/meals/plan-week";
import { RecipeList } from "@/components/meals/recipe-list";
import { WeekReview } from "@/components/meals/week-review";
import { addDays, shortDate, weekStart } from "@/lib/dates";
import { href, navigate } from "@/router";

type Tab = "plan" | "groceries" | "pantry" | "recipes";
type List = (GroceryList & { items: GroceryItem[] }) | null;

const STORE_OPTIONS = SUPERMARKET_CODES.map((value) => ({ value, label: SUPERMARKETS[value] }));

export function Meals({ params }: { params: URLSearchParams }) {
	const tab = (["plan", "groceries", "pantry", "recipes"].includes(params.get("tab") ?? "") ? params.get("tab") : "plan") as Tab;
	const [today, setToday] = useState<string | null>(null);
	const [setup, setSetup] = useState<string[]>([]);
	const [store, setStore] = useState<Supermarket | null>(null);
	const [savingStore, setSavingStore] = useState(false);
	const week = params.get("week") ?? (today ? weekStart(today) : null);
	const [plan, setPlan] = useState<PlanView | null>(null);
	const [list, setList] = useState<List | undefined>(undefined);
	const [recipes, setRecipes] = useState<Recipe[] | null>(null);
	const [confirming, setConfirming] = useState(false);
	const go = (p: Record<string, string | null>) => navigate("/meals", { tab, week: params.get("week"), ...p }, true);

	useEffect(() => {
		getMealProfile().then((p) => {
			setToday(p.today);
			setSetup(p.setup_missing);
			setStore(p.profile.rules.grocery_store);
		}, (e: Error) => toast.error(e.message));
	}, []);
	const load = useCallback(() => {
		if (!week) return;
		if (tab === "plan") getMealPlan(week).then(setPlan, (e: Error) => toast.error(e.message));
		if (tab === "groceries") getGroceryList(week).then(setList, (e: Error) => toast.error(e.message));
		if (tab === "recipes") listRecipes().then(setRecipes, (e: Error) => toast.error(e.message));
	}, [tab, week]);
	useEffect(load, [load]);

	const confirm = async () => {
		if (!week) return;
		setConfirming(true);
		try {
			await confirmMealPlan(week);
			toast.success("Plan confirmed; grocery list ready");
			go({ tab: "groceries" });
		} catch (e) {
			toast.error((e as Error).message);
		} finally {
			setConfirming(false);
		}
	};

	// The store is a planning rule: the next grocery list (and Saturday's
	// lookup) is priced there. The page owns the value; revert on failure.
	const changeStore = async (next: Supermarket | null) => {
		if (!next || next === store) return;
		const prev = store;
		setStore(next);
		setSavingStore(true);
		try {
			await updateMealProfile({ rules: { grocery_store: next } });
			const listed = plan?.plan?.status === "confirmed" || !!list;
			toast.success(`Grocery store set to ${SUPERMARKETS[next]}`, { description: listed ? "Refresh the grocery list on the Plan tab to price it there." : "The grocery list is priced there when you confirm the plan." });
		} catch (e) {
			setStore(prev);
			toast.error((e as Error).message);
		} finally {
			setSavingStore(false);
		}
	};

	return (
		<div className="stagger space-y-4 md:space-y-5">
			<PageHeader title="Meals" description="Your week of meals, the grocery list for it, and your recipes. Plan and change meals by talking to the assistant." className="animate-none">
				<SegmentedControl aria-label="Meals view" value={tab} onValueChange={(v) => v && go({ tab: v as string })} className={segmentedClass}>
					<SegmentedControlIndicator className={segmentedIndicatorClass} />
					<SegmentedControlItem value="plan" className={segmentedItemClass}>
						Plan
					</SegmentedControlItem>
					<SegmentedControlItem value="groceries" className={segmentedItemClass}>
						Groceries
					</SegmentedControlItem>
					<SegmentedControlItem value="pantry" className={segmentedItemClass}>
						Pantry
					</SegmentedControlItem>
					<SegmentedControlItem value="recipes" className={segmentedItemClass}>
						Recipes
					</SegmentedControlItem>
				</SegmentedControl>
			</PageHeader>
			{setup.length > 0 && (
				<p className="flex flex-wrap items-center gap-2 rounded-lg border bg-muted/40 p-3 text-sm">
					Meal setup isn't finished: {setup.join(", ")}.
					<a href={href("/chat", { q: "Help me set up my meals and nutrition targets." })} className="inline-flex items-center gap-1 font-medium text-primary hover:underline">
						<MessageSquare className="size-4" /> Set up in chat
					</a>
				</p>
			)}
			{(tab === "plan" || tab === "groceries") && week && (
				<div className="flex flex-wrap items-center gap-2">
					<Button variant="outline" size="icon" aria-label="Previous week" onClick={() => go({ week: addDays(week, -7) })}>
						<ChevronLeft />
					</Button>
					<span className="min-w-44 text-center text-sm font-medium" aria-live="polite">
						Week of {shortDate(week, { day: "numeric", month: "short" })}
					</span>
					<Button variant="outline" size="icon" aria-label="Next week" onClick={() => go({ week: addDays(week, 7) })}>
						<ChevronRight />
					</Button>
					{today && week !== weekStart(today) && (
						<Button variant="ghost" size="sm" onClick={() => go({ week: null })}>
							This week
						</Button>
					)}
					{store && (
						<div className="ml-auto">
							<SelectField inline label="Grocery store" value={store} onChange={changeStore} options={STORE_OPTIONS} disabled={savingStore} />
						</div>
					)}
				</div>
			)}
			{tab === "plan" && week && plan?.week_start === week && <CookSessions key={`${week}|${plan.plan?.status}`} week={week} hasPlan={plan.plan?.status === "confirmed"} />}
			{tab === "plan" && (plan && today && plan.week_start === week ? <PlanWeek view={plan} today={today} onConfirm={confirm} confirming={confirming} /> : <Skeleton className="h-64" />)}
			{tab === "plan" && week && today && week <= today && plan?.plan && <WeekReview key={week} week={week} />}
			{tab === "groceries" && (list === undefined ? <Skeleton className="h-64" /> : <GroceryChecklist list={list} onChange={setList} />)}
			{tab === "pantry" && <PantryView />}
			{tab === "recipes" && (recipes ? <RecipeList recipes={recipes} /> : <Skeleton className="h-64" />)}
		</div>
	);
}
