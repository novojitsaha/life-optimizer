// Meals: the week's plan, its grocery list, the pantry and the recipe
// library. Planning and recipe writing happen in the chat; this screen shows
// the result, confirms the plan, picks the grocery store and ticks groceries.
import { Stack, router } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Pressable, View } from "react-native";
import { SUPERMARKETS, SUPERMARKET_CODES, type PlanView, type Recipe, type Supermarket } from "@life-optimizer/shared/meals";
import { confirmMealPlan, getGroceryList, getMealPlan, getMealProfile, listRecipes, updateMealProfile } from "@/lib/api";
import { addDays, shortDate, weekStart } from "@/lib/dates";
import { showError, success } from "@/lib/notify";
import { chatHref } from "@/components/links";
import { CookSessions, PlanWeek, WeekReview } from "@/components/meals/plan";
import { GroceryChecklist, type List } from "@/components/meals/groceries";
import { PantryView } from "@/components/meals/pantry";
import { RecipeList } from "@/components/meals/recipes";
import { Button, HStack, Icon, Loading, Picker, Screen, Segmented, Txt, useColors } from "@/ui";

type Tab = "plan" | "groceries" | "pantry" | "recipes";
const TABS: { value: Tab; label: string }[] = [
	{ value: "plan", label: "Plan" },
	{ value: "groceries", label: "Groceries" },
	{ value: "pantry", label: "Pantry" },
	{ value: "recipes", label: "Recipes" },
];
const STORE_OPTIONS = SUPERMARKET_CODES.map((value) => ({ value, label: SUPERMARKETS[value] }));

export default function MealsScreen() {
	const c = useColors();
	const [tab, setTab] = useState<Tab>("plan");
	const [today, setToday] = useState<string | null>(null);
	const [setup, setSetup] = useState<string[]>([]);
	const [store, setStore] = useState<Supermarket | null>(null);
	const [storeOpen, setStoreOpen] = useState(false);
	const [week, setWeek] = useState<string | null>(null);
	const [plan, setPlan] = useState<PlanView | null>(null);
	const [list, setList] = useState<List | null | undefined>(undefined);
	const [recipes, setRecipes] = useState<Recipe[] | null>(null);
	const [refreshing, setRefreshing] = useState(false);
	const [version, setVersion] = useState(0);

	useEffect(() => {
		getMealProfile().then((p) => {
			setToday(p.today);
			setWeek((w) => w ?? weekStart(p.today));
			setSetup(p.setup_missing);
			setStore(p.profile.rules.grocery_store);
		}, showError);
	}, []);

	const load = useCallback(async () => {
		if (!week) return;
		if (tab === "plan") await getMealPlan(week).then(setPlan, showError);
		if (tab === "groceries") await getGroceryList(week).then(setList, showError);
		if (tab === "recipes") await listRecipes().then(setRecipes, showError);
	}, [tab, week]);
	useEffect(() => {
		void load();
	}, [load]);

	const refresh = async () => {
		setRefreshing(true);
		await load();
		setVersion((v) => v + 1);
		setRefreshing(false);
	};

	const confirm = async () => {
		if (!week) return;
		try {
			await confirmMealPlan(week);
			success();
			setList(undefined);
			setTab("groceries");
		} catch (e) {
			showError(e);
		}
	};

	// The store is a planning rule: the next grocery list is priced there.
	const changeStore = async (next: Supermarket) => {
		setStoreOpen(false);
		if (next === store) return;
		const prev = store;
		setStore(next);
		try {
			await updateMealProfile({ rules: { grocery_store: next } });
			success();
		} catch (e) {
			setStore(prev);
			showError(e);
		}
	};

	const step = (n: number) => {
		if (!week) return;
		setPlan(null);
		setList(undefined);
		setWeek(addDays(week, n));
	};

	return (
		<>
			<Stack.Screen options={{ title: "Meals" }} />
			<Screen onRefresh={() => void refresh()} refreshing={refreshing}>
				<Segmented value={tab} options={TABS} onChange={setTab} />
				{setup.length > 0 && (
					<View style={{ backgroundColor: c.muted, borderRadius: 12, padding: 12, gap: 6 }}>
						<Txt variant="small">Meal setup isn’t finished: {setup.join(", ")}.</Txt>
						<Button title="Set up in chat" variant="ghost" small style={{ alignSelf: "flex-start", paddingHorizontal: 0 }} onPress={() => router.push(chatHref("Help me set up my meals and nutrition targets."))} />
					</View>
				)}
				{(tab === "plan" || tab === "groceries") && week && (
					<HStack>
						<Pressable onPress={() => step(-7)} accessibilityRole="button" accessibilityLabel="Previous week" hitSlop={8}>
							<Icon ios="chevron.left" android="chevron_left" color={c.primary} />
						</Pressable>
						<Txt variant="label" accessibilityLiveRegion="polite" style={{ minWidth: 120, textAlign: "center" }}>
							Week of {shortDate(week, { day: "numeric", month: "short" })}
						</Txt>
						<Pressable onPress={() => step(7)} accessibilityRole="button" accessibilityLabel="Next week" hitSlop={8}>
							<Icon ios="chevron.right" android="chevron_right" color={c.primary} />
						</Pressable>
						{today && week !== weekStart(today) && (
							<Button
								title="This week"
								variant="ghost"
								small
								onPress={() => {
									setPlan(null);
									setList(undefined);
									setWeek(weekStart(today));
								}}
							/>
						)}
						<View style={{ flex: 1 }} />
						{store && <Button title={SUPERMARKETS[store]} variant="secondary" small onPress={() => setStoreOpen(true)} />}
					</HStack>
				)}
				{tab === "plan" && week && plan?.week_start === week && <CookSessions key={`${week}|${plan.plan?.status}|${version}`} week={week} hasPlan={plan.plan?.status === "confirmed"} />}
				{tab === "plan" && (plan && today && plan.week_start === week ? <PlanWeek view={plan} today={today} onConfirm={confirm} /> : <Loading />)}
				{tab === "plan" && week && today && week <= today && plan?.plan && <WeekReview key={`${week}|${version}`} week={week} />}
				{tab === "groceries" && (list === undefined ? <Loading /> : <GroceryChecklist list={list} onChange={setList} />)}
				{tab === "pantry" && <PantryView key={version} />}
				{tab === "recipes" && (recipes ? <RecipeList recipes={recipes} onChange={setRecipes} /> : <Loading />)}
			</Screen>
			<Picker visible={storeOpen} title="Grocery store" options={STORE_OPTIONS} value={store} onPick={(v) => void changeStore(v)} onClose={() => setStoreOpen(false)} />
		</>
	);
}
