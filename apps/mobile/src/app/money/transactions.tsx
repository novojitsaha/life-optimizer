// All transactions: search and filter by month, category, merchant,
// recurring and flagged. Tap one to change its category or mark it recurring.
import { Stack, useLocalSearchParams } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { FlatList, Pressable, Text, View } from "react-native";
import { CATEGORIES } from "@life-optimizer/shared/categories";
import { getDashboard, listMerchants, listTransactions } from "@/lib/api";
import { monthLabel, money } from "@/lib/format";
import { useLoad } from "@/lib/use-load";
import { TransactionItem } from "@/components/money";
import { useTransactionActions } from "@/components/transaction-actions";
import { Card, Divider, ErrorBox, Field, HStack, Icon, ListRow, Loading, Picker, Sheet, Txt, useColors } from "@/ui";
import { categoryColor } from "@/ui/theme";
import { useOnChange } from "@/lib/use-on-change";

type Filters = { q: string; month: string; category: string; merchant: string; recurring: string; flagged: string };

function Chip({ label, active, onPress, onClear }: { label: string; active: boolean; onPress: () => void; onClear?: () => void }) {
	const c = useColors();
	return (
		<Pressable onPress={onPress} style={{ flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, borderWidth: 1, borderColor: active ? c.primary : c.border, backgroundColor: active ? c.accent : c.card }}>
			<Text style={{ fontSize: 13, color: active ? c.primary : c.foreground, fontWeight: "500" }} numberOfLines={1}>
				{label}
			</Text>
			{active && onClear ? (
				<Pressable onPress={onClear} hitSlop={8} accessibilityLabel={`Clear ${label}`}>
					<Icon ios="xmark.circle.fill" android="cancel" size={13} color={c.primary} />
				</Pressable>
			) : (
				!active && <Icon ios="chevron.down" android="expand_more" size={10} color={c.mutedForeground} />
			)}
		</Pressable>
	);
}

