// Dashboard: spending, income and net for a month or all time, the AI
// summary, categories, trends, top merchants and flagged charges.
import { Stack, router } from "expo-router";
import { useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import type { Dashboard, DashboardKpis } from "@life-optimizer/shared/api";
import { GROUPS } from "@life-optimizer/shared/categories";
import { getDashboard, getDigest } from "@/lib/api";
import { formatDate, monthLabel, money, percent } from "@/lib/format";
import { useLoad } from "@/lib/use-load";
import { chatHref, merchantHref, transactionsHref } from "@/components/links";
import { FLAG_LABELS } from "@/components/money";
import { HeaderButton } from "@/components/nav";
import { Badge, BarChart, Button, Card, Divider, Dot, Empty, HStack, ListRow, Loaded, Picker, Screen, Segmented, Stat, Txt, VStack, useColors } from "@/ui";
import { Donut } from "@/ui/charts";
import { Markdown } from "@/ui/markdown";
import { categoryColor, groupColor } from "@/ui/theme";

const change = (now: number, before: number | undefined) => (before === undefined || before === 0 ? null : (now - before) / Math.abs(before));
const changeText = (v: number | null) => (v === null ? undefined : Math.abs(v) < 0.005 ? "0% vs last month" : `${v > 0 ? "+" : ""}${(v * 100).toFixed(0)}% vs last month`);

function prevMonth(m: string) {
	const [y, mo] = m.split("-").map(Number);
	const d = new Date(Date.UTC(y, mo - 2, 1));
	return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

export default function DashboardScreen() {
	const [period, setPeriod] = useState<string | null>(null);
	const [picking, setPicking] = useState(false);
	const load = useLoad(() => getDashboard(period), [period]);
	const d = load.data;

	return (
		<>
			<Stack.Screen options={{ title: d ? monthLabel(d.period) : "Money", headerRight: () => (d?.months.length ? <HeaderButton ios="calendar" android="calendar_month" label="Choose period" onPress={() => setPicking(true)} /> : null) }} />
			<Screen onRefresh={load.refresh} refreshing={load.refreshing}>
				<Card style={{ padding: 0 }}>
					<ListRow title="Transactions" onPress={() => router.push("/money/transactions")} />
					<Divider />
					<ListRow title="Subscriptions" onPress={() => router.push("/money/subscriptions")} />
					<Divider />
					<ListRow title="Budgets" onPress={() => router.push("/money/budgets")} />
					<Divider />
					<ListRow title="Statements" onPress={() => router.push("/money/statements")} />
				</Card>
				<Loaded load={load}>
					{(data) =>
						!data.months.length ? (
							<Empty title="No transactions yet" body="Upload a bank statement and your spending shows up here, sorted into categories." action={<Button title="Upload statements" onPress={() => router.push("/money/statements")} />} />
						) : (
							<DashboardBody data={data} />
						)
					}
				</Loaded>
			</Screen>
			{d && (
				<Picker
					visible={picking}
					title="Period"
					options={[{ value: "all", label: "All time" }, ...[...d.months].reverse().map((m) => ({ value: m, label: monthLabel(m) }))]}
					value={d.period}
					onPick={setPeriod}
					onClose={() => setPicking(false)}
				/>
			)}
		</>
	);
}

function DashboardBody({ data }: { data: Dashboard }) {
	const c = useColors();
	const cur = data.currency;
	const isMonth = data.period !== "all";
	const tx = (extra: Record<string, string>) => router.push(transactionsHref({ ...(isMonth ? { month: data.period } : {}), ...extra }));
	return (
		<VStack>
			<Txt variant="caption" muted>
				Transfers between your own accounts and to friends are left out of spending and income.
			</Txt>
			<Kpis kpis={data.kpis} previous={data.previous} currency={cur} />
			{isMonth && <AiSummary month={data.period} />}
			<CategoryCard data={data} onSelect={(cat) => tx({ category: cat })} />
			<TrendCard data={data} />
			<Card style={{ gap: 10 }}>
				<Txt variant="heading">Income vs spending</Txt>
				<Txt variant="caption" muted>
					Per month, transfers excluded
				</Txt>
				<BarChart data={data.trend.slice(-6).map((m) => ({ label: monthLabel(m.month, "short"), value: m.income, value2: m.spent }))} color={c.dark ? "#9085e9" : "#6250d6"} color2={c.dark ? "#8f8f97" : "#8a8984"} />
				<HStack gap={14}>
					<HStack gap={4}>
						<Dot color={c.dark ? "#9085e9" : "#6250d6"} />
						<Txt variant="caption" muted>
							Income
						</Txt>
					</HStack>
					<HStack gap={4}>
						<Dot color={c.dark ? "#8f8f97" : "#8a8984"} />
						<Txt variant="caption" muted>
							Spending
						</Txt>
					</HStack>
				</HStack>
			</Card>
			{isMonth && <ChangeCard data={data} />}
			<Card style={{ gap: 4, paddingHorizontal: 0 }}>
				<Txt variant="heading" style={{ paddingHorizontal: 14 }}>
					Top merchants
				</Txt>
				{data.top_merchants.length === 0 ? (
					<Txt variant="small" muted style={{ padding: 14 }}>
						No spending in this period.
					</Txt>
				) : (
					data.top_merchants.map((m) => (
						<ListRow
							key={m.merchant_key}
							left={<Dot color={categoryColor(m.category, c.dark)} />}
							title={m.merchant}
							subtitle={`${m.count} payments · ${m.category}`}
							right={<Txt variant="label">{money(m.amount, cur)}</Txt>}
							onPress={() => router.push(merchantHref(m.merchant_key))}
						/>
					))
				)}
			</Card>
			<Card style={{ gap: 8 }}>
				<HStack>
					<Txt variant="heading" style={{ flex: 1 }}>
						⚠ Flagged
					</Txt>
					{data.flagged.count > 0 && <Button title="See all" variant="ghost" small onPress={() => tx({ flagged: "1" })} />}
				</HStack>
				<Txt variant="small" muted>
					{data.flagged.count ? `${data.flagged.count} unusual ${data.flagged.count === 1 ? "charge" : "charges"} to check` : "All clear. No unusual charges in this period."}
				</Txt>
				{data.flagged.items.map((t) => (
					<Pressable key={t.id} onPress={() => router.push(merchantHref(t.merchant_key))} style={{ gap: 2, paddingVertical: 6 }}>
						<HStack>
							<Txt variant="label" style={{ flex: 1 }} numberOfLines={1}>
								{t.merchant} <Text style={{ color: c.mutedForeground, fontWeight: "400" }}>· {formatDate(t.date)}</Text>
							</Txt>
							<Txt variant="label">{money(t.amount, t.currency)}</Txt>
						</HStack>
						{t.flags.map((f) => (
							<Txt key={f.code} variant="small" muted>
								<Text style={{ color: c.foreground, fontWeight: "600" }}>{FLAG_LABELS[f.code]}:</Text> {f.reason}
							</Txt>
						))}
					</Pressable>
				))}
			</Card>
		</VStack>
	);
}

function Kpis({ kpis, previous, currency }: { kpis: DashboardKpis; previous: DashboardKpis | null; currency: string }) {
	const spent = change(kpis.spent, previous?.spent);
	return (
		<View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
			<Stat label="Spent" value={money(kpis.spent, currency)} sub={changeText(spent) ?? "Excludes transfers"} tone={spent !== null && spent > 0.005 ? "negative" : undefined} />
			<Stat label="Income" value={money(kpis.income, currency)} sub={changeText(change(kpis.income, previous?.income)) ?? "Salary, interest, refunds"} tone="positive" />
			<Stat label="Net" value={money(kpis.net, currency)} sub={kpis.net >= 0 ? "Saved this period" : "Spent more than earned"} tone={kpis.net >= 0 ? "positive" : "negative"} />
			<Stat label="Transfers" value={money(kpis.transfers_out, currency)} sub={`Not counted · ${money(kpis.transfers_in, currency)} in`} />
		</View>
	);
}

function AiSummary({ month }: { month: string }) {
	const c = useColors();
	const load = useLoad(async () => {
		// The server writes a missing or outdated summary in the background; check back a few times.
		for (let i = 0; i < 6; i++) {
			const r = await getDigest(month);
			if (!r.generating || r.digest) return r;
			await new Promise((res) => setTimeout(res, 5000));
		}
		return getDigest(month);
	}, [month]);
	const r = load.data;
	if (!r || (!r.digest && !r.generating)) return null;
	const m = monthLabel(month);
	return (
		<Card style={{ gap: 10, borderColor: `${c.primary}55` }}>
			<HStack>
				<Txt variant="heading" style={{ flex: 1 }}>
					✨ AI summary
				</Txt>
				{r.generating && <Badge tone="primary">{r.digest ? "Updating" : "Writing"}</Badge>}
			</HStack>
			{r.digest ? <Markdown size={14}>{r.digest.summary}</Markdown> : <Txt muted>Writing this month’s summary…</Txt>}
			{r.digest && (
				<HStack wrap gap={6}>
					{[`What drove my spending in ${m}?`, `Were there unusual charges in ${m}?`, `How does ${m} compare to the month before?`].map((q) => (
						<Pressable key={q} onPress={() => router.push(chatHref(q))} style={{ borderWidth: 1, borderColor: `${c.primary}44`, backgroundColor: `${c.primary}0d`, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5 }}>
							<Text style={{ fontSize: 12, color: c.foreground }}>{q}</Text>
						</Pressable>
					))}
				</HStack>
			)}
		</Card>
	);
}

function CategoryCard({ data, onSelect }: { data: Dashboard; onSelect: (category: string) => void }) {
	const c = useColors();
	const max = Math.max(...data.by_category.map((x) => x.amount), 1);
	const top = data.by_category.slice(0, 6);
	const rest = data.by_category.slice(6).reduce((a, r) => a + r.amount, 0);
	const parts = [...top.map((x) => ({ value: x.amount, color: categoryColor(x.category, c.dark) })), ...(rest ? [{ value: rest, color: c.dark ? "#5c5c62" : "#b5b4ae" }] : [])];
	return (
		<Card style={{ gap: 10 }}>
			<Txt variant="heading">Spending by category</Txt>
			{data.by_category.length === 0 ? (
				<Txt variant="small" muted>
					No spending in this period.
				</Txt>
			) : (
				<>
					<Donut parts={parts} center={money(data.kpis.spent, data.currency, { compact: data.kpis.spent >= 10000 })} sub="spent" />
					<Txt variant="caption" muted>
						Tap a category to see its transactions
					</Txt>
					{data.by_category.map((cat) => (
						<Pressable key={cat.category} onPress={() => onSelect(cat.category)} style={({ pressed }) => ({ gap: 4, paddingVertical: 4, opacity: pressed ? 0.6 : 1 })}>
							<HStack>
								<Dot color={categoryColor(cat.category, c.dark)} />
								<Txt variant="small" style={{ flex: 1 }} numberOfLines={1}>
									{cat.category}
								</Txt>
								<Txt variant="small" style={{ fontVariant: ["tabular-nums"] }}>
									{money(cat.amount, data.currency)}
								</Txt>
								<Txt variant="caption" muted style={{ width: 40, textAlign: "right" }}>
									{percent(cat.share)}
								</Txt>
							</HStack>
							<View style={{ height: 5, borderRadius: 3, backgroundColor: c.muted }}>
								<View style={{ height: 5, borderRadius: 3, width: `${(cat.amount / max) * 100}%`, backgroundColor: categoryColor(cat.category, c.dark) }} />
							</View>
						</Pressable>
					))}
				</>
			)}
		</Card>
	);
}

function TrendCard({ data }: { data: Dashboard }) {
	const c = useColors();
	const [range, setRange] = useState("6");
	const rows = useMemo(() => (range === "all" ? data.trend : data.trend.slice(-Number(range))), [data, range]);
	const max = Math.max(1, ...rows.map((m) => GROUPS.reduce((s, g) => s + Math.max(0, m.groups[g.name] ?? 0), 0)));
	const H = 140;
	return (
		<Card style={{ gap: 10 }}>
			<Txt variant="heading">Monthly spending</Txt>
			<Segmented
				value={range}
				onChange={setRange}
				options={[
					{ value: "3", label: "3 mo" },
					{ value: "6", label: "6 mo" },
					{ value: "12", label: "12 mo" },
					{ value: "all", label: "All" },
				]}
			/>
			<View style={{ height: H, flexDirection: "row", alignItems: "flex-end", gap: rows.length > 12 ? 2 : 6 }}>
				{rows.map((m) => (
					<View key={m.month} style={{ flex: 1, justifyContent: "flex-end", height: H }}>
						{[...GROUPS].reverse().map((g) => {
							const v = Math.max(0, m.groups[g.name] ?? 0);
							return v ? <View key={g.name} style={{ height: (v / max) * H, backgroundColor: groupColor(g.name, c.dark) }} /> : null;
						})}
					</View>
				))}
			</View>
			<View style={{ flexDirection: "row", gap: rows.length > 12 ? 2 : 6 }}>
				{rows.map((m) => (
					<Text key={m.month} numberOfLines={1} style={{ flex: 1, fontSize: 10, textAlign: "center", color: c.mutedForeground }}>
						{rows.length > 12 ? "" : monthLabel(m.month, "short")}
					</Text>
				))}
			</View>
			<HStack wrap gap={10}>
				{GROUPS.map((g) => (
					<HStack key={g.name} gap={4}>
						<Dot color={groupColor(g.name, c.dark)} />
						<Txt variant="caption" muted>
							{g.name}
						</Txt>
					</HStack>
				))}
			</HStack>
		</Card>
	);
}

function ChangeCard({ data }: { data: Dashboard }) {
	const c = useColors();
	const rows = useMemo(() => {
		const before = new Map(data.previous_by_category.map((x) => [x.category, x.amount]));
		const now = new Map(data.by_category.map((x) => [x.category, x.amount]));
		return [...new Set([...before.keys(), ...now.keys()])]
			.map((category) => ({ category, change: Math.round(((now.get(category) ?? 0) - (before.get(category) ?? 0)) * 100) / 100 }))
			.filter((r) => Math.abs(r.change) >= 1)
			.sort((a, b) => Math.abs(b.change) - Math.abs(a.change))
			.slice(0, 10);
	}, [data]);
	const max = Math.max(1, ...rows.map((r) => Math.abs(r.change)));
	return (
		<Card style={{ gap: 8 }}>
			<Txt variant="heading">Change vs {monthLabel(prevMonth(data.period))}</Txt>
			<Txt variant="caption" muted>
				Biggest changes in spending per category
			</Txt>
			{rows.length === 0 ? (
				<Txt variant="small" muted>
					No previous month to compare with.
				</Txt>
			) : (
				rows.map((r) => (
					<HStack key={r.category} gap={8}>
						<Txt variant="small" style={{ width: 120 }} numberOfLines={1}>
							{r.category}
						</Txt>
						<View style={{ flex: 1, flexDirection: "row" }}>
							<View style={{ flex: 1, alignItems: "flex-end" }}>{r.change < 0 && <View style={{ height: 10, borderRadius: 3, width: `${(Math.abs(r.change) / max) * 100}%`, backgroundColor: c.positive }} />}</View>
							<View style={{ width: 1, backgroundColor: c.border }} />
							<View style={{ flex: 1 }}>{r.change > 0 && <View style={{ height: 10, borderRadius: 3, width: `${(r.change / max) * 100}%`, backgroundColor: c.negative }} />}</View>
						</View>
						<Txt variant="caption" tone={r.change > 0 ? "negative" : "positive"} style={{ width: 70, textAlign: "right" }}>
							{`${r.change > 0 ? "+" : ""}${money(r.change, data.currency, { compact: Math.abs(r.change) >= 1000 })}`}
						</Txt>
					</HStack>
				))
			)}
		</Card>
	);
}
