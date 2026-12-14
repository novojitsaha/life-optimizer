// One merchant: totals, spending per month, its transactions and the name
// variants grouped under it. Rename, merge into another, split a variant off.
import { Stack, router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Alert, View } from "react-native";
import type { MerchantVariant } from "@life-optimizer/shared/api";
import { getMerchant, listMerchants, markRecurring, mergeMerchant, renameMerchant, splitVariant } from "@/lib/api";
import { formatDate, monthLabel, money } from "@/lib/format";
import { attempt, success } from "@/lib/notify";
import { useLoad } from "@/lib/use-load";
import { merchantHref } from "@/components/links";
import { TransactionItem } from "@/components/money";
import { NameSheet } from "@/components/name-sheet";
import { HeaderButton } from "@/components/nav";
import { useTransactionActions } from "@/components/transaction-actions";
import { Badge, BarChart, Button, Card, CategoryBadge, Divider, Field, HStack, ListRow, Loaded, Screen, Segmented, Sheet, Stat, Txt, VStack, useColors } from "@/ui";
import { categoryColor } from "@/ui/theme";

const titleCase = (s: string) => s.replace(/\b[a-z]/g, (ch) => ch.toUpperCase());

export default function MerchantScreen() {
	const c = useColors();
	const { key } = useLocalSearchParams<{ key: string }>();
	const load = useLoad(() => getMerchant(key), [key]);
	const [tab, setTab] = useState<"transactions" | "variants">("transactions");
	const [dialog, setDialog] = useState<null | { kind: "rename" } | { kind: "merge" } | { kind: "split"; variant: MerchantVariant }>(null);
	const actions = useTransactionActions(() => void load.reload());
	const data = load.data;

	const more = () => {
		if (!data) return;
		Alert.alert(data.merchant, undefined, [
			{ text: "Rename", onPress: () => setDialog({ kind: "rename" }) },
			{ text: "Merge into…", onPress: () => setDialog({ kind: "merge" }) },
			...(data.recurring_rule_id === null && data.spent > 0
				? [
						{
							text: "Mark recurring",
							onPress: () => {
								const last = data.transactions.find((t) => t.amount < 0);
								if (last) void attempt(() => markRecurring({ transaction_id: last.id })).then((ok) => void (ok && (success(), load.reload())));
							},
						},
					]
				: []),
			{ text: "Cancel", style: "cancel" as const },
		]);
	};

	return (
		<>
			<Stack.Screen options={{ title: data?.merchant ?? "Merchant", headerLargeTitle: false, headerRight: () => <HeaderButton ios="ellipsis.circle" android="more_horiz" label="Merchant actions" onPress={more} /> }} />
			<Screen onRefresh={load.refresh} refreshing={load.refreshing}>
				<Loaded load={load}>
					{(d) => (
						<VStack>
							<HStack wrap gap={6}>
								<CategoryBadge category={d.category} />
								{d.recurring_rule_id !== null && <Badge tone="primary">Recurring</Badge>}
								{d.override && (
									<Txt variant="caption" muted>
										always {d.override} for this merchant
									</Txt>
								)}
							</HStack>
							<View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
								<Stat label="Total spent" value={money(d.spent, d.currency)} sub={d.received ? `${money(d.received, d.currency)} received` : undefined} />
								<Stat label="Transactions" value={String(d.count)} />
								<Stat label="Average payment" value={money(d.average, d.currency)} />
								<Stat label="First – last" value={formatDate(d.first_date)} sub={`to ${formatDate(d.last_date)}`} />
							</View>
							<Card style={{ gap: 10 }}>
								<Txt variant="heading">Spent per month</Txt>
								<BarChart data={d.by_month.slice(-12).map((m) => ({ label: monthLabel(m.month, "short"), value: m.spent }))} color={categoryColor(d.category, c.dark)} />
							</Card>
							<Segmented
								value={tab}
								onChange={setTab}
								options={[
									{ value: "transactions", label: `Transactions (${d.count})` },
									{ value: "variants", label: `Name variants (${d.variants.length})` },
								]}
							/>
							{tab === "transactions" ? (
								<Card style={{ padding: 0 }}>
									{d.transactions.map((t, i) => (
										<View key={t.id}>
											{i > 0 && <Divider />}
											<TransactionItem t={t} onPress={() => actions.open(t)} showMerchantLink={false} />
										</View>
									))}
								</Card>
							) : (
								<VStack gap={8}>
									<Txt variant="small" muted>
										Different names on your statements that are grouped under {d.merchant}. Split one off to make it its own merchant; the choice is remembered for future uploads.
									</Txt>
									<Card style={{ padding: 0 }}>
										{d.variants.map((v, i) => (
											<View key={v.variant_key}>
												{i > 0 && <Divider />}
												<ListRow
													title={<Txt variant="small" style={{ fontFamily: "Menlo" }}>{v.example}</Txt>}
													subtitle={`${v.raw_merchant ? `read as “${v.raw_merchant}” · ` : ""}${v.count} transactions · ${money(v.total, d.currency)}`}
													right={d.variants.length > 1 ? <Button title="Split off" small variant="secondary" onPress={() => setDialog({ kind: "split", variant: v })} /> : undefined}
													chevron={false}
												/>
											</View>
										))}
									</Card>
								</VStack>
							)}
						</VStack>
					)}
				</Loaded>
			</Screen>
			{actions.element}
			{data && (
				<>
					<NameSheet
						visible={dialog?.kind === "rename"}
						title="Rename merchant"
						description="The new name is used everywhere, including future uploads."
						initial={data.merchant}
						onClose={() => setDialog(null)}
						onSave={async (name) => {
							const r = await renameMerchant(data.merchant_key, name);
							setDialog(null);
							router.replace(merchantHref(r.merchant_key));
						}}
					/>
					{dialog?.kind === "split" && (
						<NameSheet
							visible
							title="Split off this name"
							description={`Transactions named “${dialog.variant.example}” become their own merchant.`}
							initial={titleCase(dialog.variant.variant_key)}
							onClose={() => setDialog(null)}
							onSave={async (name) => {
								await splitVariant(data.merchant_key, dialog.variant.variant_key, name);
								success();
								setDialog(null);
								void load.reload();
							}}
						/>
					)}
					<MergeSheet
						visible={dialog?.kind === "merge"}
						merchant={data.merchant}
						exclude={data.merchant_key}
						onClose={() => setDialog(null)}
						onMerge={async (into) => {
							const r = await mergeMerchant(data.merchant_key, into);
							setDialog(null);
							router.replace(merchantHref(r.merchant_key));
						}}
					/>
				</>
			)}
		</>
	);
}

