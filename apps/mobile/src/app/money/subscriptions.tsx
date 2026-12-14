// Subscriptions and monthly recurring payments: totals, warnings (price up,
// missed charge), suggestions to confirm, and removing a payment.
import { Stack, router } from "expo-router";
import { Pressable, View } from "react-native";
import { deleteRecurring, dismissSuggestion, getRecurring, markRecurring } from "@/lib/api";
import { formatDate, money } from "@/lib/format";
import { attempt, confirm, success } from "@/lib/notify";
import { useLoad } from "@/lib/use-load";
import { merchantHref } from "@/components/links";
import { Button, Card, Divider, Dot, Empty, HStack, Icon, Loaded, Screen, Stat, Txt, VStack, useColors } from "@/ui";
import { categoryColor } from "@/ui/theme";

export default function SubscriptionsScreen() {
	const c = useColors();
	const load = useLoad(() => getRecurring(), []);
	return (
		<>
			<Stack.Screen options={{ title: "Subscriptions" }} />
			<Screen onRefresh={load.refresh} refreshing={load.refreshing}>
				<Txt variant="small" muted>
					Monthly payments you confirmed. New statements are matched automatically (same merchant, amount within 10% of the last charge).
				</Txt>
				<Loaded load={load}>
					{(data) => {
						const warnings = data.subscriptions.filter((s) => s.warnings.length);
						const subs = [...data.subscriptions].sort((a, b) => b.monthly - a.monthly);
						return (
							<VStack>
								<View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
									<Stat label="Per month" value={money(data.monthly_total, data.currency)} />
									<Stat label="Per year" value={money(data.yearly_total, data.currency)} tone="warning" />
									<Stat label="Recurring payments" value={String(data.subscriptions.length)} />
								</View>
								{warnings.length > 0 && (
									<Card style={{ gap: 4, borderColor: c.warning, backgroundColor: `${c.warning}12` }}>
										<Txt variant="label" tone="warning">
											⚠ {warnings.length === 1 ? "1 payment needs a look" : `${warnings.length} payments need a look`}
										</Txt>
										{warnings.map((s) => (
											<Txt key={s.id} variant="small">
												<Txt variant="small" style={{ fontWeight: "600" }}>
													{s.merchant}:
												</Txt>{" "}
												{s.warnings.map((w) => w.message).join(" ")}
											</Txt>
										))}
									</Card>
								)}
								{data.suggestions.length > 0 && (
									<Card style={{ gap: 8 }}>
										<Txt variant="heading">✨ Looks recurring</Txt>
										<Txt variant="small" muted>
											Charged a similar amount in 3 or more months. Nothing is marked until you confirm.
										</Txt>
										{data.suggestions.map((s, i) => (
											<View key={s.merchant_key} style={{ gap: 6 }}>
												{i > 0 && <Divider />}
												<Pressable onPress={() => router.push(merchantHref(s.merchant_key))}>
													<Txt variant="label">{s.merchant}</Txt>
													<Txt variant="small" muted>
														About {money(s.amount, s.currency)} in {s.months} months · last on {formatDate(s.last_date)}
													</Txt>
												</Pressable>
												<HStack>
													<Button title="Recurring" small onPress={() => attempt(() => markRecurring({ merchant_key: s.merchant_key, amount: s.amount })).then((ok) => void (ok && (success(), load.reload())))} />
													<Button title="Not recurring" small variant="secondary" onPress={() => attempt(() => dismissSuggestion(s.merchant_key)).then(() => load.reload())} />
												</HStack>
											</View>
										))}
									</Card>
								)}
								{subs.length === 0 ? (
									<Empty title="No recurring payments yet" body="Confirm a suggestion or mark a transaction as recurring." />
								) : (
									<Card style={{ padding: 0 }}>
										{subs.map((s, i) => (
											<View key={s.id}>
												{i > 0 && <Divider />}
												<Pressable onPress={() => router.push(merchantHref(s.merchant_key))} style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 10, padding: 14, backgroundColor: pressed ? c.muted : undefined })}>
													<Dot color={categoryColor(s.category, c.dark)} />
													<View style={{ flex: 1, gap: 2 }}>
														<Txt variant="label" numberOfLines={1}>
															{s.merchant}
														</Txt>
														<Txt variant="caption" muted>
															{s.category} · last {formatDate(s.last_date)} · {s.charges} charges
														</Txt>
														{s.warnings.map((w) => (
															<Txt key={w.code} variant="caption" tone="warning">
																⚠ {w.message}
															</Txt>
														))}
													</View>
													<View style={{ alignItems: "flex-end" }}>
														<Txt variant="label">{money(s.monthly, s.currency)}</Txt>
														<Txt variant="caption" muted>
															{money(s.yearly, s.currency)}/yr
														</Txt>
													</View>
													<Pressable
														accessibilityLabel={`${s.merchant} is not recurring`}
														hitSlop={8}
														onPress={() => confirm("Not recurring?", `${s.merchant} will no longer be marked as recurring.`, "Remove", () => void attempt(() => deleteRecurring(s.id)).then(() => load.reload()))}
													>
														<Icon ios="trash" android="delete" size={16} color={c.mutedForeground} />
													</Pressable>
												</Pressable>
											</View>
										))}
									</Card>
								)}
							</VStack>
						);
					}}
				</Loaded>
			</Screen>
		</>
	);
}