export default function TransactionsScreen() {
	const c = useColors();
	const params = useLocalSearchParams<Partial<Filters>>();
	const [f, setF] = useState<Filters>({ q: "", month: "", category: "", merchant: "", recurring: "", flagged: "" });
	const [search, setSearch] = useState("");
	const [picking, setPicking] = useState<"month" | "category" | "merchant" | null>(null);
	useOnChange([params.month, params.category, params.merchant, params.recurring, params.flagged, params.q], () => {
		setF((x) => ({ ...x, month: params.month ?? "", category: params.category ?? "", merchant: params.merchant ?? "", recurring: params.recurring ?? "", flagged: params.flagged ?? "", q: params.q ?? "" }));
		setSearch(params.q ?? "");
	});
	useEffect(() => {
		if (search === f.q) return;
		const t = setTimeout(() => setF((x) => ({ ...x, q: search })), 300);
		return () => clearTimeout(t);
	}, [search, f.q]);

	const months = useLoad(() => getDashboard("all").then((d) => d.months), []);
	const merchants = useLoad(() => listMerchants(), []);
	const list = useLoad(() => listTransactions({ ...f, limit: "1000" }), [f.q, f.month, f.category, f.merchant, f.recurring, f.flagged]);
	const actions = useTransactionActions(() => void list.reload());
	const totals = useMemo(() => {
		const rows = list.data?.items ?? [];
		return { out: rows.filter((r) => r.amount < 0).reduce((a, r) => a - r.amount, 0), in: rows.filter((r) => r.amount > 0).reduce((a, r) => a + r.amount, 0) };
	}, [list.data]);
	const merchantKeys = f.merchant ? f.merchant.split(",") : [];
	const set = (patch: Partial<Filters>) => setF((x) => ({ ...x, ...patch }));

	const header = (
		<View style={{ gap: 10, padding: 16, paddingBottom: 8 }}>
			<Field placeholder="Search…" value={search} onChangeText={setSearch} clearButtonMode="while-editing" autoCorrect={false} accessibilityLabel="Search transactions" />
			<FlatList
				horizontal
				showsHorizontalScrollIndicator={false}
				data={[0]}
				renderItem={() => (
					<HStack gap={6}>
						<Chip label={f.month ? monthLabel(f.month) : "All months"} active={!!f.month} onPress={() => setPicking("month")} onClear={() => set({ month: "" })} />
						<Chip label={f.category || "All categories"} active={!!f.category} onPress={() => setPicking("category")} onClear={() => set({ category: "" })} />
						<Chip label={merchantKeys.length ? `${merchantKeys.length} merchant${merchantKeys.length > 1 ? "s" : ""}` : "Merchants"} active={merchantKeys.length > 0} onPress={() => setPicking("merchant")} onClear={() => set({ merchant: "" })} />
						<Chip label="Recurring" active={f.recurring === "1"} onPress={() => set({ recurring: f.recurring ? "" : "1" })} onClear={() => set({ recurring: "" })} />
						<Chip label="Flagged" active={f.flagged === "1"} onPress={() => set({ flagged: f.flagged ? "" : "1" })} onClear={() => set({ flagged: "" })} />
					</HStack>
				)}
			/>
			{list.data && (
				<HStack gap={14}>
					<Txt variant="small" muted>
						<Text style={{ color: c.foreground, fontWeight: "600" }}>{list.data.total}</Text> transactions
					</Txt>
					<Txt variant="small" muted>
						Out <Text style={{ color: c.foreground, fontWeight: "600" }}>{money(totals.out)}</Text>
					</Txt>
					<Txt variant="small" muted>
						In <Text style={{ color: c.positive, fontWeight: "600" }}>{money(totals.in)}</Text>
					</Txt>
				</HStack>
			)}
			{list.error && <ErrorBox error={list.error} onRetry={list.reload} />}
		</View>
	);

	return (
		<>
			<Stack.Screen options={{ title: "Transactions" }} />
			<FlatList
				style={{ flex: 1, backgroundColor: c.background }}
				contentInsetAdjustmentBehavior="automatic"
				keyboardShouldPersistTaps="handled"
				ListHeaderComponent={header}
				data={list.data?.items ?? []}
				keyExtractor={(t) => t.id}
				renderItem={({ item }) => <TransactionItem t={item} onPress={() => actions.open(item)} />}
				ItemSeparatorComponent={Divider}
				ListEmptyComponent={list.loading ? <Loading /> : <Txt muted style={{ padding: 16 }}>No transactions match these filters.</Txt>}
				onRefresh={list.refresh}
				refreshing={list.refreshing}
				contentContainerStyle={{ paddingBottom: 48 }}
			/>
			{actions.element}
			<Picker visible={picking === "month"} title="Month" options={[{ value: "", label: "All months" }, ...[...(months.data ?? [])].reverse().map((m) => ({ value: m, label: monthLabel(m) }))]} value={f.month} onPick={(v) => set({ month: v })} onClose={() => setPicking(null)} />
			<Picker visible={picking === "category"} title="Category" options={[{ value: "", label: "All categories" }, ...CATEGORIES.map((x) => ({ value: x as string, label: x, color: categoryColor(x, c.dark) }))]} value={f.category} onPick={(v) => set({ category: v })} onClose={() => setPicking(null)} />
			<MerchantPicker visible={picking === "merchant"} merchants={merchants.data ?? []} value={merchantKeys} onChange={(keys) => set({ merchant: keys.join(",") })} onClose={() => setPicking(null)} />
		</>
	);
}

function MerchantPicker({ visible, merchants, value, onChange, onClose }: { visible: boolean; merchants: { merchant: string; merchant_key: string; count: number }[]; value: string[]; onChange: (keys: string[]) => void; onClose: () => void }) {
	const c = useColors();
	const [q, setQ] = useState("");
	const shown = merchants.filter((m) => m.merchant.toLowerCase().includes(q.toLowerCase())).slice(0, 200);
	return (
		<Sheet visible={visible} title="Merchants" onClose={onClose} action={value.length ? { title: "Clear", onPress: () => onChange([]) } : undefined}>
			<Field placeholder="Search merchants" value={q} onChangeText={setQ} autoCorrect={false} />
			<Card style={{ padding: 0 }}>
				{shown.map((m, i) => {
					const on = value.includes(m.merchant_key);
					return (
						<View key={m.merchant_key}>
							{i > 0 && <Divider />}
							<ListRow
								title={m.merchant}
								subtitle={`${m.count} transactions`}
								chevron={false}
								right={on ? <Icon ios="checkmark" android="check" color={c.primary} size={15} /> : undefined}
								onPress={() => onChange(on ? value.filter((k) => k !== m.merchant_key) : [...value, m.merchant_key])}
							/>
						</View>
					);
				})}
			</Card>
		</Sheet>
	);
}
