// Budgets: a monthly budget per category and overall, compared with a month
// (or all time), plus a month-by-month look back.
import { Stack, router } from "expo-router";
import { useMemo, useState } from "react";
import { Pressable, TextInput, View } from "react-native";
import { CATEGORIES, isSpendingCategory } from "@life-optimizer/shared/categories";
import { getBudgets, getDashboard, setBudget } from "@/lib/api";
import { monthLabel, money } from "@/lib/format";
import { showError, success } from "@/lib/notify";
import { useLoad } from "@/lib/use-load";
import { transactionsHref } from "@/components/links";
import { HeaderButton } from "@/components/nav";
import { Badge, Card, Divider, Dot, HStack, Loaded, Picker, ProgressBar, Screen, Txt, VStack, useColors } from "@/ui";
import { Donut } from "@/ui/charts";
import { categoryColor } from "@/ui/theme";
import { useOnChange } from "@/lib/use-on-change";

function StatusBadge({ over, diff, currency }: { over: boolean; diff: number; currency: string }) {
	return over ? <Badge tone="negative">Over by {money(-diff, currency)}</Badge> : <Badge tone="positive">{money(diff, currency)} left</Badge>;
}

function BudgetInput({ value, onSave }: { value: number | null; onSave: (v: string) => void }) {
	const c = useColors();
	const [text, setText] = useState(value === null ? "" : String(value));
	useOnChange([value], () => setText(value === null ? "" : String(value)));
	return (
		<TextInput
			keyboardType="decimal-pad"
			placeholder="No budget"
			placeholderTextColor={c.mutedForeground}
			value={text}
			onChangeText={setText}
			onEndEditing={() => text !== (value === null ? "" : String(value)) && onSave(text)}
			returnKeyType="done"
			style={{ width: 96, borderWidth: 1, borderColor: c.border, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 6, color: c.foreground, backgroundColor: c.card, textAlign: "right" }}
		/>
	);
}

