// One statement. Done: its balances and transactions. Waiting for review:
// every transaction with its suggested category to change, then confirm to
// save (or discard the statement).
import { Stack, router, useLocalSearchParams } from "expo-router";
import { useMemo, useState } from "react";
import { Alert, Pressable, View } from "react-native";
import type { ReviewTransaction, StatementReview } from "@life-optimizer/shared/api";
import { CATEGORIES, type Category } from "@life-optimizer/shared/categories";
import { confirmStatementReview, deleteStatement, getStatement, getStatementReview, listStatements } from "@/lib/api";
import { formatDate, money } from "@/lib/format";
import { confirm, showError, success } from "@/lib/notify";
import { editable, sameMerchantRows, setCategories, shownCategory, toChanges, type ReviewEdits } from "@/lib/review";
import { useLoad } from "@/lib/use-load";
import { Badge, Button, Card, CategoryBadge, Divider, Field, HStack, Loaded, Picker, Screen, Segmented, Txt, VStack, useColors } from "@/ui";
import { categoryColor } from "@/ui/theme";

export default function StatementScreen() {
	const { id } = useLocalSearchParams<{ id: string }>();
	const status = useLoad(() => listStatements().then((l) => l.find((s) => s.id === id)?.status ?? null), [id]);
	return (
		<Loaded load={status}>
			{(s) => (s === "review" ? <Review id={id} /> : <Done id={id} />)}
		</Loaded>
	);
}

function Facts({ items }: { items: [string, string][] }) {
	return (
		<View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
			{items.map(([k, v]) => (
				<Card key={k} style={{ flexGrow: 1, minWidth: "45%", padding: 10 }}>
					<Txt variant="caption" muted>
						{k}
					</Txt>
					<Txt variant="label">{v}</Txt>
				</Card>
			))}
		</View>
	);
}

function Done({ id }: { id: string }) {
	const c = useColors();
	const load = useLoad(() => getStatement(id), [id]);
	return (
		<>
			<Stack.Screen options={{ title: load.data?.filename ?? "Statement", headerLargeTitle: false }} />
			<Screen onRefresh={load.refresh} refreshing={load.refreshing}>
				<Loaded load={load}>
					{(d) => {
						const cur = d.currency ?? "EUR";
						return (
							<VStack>
								<Txt variant="small" muted>
									{d.bank ?? "Unknown bank"} · {d.account_iban_or_name ?? "unknown account"} · {formatDate(d.period_start)} – {formatDate(d.period_end)}
								</Txt>
								<Facts
									items={[
										["Opening", d.opening_balance !== null ? money(d.opening_balance, cur) : "—"],
										["Money in", money(d.transactions.filter((t) => t.amount > 0).reduce((a, t) => a + t.amount, 0), cur)],
										["Money out", money(d.transactions.filter((t) => t.amount < 0).reduce((a, t) => a + t.amount, 0), cur)],
										["Closing", d.closing_balance !== null ? money(d.closing_balance, cur) : "—"],
									]}
								/>
								{d.warning && (
									<Txt variant="small" tone="warning">
										⚠ {d.warning}
									</Txt>
								)}
								<Card style={{ padding: 0 }}>
									{d.transactions.map((t, i) => (
										<View key={t.id}>
											{i > 0 && <Divider />}
											<HStack style={{ padding: 12, alignItems: "flex-start" }} gap={10}>
												<View style={{ width: 4, alignSelf: "stretch", borderRadius: 2, backgroundColor: categoryColor(t.category, c.dark) }} />
												<View style={{ flex: 1 }}>
													<Txt variant="label" numberOfLines={1}>
														{t.merchant ?? t.description}
													</Txt>
													<Txt variant="caption" muted>
														{formatDate(t.date)} · {t.category}
													</Txt>
												</View>
												<Txt variant="label" tone={t.amount > 0 ? "positive" : undefined}>
													{money(t.amount, t.currency)}
												</Txt>
											</HStack>
										</View>
									))}
								</Card>
							</VStack>
						);
					}}
				</Loaded>
			</Screen>
		</>
	);
}