function MergeSheet({ visible, merchant, exclude, onClose, onMerge }: { visible: boolean; merchant: string; exclude: string; onClose: () => void; onMerge: (into: string) => Promise<void> }) {
	const merchants = useLoad(() => (visible ? listMerchants() : Promise.resolve([])), [visible]);
	const [q, setQ] = useState("");
	const shown = (merchants.data ?? []).filter((m) => m.merchant_key !== exclude && m.merchant.toLowerCase().includes(q.toLowerCase())).slice(0, 100);
	return (
		<Sheet visible={visible} title={`Merge ${merchant}`} onClose={onClose}>
			<Txt variant="small" muted>
				Its transactions are then shown under the other merchant, now and for future uploads. You can split them off again later.
			</Txt>
			<Field placeholder="Search merchants" value={q} onChangeText={setQ} autoCorrect={false} />
			<Card style={{ padding: 0 }}>
				{shown.map((m, i) => (
					<View key={m.merchant_key}>
						{i > 0 && <Divider />}
						<ListRow
							title={m.merchant}
							subtitle={`${m.count} transactions`}
							onPress={() =>
								Alert.alert(`Merge into ${m.merchant}?`, `${merchant} will be shown as ${m.merchant}.`, [
									{ text: "Cancel", style: "cancel" },
									{ text: "Merge", onPress: () => void attempt(() => onMerge(m.merchant_key)) },
								])
							}
						/>
					</View>
				))}
			</Card>
		</Sheet>
	);
}