export default function BudgetsScreen() {
	const c = useColors();
	const [selected, setSelected] = useState<string | null>(null);
	const [picking, setPicking] = useState(false);
	const overview = useLoad(() => getBudgets(), []);
	const month = useLoad(() => getDashboard(selected), [selected]);
	const reload = () => {
		void overview.reload();
		void month.reload();
	};
	const save = async (category: string, value: string) => {
		const amount = value.trim() === "" ? null : Number(value.replace(",", "."));
		if (amount !== null && !(amount > 0)) return showError(new Error("Enter a positive amount, or leave it empty for no budget."));
		try {
			await setBudget(category, amount);
			success();
			reload();
		} catch (e) {
			showError(e);
		}
	};
	const rows = useMemo(() => {
		if (!overview.data || !month.data) return [];
		const spent = new Map(month.data.by_category.map((x) => [x.category as string, x.amount]));
		return CATEGORIES.filter(isSpendingCategory)
			.map((cat) => ({ category: cat, spent: spent.get(cat) ?? 0, budget: overview.data!.budgets[cat] ?? null }))
			.sort((a, b) => b.spent - a.spent);
	}, [overview.data, month.data]);

	return (
		<>
			<Stack.Screen options={{ title: "Budgets", headerRight: () => (month.data ? <HeaderButton ios="calendar" android="calendar_month" label="Choose month" onPress={() => setPicking(true)} /> : null) }} />
			<Screen
				onRefresh={() => {
					void overview.refresh();
					void month.refresh();
				}}
				refreshing={overview.refreshing}
			>
				<Txt variant="small" muted>
					Set a monthly budget per category and see how each completed month went.
				</Txt>
				<Loaded load={overview}>
					{(ov) => (
						<Loaded load={month}>
							{(m) => {
								const cur = ov.currency;
								const total = ov.budgets["*"] ?? null;
								const used = total ? m.kpis.spent / total : 0;
								const over = total !== null && m.kpis.spent > total;
								const budgeted = rows.filter((r) => r.budget !== null);
								return (
									<VStack>
										<Card style={{ gap: 10, alignItems: "center" }}>
											<Txt variant="heading">Overall · {monthLabel(m.period)}</Txt>
											{total ? (
												<Donut parts={[{ value: Math.min(used, 1), color: over ? c.negative : c.positive }, { value: Math.max(0, 1 - used), color: "transparent" }]} center={`${Math.round(used * 100)}%`} sub={`of ${money(total, cur)}`} size={160} thickness={20} />
											) : (
												<Txt variant="small" muted style={{ paddingVertical: 20 }}>
													No overall budget yet.
												</Txt>
											)}
											<HStack>
												<Txt variant="small">Spent {money(m.kpis.spent, cur)}</Txt>
												{total !== null && <StatusBadge over={over} diff={total - m.kpis.spent} currency={cur} />}
											</HStack>
											<HStack>
												<Txt variant="small" muted>
													Monthly budget
												</Txt>
												<BudgetInput value={total} onSave={(v) => void save("*", v)} />
											</HStack>
										</Card>

										<Card style={{ gap: 6 }}>
											<Txt variant="heading">{monthLabel(m.period)} per category</Txt>
											<Txt variant="caption" muted>
												{budgeted.length ? `${budgeted.filter((r) => r.budget !== null && r.spent > r.budget).length} of ${budgeted.length} budgeted categories over` : "No category budgets yet: type an amount to add one."}
												{m.period === "all" && " · For “All time”, budgets are compared with the total over all months."}
											</Txt>
											{rows.map((r, i) => (
												<View key={r.category} style={{ gap: 6, paddingVertical: 6 }}>
													{i > 0 && <Divider />}
													<HStack>
														<Pressable style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 6 }} onPress={() => router.push(transactionsHref({ category: r.category, month: m.period === "all" ? undefined : m.period }))}>
															<Dot color={categoryColor(r.category, c.dark)} />
															<View style={{ flex: 1 }}>
																<Txt variant="label" numberOfLines={1}>
																	{r.category}
																</Txt>
																<Txt variant="caption" muted>
																	{money(r.spent, cur)} spent
																</Txt>
															</View>
														</Pressable>
														<BudgetInput value={r.budget} onSave={(v) => void save(r.category, v)} />
													</HStack>
													{r.budget !== null && (
														<HStack>
															<View style={{ flex: 1 }}>
																<ProgressBar value={r.spent / r.budget} color={r.spent > r.budget ? c.negative : r.spent / r.budget > 0.9 ? c.warning : c.positive} />
															</View>
															<StatusBadge over={r.spent > r.budget} diff={r.budget - r.spent} currency={cur} />
														</HStack>
													)}
												</View>
											))}
										</Card>

										<Card style={{ gap: 4 }}>
											<Txt variant="heading">Month by month</Txt>
											<Txt variant="caption" muted>
												Spending against the overall budget and category budgets
											</Txt>
											{ov.months.map((mo) => {
												const overCats = mo.categories.filter((x) => x.over);
												return (
													<Pressable key={mo.month} onPress={() => setSelected(mo.month)} style={{ paddingVertical: 8, gap: 4 }}>
														<HStack>
															<Txt variant="label" style={{ flex: 1 }}>
																{monthLabel(mo.month)}
															</Txt>
															<Txt variant="label">{money(mo.total.spent, cur)}</Txt>
														</HStack>
														<HStack wrap>
															{mo.total.budget !== null && <StatusBadge over={!!mo.total.over} diff={mo.total.diff ?? 0} currency={cur} />}
															<Txt variant="caption" muted>
																{mo.categories.length ? (overCats.length ? `${overCats.length} of ${mo.categories.length} categories over` : "All categories within budget") : "No category budgets"}
															</Txt>
														</HStack>
													</Pressable>
												);
											})}
										</Card>
									</VStack>
								);
							}}
						</Loaded>
					)}
				</Loaded>
			</Screen>
			{month.data && (
				<Picker
					visible={picking}
					title="Month"
					options={[{ value: "all", label: "All time" }, ...[...month.data.months].reverse().map((x) => ({ value: x, label: monthLabel(x) }))]}
					value={month.data.period}
					onPick={setSelected}
					onClose={() => setPicking(false)}
				/>
			)}
		</>
	);
}