function Review({ id }: { id: string }) {
	const c = useColors();
	const load = useLoad(() => getStatementReview(id), [id]);
	const [edits, setEdits] = useState<ReviewEdits>({});
	const [show, setShow] = useState<"new" | "saved">("new");
	const [query, setQuery] = useState("");
	const [picking, setPicking] = useState<ReviewTransaction | null>(null);
	const [saving, setSaving] = useState(false);
	const review: StatementReview | undefined = load.data;
	const rows = useMemo(() => review?.transactions ?? [], [review]);
	const changed = Object.keys(edits).length;
	const fresh = rows.filter(editable);
	const saved = rows.length - fresh.length;
	const q = query.trim().toLowerCase();
	const visible = rows
		.filter((t) => (show === "new" ? editable(t) : !editable(t)) && (!q || `${t.merchant ?? ""} ${t.description} ${shownCategory(t, edits)}`.toLowerCase().includes(q)))
		.sort((a, b) => a.date.localeCompare(b.date));

	const change = (row: ReviewTransaction, category: Category) => {
		const next = setCategories(edits, [row], category);
		setEdits(next);
		const others = sameMerchantRows(rows, row, next, category);
		if (!others.length) return;
		const name = row.merchant ?? row.description;
		const n = others.length;
		setTimeout(
			() =>
				Alert.alert(`${name}: ${category}`, `${n} other ${name} ${n === 1 ? "transaction" : "transactions"} in this statement ${n === 1 ? "has" : "have"} a different category.`, [
					{ text: "Leave them", style: "cancel" },
					{ text: n === 1 ? "Apply to it too" : `Apply to all ${n}`, onPress: () => setEdits((cur) => setCategories(cur, others, category)) },
				]),
			400,
		);
	};

	const save = async () => {
		setSaving(true);
		try {
			const { inserted } = await confirmStatementReview(id, { changes: toChanges(edits) });
			success();
			Alert.alert("Saved", `Saved ${inserted} ${inserted === 1 ? "transaction" : "transactions"}${changed ? `, with ${changed} ${changed === 1 ? "category" : "categories"} you changed` : ""}.`);
			router.back();
		} catch (e) {
			showError(e);
		} finally {
			setSaving(false);
		}
	};

	return (
		<>
			<Stack.Screen options={{ title: "Review categories", headerLargeTitle: false }} />
			<Screen onRefresh={load.refresh} refreshing={load.refreshing}>
				<Loaded load={load}>
					{(r) => {
						const cur = r.currency ?? "EUR";
						return (
							<VStack>
								<Txt variant="small" muted>
									Check the category of each transaction before it’s saved. Nothing from this statement is in your data until you confirm.
								</Txt>
								<Card style={{ gap: 4 }}>
									<Txt variant="label">{r.filename}</Txt>
									<Txt variant="caption" muted>
										{r.bank ?? "Unknown bank"} · {r.account_iban_or_name ?? "unknown account"} · {formatDate(r.period_start)} – {formatDate(r.period_end)}
									</Txt>
								</Card>
								<Facts
									items={[
										["To save", String(fresh.length)],
										["Already saved", String(saved)],
										["Money in", money(fresh.filter((t) => t.amount > 0).reduce((a, t) => a + t.amount, 0), cur)],
										["Money out", money(fresh.filter((t) => t.amount < 0).reduce((a, t) => a + t.amount, 0), cur)],
									]}
								/>
								{r.warning && (
									<Txt variant="small" tone="warning">
										⚠ {r.warning}
									</Txt>
								)}
								{saved > 0 && (
									<>
										<Txt variant="small" muted>
											{saved === 1 ? "1 transaction is" : `${saved} transactions are`} already saved from an overlapping statement and {saved === 1 ? "keeps its" : "keep their"} category.
										</Txt>
										<Segmented
											value={show}
											onChange={setShow}
											options={[
												{ value: "new", label: `To save (${fresh.length})` },
												{ value: "saved", label: `Already saved (${saved})` },
											]}
										/>
									</>
								)}
								<Field value={query} onChangeText={setQuery} placeholder="Filter by merchant or category" autoCorrect={false} />
								<Card style={{ padding: 0 }}>
									{visible.length === 0 && (
										<Txt muted style={{ padding: 14 }}>
											{q ? "No transactions match." : "Nothing here."}
										</Txt>
									)}
									{visible.map((t, i) => {
										const cat = shownCategory(t, edits);
										const isChanged = edits[t.index] !== undefined;
										return (
											<View key={t.index}>
												{i > 0 && <Divider />}
												<Pressable disabled={!editable(t)} onPress={() => setPicking(t)} style={({ pressed }) => ({ padding: 12, gap: 6, backgroundColor: pressed ? c.muted : isChanged ? `${c.primary}0d` : undefined })}>
													<HStack style={{ alignItems: "flex-start" }}>
														<View style={{ flex: 1 }}>
															<Txt variant="label" numberOfLines={1} muted={!editable(t)}>
																{t.merchant ?? t.description}
															</Txt>
															<Txt variant="caption" muted numberOfLines={1}>
																{formatDate(t.date)} · {t.description}
															</Txt>
														</View>
														<Txt variant="label" tone={t.amount > 0 ? "positive" : undefined}>
															{money(t.amount, t.currency)}
														</Txt>
													</HStack>
													<HStack gap={6}>
														<CategoryBadge category={cat} />
														{!editable(t) && <Badge>Already saved</Badge>}
														{isChanged && <Badge tone="primary">Changed</Badge>}
														{editable(t) && t.category_source === "user" && !isChanged && <Badge>From your rule</Badge>}
														{isChanged && (
															<Button
																title="Undo"
																variant="ghost"
																small
																onPress={() =>
																	setEdits((cur) => {
																		const next = { ...cur };
																		delete next[t.index];
																		return next;
																	})
																}
															/>
														)}
													</HStack>
												</Pressable>
											</View>
										);
									})}
								</Card>
								<Card style={{ gap: 8 }}>
									<Txt variant="small" muted>
										{changed ? `${changed} ${changed === 1 ? "category" : "categories"} changed` : "No changes yet"}
									</Txt>
									<Button title={`Confirm and save ${fresh.length} ${fresh.length === 1 ? "transaction" : "transactions"}`} onPress={save} loading={saving} />
									{changed > 0 && <Button title="Reset changes" variant="secondary" onPress={() => setEdits({})} />}
									<Button
										title="Discard statement"
										variant="ghost"
										onPress={() =>
											confirm(`Discard ${r.filename}?`, "The PDF is deleted and none of its transactions are saved. You can upload it again later.", "Discard", async () => {
												try {
													await deleteStatement(id);
													router.back();
												} catch (e) {
													showError(e);
												}
											})
										}
									/>
								</Card>
							</VStack>
						);
					}}
				</Loaded>
			</Screen>
			{picking && (
				<Picker
					visible
					title={picking.merchant ?? "Category"}
					options={CATEGORIES.map((x) => ({ value: x, label: x, color: categoryColor(x, c.dark) }))}
					value={shownCategory(picking, edits)}
					onPick={(cat) => change(picking, cat)}
					onClose={() => setPicking(null)}
				/>
			)}
		</>
	);
}
