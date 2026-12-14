// What a tap on a transaction offers: its details, change category (this one
// or the whole merchant), mark as monthly recurring, open the merchant.
import { router } from "expo-router";
import { useState } from "react";
import { Alert, View } from "react-native";
import type { TransactionRow } from "@life-optimizer/shared/api";
import { CATEGORIES, type Category } from "@life-optimizer/shared/categories";
import { markRecurring, setCategory } from "@/lib/api";
import { formatDate, money } from "@/lib/format";
import { attempt, success } from "@/lib/notify";
import { Button, Card, CategoryBadge, Picker, Sheet, Txt, VStack, useColors } from "@/ui";
import { categoryColor } from "@/ui/theme";
import { merchantHref } from "./links";
import { FlagBadges } from "./money";

export function useTransactionActions(reload: () => void) {
	const c = useColors();
	const [t, setT] = useState<TransactionRow | null>(null);
	const [picking, setPicking] = useState(false);

	const applyCategory = (row: TransactionRow, cat: Category) =>
		Alert.alert(`Change category to ${cat}?`, `Apply it to just this transaction, or to every transaction from ${row.merchant}. The merchant choice is also used for future uploads.`, [
			{ text: "Cancel", style: "cancel" },
			{ text: "Just this one", onPress: () => void attempt(() => setCategory(row.id, cat, "one")).then((ok) => ok && (success(), setT(null), reload())) },
			{ text: `All from ${row.merchant}`, onPress: () => void attempt(() => setCategory(row.id, cat, "merchant")).then((ok) => ok && (success(), setT(null), reload())) },
		]);

	const element = (
		<>
			<Sheet visible={!!t} title={t?.merchant ?? ""} onClose={() => setT(null)}>
				{t && (
					<VStack>
						<Card style={{ gap: 6 }}>
							<Txt variant="number" tone={t.amount > 0 ? "positive" : undefined}>
								{money(t.amount, t.currency)}
							</Txt>
							<Txt variant="small" muted>
								{formatDate(t.date)}
							</Txt>
							<Txt variant="small">{t.description}</Txt>
							<CategoryBadge category={t.category} />
							<FlagBadges
								t={t}
								onChanged={() => {
									setT(null);
									reload();
								}}
							/>
						</Card>
						<Button title="Change category" variant="secondary" onPress={() => setPicking(true)} />
						{t.amount < 0 && t.recurring_rule_id === null && (
							<Button
								title="Mark as monthly recurring"
								variant="secondary"
								onPress={async () => {
									if (await attempt(() => markRecurring({ transaction_id: t.id }))) {
										success();
										setT(null);
										reload();
									}
								}}
							/>
						)}
						{t.recurring_rule_id !== null && (
							<Txt variant="small" muted>
								Monthly recurring payment
							</Txt>
						)}
						<Button
							title={`Open ${t.merchant}`}
							variant="ghost"
							onPress={() => {
								const key = t.merchant_key;
								setT(null);
								router.push(merchantHref(key));
							}}
						/>
					</VStack>
				)}
				{t && (
					<Picker
						visible={picking}
						title="Category"
						options={CATEGORIES.map((x) => ({ value: x, label: x, color: categoryColor(x, c.dark) }))}
						value={t.category}
						onPick={(cat) => cat !== t.category && setTimeout(() => applyCategory(t, cat), 350)}
						onClose={() => setPicking(false)}
					/>
				)}
			</Sheet>
			<View />
		</>
	);
	return { open: setT, element };
}
