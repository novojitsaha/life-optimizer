// The week's grocery list as a checklist grouped by store section. Ticking is
// optimistic and saved per item; the list is built when the plan is confirmed.
import { Checkbox, CheckboxIndicator } from "@ui-sdk/react/checkbox";
import { Check, ShoppingCart } from "lucide-react";
import { toast } from "sonner";
import { SUPERMARKETS, type GroceryItem, type GroceryList } from "@life-optimizer/shared/meals";
import { checkGroceryItem } from "@/api";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/empty-state";
import { money } from "@/format";
import { cn } from "@/lib/utils";

type List = GroceryList & { items: GroceryItem[] };

const amount = (i: GroceryItem) => {
	if (i.packs && i.product_id) return i.packs === 1 ? "1 pack" : `${i.packs} packs`;
	if (i.packs) return `${i.packs} pcs`;
	if (i.grams_needed == null) return "";
	return i.grams_needed >= 1000 ? `${(i.grams_needed / 1000).toFixed(1)} kg` : `${i.grams_needed} g`;
};

export function GroceryChecklist({ list, onChange }: { list: List | null; onChange: (l: List) => void }) {
	if (!list) return <EmptyState icon={ShoppingCart} title="No grocery list yet" description="Confirm the week's plan and the list appears here, with amounts for every planned portion minus what you have at home." />;

	const toggle = async (item: GroceryItem, checked: boolean) => {
		onChange({ ...list, items: list.items.map((i) => (i.id === item.id ? { ...i, checked: checked ? 1 : 0 } : i)) });
		try {
			await checkGroceryItem(item.id, checked);
		} catch (e) {
			toast.error((e as Error).message);
			onChange(list);
		}
	};

	const sections = [...new Set(list.items.map((i) => i.section ?? "Other"))];
	const done = list.items.filter((i) => i.checked).length;
	return (
		<div className="space-y-4">
			<p className="text-sm text-muted-foreground" aria-live="polite">
				{SUPERMARKETS[list.supermarket] ?? "Albert Heijn"} · {done} of {list.items.length} ticked
				{list.estimated_total != null && ` · about ${money(list.estimated_total)}`}
				{list.budget != null && ` · budget ${money(list.budget)}`}
				{list.estimated_total != null && list.budget != null && list.estimated_total > list.budget && <span className="text-destructive"> (over budget)</span>}
			</p>
			<div className="grid gap-3 md:grid-cols-2">
				{sections.map((s) => (
					<Card key={s} className="gap-2 py-4">
						<CardContent className="px-4">
							<h3 className="mb-2 text-sm font-semibold">{s}</h3>
							<ul className="space-y-1">
								{list.items
									.filter((i) => (i.section ?? "Other") === s)
									.map((i) => (
										<li key={i.id}>
											<label className="flex cursor-pointer items-start gap-2.5 rounded-md px-1 py-1 text-sm hover:bg-muted/50">
												<Checkbox
													checked={!!i.checked}
													onCheckedChange={(c) => toggle(i, !!c)}
													className="mt-0.5 flex size-4 shrink-0 items-center justify-center rounded border border-input outline-none focus-visible:ring-3 focus-visible:ring-ring/50 data-checked:border-primary data-checked:bg-primary data-checked:text-primary-foreground"
												>
													<CheckboxIndicator>
														<Check className="size-3" aria-hidden="true" />
													</CheckboxIndicator>
												</Checkbox>
												<span className={cn("min-w-0 flex-1", i.checked && "text-muted-foreground line-through")}>
													{i.name}
													{i.note && <span className="block text-xs text-muted-foreground no-underline">{i.note}</span>}
												</span>
												<span className="shrink-0 text-xs text-muted-foreground tabular-nums">
													{amount(i)}
													{i.est_price != null && ` · ${money(i.est_price)}`}
												</span>
											</label>
										</li>
									))}
							</ul>
						</CardContent>
					</Card>
				))}
			</div>
		</div>
	);
}
