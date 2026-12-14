// The week's grocery list as a checklist grouped by store section. Ticking is
// optimistic and saved per item; the list is built when the plan is confirmed.
import { Pressable, View } from "react-native";
import { SUPERMARKETS, type GroceryItem, type GroceryList } from "@life-optimizer/shared/meals";
import { checkGroceryItem } from "@/lib/api";
import { money } from "@/lib/format";
import { showError, tick } from "@/lib/notify";
import { Card, Empty, HStack, Icon, Txt, VStack, useColors } from "@/ui";

export type List = GroceryList & { items: GroceryItem[] };

const amount = (i: GroceryItem) => {
	if (i.packs && i.product_id) return i.packs === 1 ? "1 pack" : `${i.packs} packs`;
	if (i.packs) return `${i.packs} pcs`;
	if (i.grams_needed == null) return "";
	return i.grams_needed >= 1000 ? `${(i.grams_needed / 1000).toFixed(1)} kg` : `${i.grams_needed} g`;
};

export function GroceryChecklist({ list, onChange }: { list: List | null; onChange: (l: List) => void }) {
	const c = useColors();
	if (!list) return <Empty title="No grocery list yet" body="Confirm the week's plan and the list appears here, with amounts for every planned portion minus what you have at home." />;

	const toggle = async (item: GroceryItem) => {
		const checked = !item.checked;
		tick();
		onChange({ ...list, items: list.items.map((i) => (i.id === item.id ? { ...i, checked: checked ? 1 : 0 } : i)) });
		try {
			await checkGroceryItem(item.id, checked);
		} catch (e) {
			showError(e);
			onChange(list);
		}
	};

	const sections = [...new Set(list.items.map((i) => i.section ?? "Other"))];
	const done = list.items.filter((i) => i.checked).length;
	const over = list.estimated_total != null && list.budget != null && list.estimated_total > list.budget;
	return (
		<VStack>
			<Txt variant="small" muted accessibilityLiveRegion="polite">
				{SUPERMARKETS[list.supermarket] ?? "Albert Heijn"} · {done} of {list.items.length} ticked
				{list.estimated_total != null && ` · about ${money(list.estimated_total)}`}
				{list.budget != null && ` · budget ${money(list.budget)}`}
				{over && <Txt variant="small" tone="destructive"> (over budget)</Txt>}
			</Txt>
			{sections.map((s) => (
				<Card key={s} style={{ gap: 2 }}>
					<Txt variant="label" style={{ marginBottom: 4 }}>{s}</Txt>
					{list.items
						.filter((i) => (i.section ?? "Other") === s)
						.map((i) => (
							<Pressable
								key={i.id}
								onPress={() => void toggle(i)}
								accessibilityRole="checkbox"
								accessibilityState={{ checked: !!i.checked }}
								accessibilityLabel={`${i.name} ${amount(i)}`}
								style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1, paddingVertical: 7 })}
							>
								<HStack style={{ alignItems: "flex-start" }}>
									<View style={{ width: 22, height: 22, borderRadius: 6, borderWidth: 1.5, borderColor: i.checked ? c.primary : c.border, backgroundColor: i.checked ? c.primary : "transparent", alignItems: "center", justifyContent: "center" }}>
										{!!i.checked && <Icon ios="checkmark" android="check" size={13} color={c.primaryForeground} />}
									</View>
									<View style={{ flex: 1 }}>
										<Txt style={i.checked ? { textDecorationLine: "line-through", color: c.mutedForeground } : undefined}>{i.name}</Txt>
										{i.note && <Txt variant="caption" muted>{i.note}</Txt>}
									</View>
									<Txt variant="caption" muted style={{ fontVariant: ["tabular-nums"] }}>
										{amount(i)}
										{i.est_price != null && ` · ${money(i.est_price)}`}
									</Txt>
								</HStack>
							</Pressable>
						))}
				</Card>
			))}
		</VStack>
	);
}
