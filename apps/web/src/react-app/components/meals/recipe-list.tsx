// Saved recipes with per-portion kcal and macros. Opening one shows its
// ingredients and steps in a dialog (Escape closes it and focus returns to
// the recipe). Recipes are written by the assistant in the chat.
import { Dialog, DialogBackdrop, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@ui-sdk/react/dialog";
import { Briefcase, ChefHat, Clock, Snowflake, Utensils } from "lucide-react";
import { useState } from "react";
import type { Recipe } from "@life-optimizer/shared/meals";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/empty-state";
import { Button, dialogBackdropClass, dialogContentClass } from "@/components/life/ui";
import { href } from "@/router";

export function MacroLine({ m }: { m: Recipe["macros"]["per_portion"] }) {
	return (
		<span className="tabular-nums">
			{m.kcal} kcal · {m.protein_g} g protein · {m.carbs_g} g carbs · {m.fat_g} g fat
		</span>
	);
}

export function RecipeList({ recipes }: { recipes: Recipe[] }) {
	const [open, setOpen] = useState<Recipe | null>(null);
	if (!recipes.length) return <EmptyState icon={Utensils} title="No recipes yet" description="Ask the assistant for meal ideas that fit your targets; it saves them here with exact macros." />;
	return (
		<>
			<ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
				{recipes.map((r) => (
					<li key={r.id}>
						<Card className="h-full gap-2 py-4">
							<CardContent className="space-y-2 px-4 text-sm">
								<button type="button" onClick={() => setOpen(r)} className="text-left font-semibold outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50">
									{r.title}
								</button>
								<p className="text-xs text-muted-foreground">
									{r.servings} {r.servings === 1 ? "portion" : "portions"} · per portion <MacroLine m={r.macros.per_portion} />
								</p>
								<div className="flex flex-wrap gap-1.5">
									{r.total_minutes != null && (
										<Badge variant="outline" className="gap-1 font-normal">
											<Clock className="size-3" aria-hidden="true" /> {r.total_minutes} min
										</Badge>
									)}
									{r.freezer_friendly && (
										<Badge variant="outline" className="gap-1 font-normal">
											<Snowflake className="size-3" aria-hidden="true" /> Freezes
										</Badge>
									)}
									{r.lunchbox_friendly && (
										<Badge variant="outline" className="gap-1 font-normal">
											<Briefcase className="size-3" aria-hidden="true" /> Lunchbox
										</Badge>
									)}
									{r.rating != null && <Badge variant="secondary">{"★".repeat(r.rating)}</Badge>}
								</div>
							</CardContent>
						</Card>
					</li>
				))}
			</ul>
			{open && <RecipeDialog recipe={open} onClose={() => setOpen(null)} />}
		</>
	);
}

export function RecipeDialog({ recipe: r, onClose }: { recipe: Recipe; onClose: () => void }) {
	return (
		<Dialog open onOpenChange={(o) => !o && onClose()}>
			<DialogBackdrop className={dialogBackdropClass} />
			<DialogContent className={`${dialogContentClass} max-w-lg`}>
				<div>
					<DialogTitle className="text-lg font-semibold">{r.title}</DialogTitle>
					<DialogDescription className="text-sm text-muted-foreground">
						{r.servings} portions{r.prep_minutes != null && ` · ${r.prep_minutes} min prep`}
						{r.cook_minutes != null && ` · ${r.cook_minutes} min cooking`}
					</DialogDescription>
				</div>
				<p className="rounded-lg bg-muted/50 p-2 text-sm">
					Per portion: <MacroLine m={r.macros.per_portion} />
				</p>
				<section>
					<h3 className="mb-1 text-sm font-semibold">Ingredients</h3>
					<ul className="space-y-0.5 text-sm">
						{r.ingredients.map((i) => (
							<li key={i.ingredient_id} className="flex justify-between gap-3">
								<span>
									{i.name}
									{i.note && <span className="text-muted-foreground">, {i.note}</span>}
									{i.optional && <span className="text-muted-foreground"> (optional)</span>}
								</span>
								<span className="shrink-0 text-muted-foreground tabular-nums">{i.display_qty ?? `${i.grams} g`}</span>
							</li>
						))}
					</ul>
				</section>
				<section>
					<h3 className="mb-1 text-sm font-semibold">Steps</h3>
					<ol className="list-decimal space-y-1 pl-5 text-sm">
						{r.steps.map((s, i) => (
							<li key={i}>
								{s.text}
								{s.minutes != null && <span className="text-muted-foreground"> ({s.minutes} min)</span>}
							</li>
						))}
					</ol>
				</section>
				{r.nutrition_source && <p className="text-xs text-muted-foreground">{r.nutrition_source}</p>}
				<div className="flex justify-end gap-2">
					<a href={href("/meals/cook", { recipe: r.id })} className="inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-sm font-medium hover:bg-muted">
						<ChefHat className="size-4" aria-hidden="true" /> Cook this
					</a>
					<DialogClose render={<Button variant="outline" />}>Close</DialogClose>
				</div>
			</DialogContent>
		</Dialog>
	);
}
