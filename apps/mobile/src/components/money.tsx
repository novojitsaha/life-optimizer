// Money building blocks shared by the finance screens.
import { router } from "expo-router";
import { Alert, Pressable, View } from "react-native";
import type { Flag, TransactionRow } from "@life-optimizer/shared/api";
import { dismissFlag } from "@/lib/api";
import { formatDate, money } from "@/lib/format";
import { attempt } from "@/lib/notify";
import { Badge, HStack, Txt, useColors } from "@/ui";
import { categoryColor } from "@/ui/theme";
import { merchantHref } from "./links";

export const FLAG_LABELS: Record<Flag["code"], string> = {
	large_vs_usual: "Unusually large",
	first_time_large: "Large first payment",
	possible_duplicate: "Possible duplicate",
	price_up: "Price went up",
	bank_fee: "Bank fee",
};

export function Amount({ value, currency = "EUR", variant = "label" }: { value: number; currency?: string; variant?: "label" | "number" | "small" }) {
	return (
		<Txt variant={variant} tone={value > 0 ? "positive" : undefined} style={{ fontVariant: ["tabular-nums"] }}>
			{money(value, currency, { sign: value > 0 })}
		</Txt>
	);
}

/** Flag badges; tap one to dismiss it. */
export function FlagBadges({ t, onChanged }: { t: { id: string; flags: Flag[] }; onChanged?: () => void }) {
	if (!t.flags.length) return null;
	return (
		<HStack gap={4} wrap>
			{t.flags.map((f) => (
				<Pressable
					key={f.code}
					disabled={!onChanged}
					onPress={() =>
						Alert.alert(FLAG_LABELS[f.code], f.reason, [
							{ text: "Keep", style: "cancel" },
							{ text: "Dismiss flag", onPress: () => void attempt(() => dismissFlag(t.id, f.code)).then(() => onChanged?.()) },
						])
					}
				>
					<Badge tone="warning">⚠ {FLAG_LABELS[f.code]}</Badge>
				</Pressable>
			))}
		</HStack>
	);
}

/** One transaction as a list row. */
export function TransactionItem({ t, onPress, showMerchantLink = true }: { t: TransactionRow; onPress?: () => void; showMerchantLink?: boolean }) {
	const c = useColors();
	return (
		<Pressable onPress={onPress} onLongPress={showMerchantLink ? () => router.push(merchantHref(t.merchant_key)) : undefined} style={({ pressed }) => ({ flexDirection: "row", gap: 10, paddingVertical: 10, paddingHorizontal: 14, backgroundColor: pressed ? c.muted : undefined })}>
			<View style={{ width: 4, borderRadius: 2, backgroundColor: categoryColor(t.category, c.dark) }} />
			<View style={{ flex: 1, minWidth: 0, gap: 2 }}>
				<Txt variant="label" numberOfLines={1}>
					{t.merchant}
				</Txt>
				<Txt variant="caption" muted numberOfLines={1}>
					{formatDate(t.date)} · {t.category}
					{t.recurring_rule_id ? " · recurring" : ""}
				</Txt>
				<FlagBadges t={t} />
			</View>
			<Amount value={t.amount} currency={t.currency} />
		</Pressable>
	);
}
