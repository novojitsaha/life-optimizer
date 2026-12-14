// Saved recipes with per-portion kcal and macros. Tapping one opens a sheet
// with its ingredients and steps, a star rating, archive, and "Cook this".
// Recipes are written by the assistant in the chat.
import { router } from "expo-router";
import { useState } from "react";
import { Pressable, View } from "react-native";
import type { Recipe } from "@life-optimizer/shared/meals";
import { updateRecipe } from "@/lib/api";
import { attempt, confirm, tick } from "@/lib/notify";
import { Badge, Button, Card, Divider, Empty, HStack, Sheet, Txt, VStack, useColors } from "@/ui";
import { chatHref } from "../links";

export const macroText = (m: Recipe["macros"]["per_portion"]) => `${m.kcal} kcal · ${m.protein_g} g protein · ${m.carbs_g} g carbs · ${m.fat_g} g fat`;

export function RecipeList({ recipes, onChange }: { recipes: Recipe[]; onChange: (r: Recipe[]) => void }) {
	const [open, setOpen] = useState<Recipe | null>(null);
	if (!recipes.length) {
		return (
			<Empty
				title="No recipes yet"
				body="Ask the assistant for meal ideas that fit your targets; it saves them here with exact macros."
				action={<Button title="Ask in chat" onPress={() => router.push(chatHref("Suggest a few recipes that fit my targets."))} />}
			/>
		);
	}
	const replace = (r: Recipe) => {
		onChange(r.archived ? recipes.filter((x) => x.id !== r.id) : recipes.map((x) => (x.id === r.id ? r : x)));
		setOpen(r.archived ? null : r);
	};
	return (
		<VStack>
			{recipes.map((r) => (
				<Card key={r.id} onPress={() => setOpen(r)} style={{ gap: 6 }}>
					<Txt variant="label">{r.title}</Txt>
					<Txt variant="caption" muted>
						{r.servings} {r.servings === 1 ? "portion" : "portions"} · per portion {macroText(r.macros.per_portion)}
					</Txt>
					<HStack wrap gap={6}>
						{r.total_minutes != null && <Badge>{r.total_minutes} min</Badge>}
						{r.freezer_friendly && <Badge>Freezes</Badge>}
						{r.lunchbox_friendly && <Badge>Lunchbox</Badge>}
						{r.rating != null && <Badge tone="primary">{"★".repeat(r.rating)}</Badge>}
					</HStack>
				</Card>
			))}
			{open && <RecipeSheet recipe={open} onClose={() => setOpen(null)} onChange={replace} />}
		</VStack>
	);
}

function RecipeSheet({ recipe: r, onClose, onChange }: { recipe: Recipe; onClose: () => void; onChange: (r: Recipe) => void }) {
	const c = useColors();
	const rate = (n: number) => {
		tick();
		const rating = r.rating === n ? null : n;
		void attempt(async () => onChange(await updateRecipe(r.id, { rating })));
	};
	const archive = () =>
		confirm("Archive recipe?", "It is no longer suggested for plans. The assistant can bring it back.", "Archive", () => {
			void attempt(async () => onChange(await updateRecipe(r.id, { archived: true })));
		});
	return (
		<Sheet visible title={r.title} onClose={onClose}>
			<VStack>
				<Txt variant="small" muted>
					{r.servings} portions{r.prep_minutes != null && ` · ${r.prep_minutes} min prep`}
					{r.cook_minutes != null && ` · ${r.cook_minutes} min cooking`}
				</Txt>
				{r.description && <Txt>{r.description}</Txt>}
				<View style={{ backgroundColor: c.muted, borderRadius: 10, padding: 10 }}>
					<Txt variant="small">Per portion: {macroText(r.macros.per_portion)}</Txt>
				</View>
				<View accessibilityLabel={`Rating ${r.rating ?? 0} of 5`} style={{ flexDirection: "row", gap: 8 }}>
					{[1, 2, 3, 4, 5].map((n) => (
						<Pressable key={n} onPress={() => rate(n)} accessibilityRole="button" accessibilityLabel={`${n} star${n > 1 ? "s" : ""}`} hitSlop={6}>
							<Txt style={{ fontSize: 26, color: (r.rating ?? 0) >= n ? c.warning : c.border }}>★</Txt>
						</Pressable>
					))}
				</View>
				<Button title="Cook this" onPress={() => {
					onClose();
					router.push({ pathname: "/meals/cook", params: { recipe: r.id } });
				}} />
				<Card style={{ gap: 6 }}>
					<Txt variant="heading">Ingredients</Txt>
					{r.ingredients.map((i) => (
						<HStack key={i.ingredient_id} style={{ justifyContent: "space-between", alignItems: "flex-start" }}>
							<Txt variant="small" style={{ flex: 1 }}>
								{i.name}
								{i.note && <Txt variant="small" muted>, {i.note}</Txt>}
								{i.optional && <Txt variant="small" muted> (optional)</Txt>}
							</Txt>
							<Txt variant="small" muted>{i.display_qty ?? `${i.grams} g`}</Txt>
						</HStack>
					))}
				</Card>
				<Card style={{ gap: 8 }}>
					<Txt variant="heading">Steps</Txt>
					{r.steps.map((s, i) => (
						<View key={i} style={{ gap: 8 }}>
							{i > 0 && <Divider />}
							<Txt variant="small">
								{i + 1}. {s.text}
								{s.minutes != null && <Txt variant="small" muted> ({s.minutes} min)</Txt>}
							</Txt>
						</View>
					))}
				</Card>
				{r.nutrition_source && <Txt variant="caption" muted>{r.nutrition_source}</Txt>}
				<Button title="Archive recipe" variant="ghost" onPress={archive} />
			</VStack>
		</Sheet>
	);
}
