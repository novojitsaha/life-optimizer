// The Pantry tab: scan a receipt (camera, photo library or the AH app's PDF)
// to stock the pantry and tick the grocery list; what's at home by place with
// use-by dates; what runs out before this week's planned meals; and the
// freezer buffer. "Used up" removes a pantry row; deleting a receipt takes
// back the stock it added. Adding or correcting items happens in the chat.
import * as DocumentPicker from "expo-document-picker";
import * as ImagePicker from "expo-image-picker";
import { router } from "expo-router";
import { useState } from "react";
import { Alert, View } from "react-native";
import type { PantryItem, Receipt } from "@life-optimizer/shared/meals";
import { deleteReceipt, getPantry, listReceipts, updatePantryItem, uploadReceipt, type PickedFile } from "@/lib/api";
import { addDays, shortDate } from "@/lib/dates";
import { money } from "@/lib/format";
import { attempt, confirm, showError, success } from "@/lib/notify";
import { useLoad } from "@/lib/use-load";
import { Badge, Button, Card, Divider, ErrorBox, HStack, Icon, Loading, ProgressBar, Txt, VStack, useColors } from "@/ui";
import { chatHref } from "../links";

const PLACES: { key: PantryItem["location"]; label: string; ios: "refrigerator" | "snowflake" | "cabinet"; android: "kitchen" | "ac_unit" | "shelves" }[] = [
	{ key: "fridge", label: "Fridge", ios: "refrigerator", android: "kitchen" },
	{ key: "freezer", label: "Freezer", ios: "snowflake", android: "ac_unit" },
	{ key: "pantry", label: "Cupboard", ios: "cabinet", android: "shelves" },
];
const amount = (q: number, unit: PantryItem["unit"]) => (unit === "piece" ? `${q} pcs` : q >= 1000 ? `${(q / 1000).toFixed(1)} ${unit === "g" ? "kg" : "l"}` : `${Math.round(q)} ${unit}`);

async function pickImage(camera: boolean): Promise<PickedFile | null> {
	const perm = camera ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
	if (!perm.granted) throw new Error(camera ? "Camera access is off. Turn it on in the system settings." : "Photo access is off. Turn it on in the system settings.");
	const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ["images"], quality: 0.7 };
	const r = camera ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
	if (r.canceled || !r.assets[0]) return null;
	const a = r.assets[0];
	return { uri: a.uri, name: a.fileName ?? "receipt.jpg", mimeType: a.mimeType ?? "image/jpeg" };
}

async function pickPdf(): Promise<PickedFile | null> {
	const r = await DocumentPicker.getDocumentAsync({ type: "application/pdf", copyToCacheDirectory: true });
	if (r.canceled || !r.assets[0]) return null;
	const a = r.assets[0];
	if ((a.size ?? 0) > 25 * 1024 * 1024) throw new Error("That file is too large.");
	return { uri: a.uri, name: a.name, mimeType: a.mimeType ?? "application/pdf" };
}

export function PantryView() {
	const c = useColors();
	const pantry = useLoad(() => getPantry(), []);
	const receipts = useLoad(() => listReceipts(), []);
	const [busy, setBusy] = useState(false);

	const reload = () => {
		void pantry.reload();
		void receipts.reload();
	};

	const upload = async (get: () => Promise<PickedFile | null>) => {
		try {
			const file = await get();
			if (!file) return;
			setBusy(true);
			const r = await uploadReceipt(file);
			const added = r.lines.filter((l) => l.added).length;
			const unmatched = r.lines.filter((l) => !l.ingredient_id).length;
			success();
			Alert.alert("Receipt read", `${r.lines.length} lines, ${added} added to the pantry${unmatched ? `, ${unmatched} not matched` : ""}.`);
			reload();
		} catch (e) {
			showError(e);
		} finally {
			setBusy(false);
		}
	};
	const choose = () =>
		Alert.alert("Scan a receipt", "A photo of the paper receipt or the PDF from the AH app.", [
			{ text: "Take photo", onPress: () => void upload(() => pickImage(true)) },
			{ text: "Choose photo", onPress: () => void upload(() => pickImage(false)) },
			{ text: "Choose PDF", onPress: () => void upload(pickPdf) },
			{ text: "Cancel", style: "cancel" },
		]);

	const usedUp = async (i: PantryItem) => {
		if (pantry.data) pantry.setData({ ...pantry.data, items: pantry.data.items.filter((x) => x.id !== i.id) });
		if (!(await attempt(() => updatePantryItem(i.id, { quantity: 0 })))) reload();
	};
	const removeReceipt = (r: Receipt) =>
		confirm("Delete receipt?", "Its items are taken out of the pantry.", "Delete", () => {
			void attempt(() => deleteReceipt(r.id)).then((ok) => void (ok && reload()));
		});

	if (pantry.error) return <ErrorBox error={pantry.error} onRetry={pantry.reload} />;
	if (receipts.error) return <ErrorBox error={receipts.error} onRetry={receipts.reload} />;
	const status = pantry.data;
	if (!status || !receipts.data) return <Loading />;
	const runsOut = status.forecast.filter((f) => f.runs_out_on);
	const soon = addDays(status.today, 2);

	return (
		<VStack>
			<Card style={{ gap: 10 }}>
				<HStack>
					<Icon ios="doc.text.viewfinder" android="receipt_long" size={15} color={c.primary} />
					<Txt variant="heading">Scan a receipt</Txt>
				</HStack>
				<Txt variant="small" muted>Items go into the pantry, the grocery list is ticked off, and the payment is matched with your bank statement.</Txt>
				<Button title={busy ? "Reading the receipt…" : "Scan receipt"} loading={busy} disabled={busy} onPress={choose} icon={<Icon ios="camera" android="photo_camera" size={16} color={c.primaryForeground} />} />
				{receipts.data.slice(0, 6).map((r) => {
					const unmatched = r.lines.filter((l) => !l.ingredient_id);
					return (
						<View key={r.id} style={{ gap: 4 }}>
							<Divider />
							<HStack wrap>
								<Txt variant="label">{shortDate(r.purchased_at)}</Txt>
								{r.total != null && <Txt variant="small">{money(r.total)}</Txt>}
								{r.transaction_id ? <Badge tone="positive">Payment matched</Badge> : <Badge>Not in a statement yet</Badge>}
								<View style={{ flex: 1 }} />
								<Button title="Delete" variant="ghost" small onPress={() => removeReceipt(r)} />
							</HStack>
							<Txt variant="caption" muted>
								{r.lines.length - unmatched.length} of {r.lines.length} lines matched
								{unmatched.length > 0 && `: not matched ${unmatched.map((l) => l.name).slice(0, 4).join(", ")}${unmatched.length > 4 ? "…" : ""}`}
							</Txt>
						</View>
					);
				})}
			</Card>

			{PLACES.map(({ key, label, ios, android }) => {
				const items = status.items.filter((i) => i.location === key);
				return (
					<Card key={key} style={{ gap: 6 }}>
						<HStack>
							<Icon ios={ios} android={android} size={15} color={c.primary} />
							<Txt variant="heading">{label}</Txt>
							<Txt variant="small" muted>{items.length ? `${items.length} item${items.length > 1 ? "s" : ""}` : "Empty"}</Txt>
						</HStack>
						{items.map((i) => (
							<HStack key={i.id}>
								<View style={{ flex: 1 }}>
									<Txt numberOfLines={1}>{i.name}</Txt>
									{i.use_by && (
										<Txt variant="caption" tone={i.use_by <= soon ? "destructive" : undefined} muted={i.use_by > soon}>
											{i.use_by < status.today ? "expired " : "use by "}
											{shortDate(i.use_by, { day: "numeric", month: "short" })}
										</Txt>
									)}
								</View>
								<Txt variant="small" muted>{amount(i.quantity, i.unit)}</Txt>
								<Button title="Used up" variant="ghost" small onPress={() => usedUp(i)} />
							</HStack>
						))}
					</Card>
				);
			})}
			<Button title="Add or correct items in chat" variant="ghost" small style={{ alignSelf: "flex-start" }} onPress={() => router.push(chatHref("Update my pantry: "))} />

			<Card style={{ gap: 6 }}>
				<HStack>
					<Icon ios="exclamationmark.triangle" android="warning" size={15} color={c.warning} />
					<Txt variant="heading">Runs out this week</Txt>
				</HStack>
				<Txt variant="small" muted>Against the meals still planned</Txt>
				{runsOut.length === 0 ? (
					<Txt variant="small" muted>Nothing runs out before the planned meals.</Txt>
				) : (
					runsOut.map((f) => (
						<HStack key={f.ingredient_id} style={{ justifyContent: "space-between" }}>
							<Txt variant="small">{f.name}</Txt>
							<Txt variant="caption" muted>
								{shortDate(f.runs_out_on!)} · have {Math.round(f.have_grams)} g, need {Math.round(f.need_grams)} g
							</Txt>
						</HStack>
					))
				)}
			</Card>

			<Card style={{ gap: 6 }}>
				<HStack>
					<Icon ios="snowflake" android="ac_unit" size={15} color={c.primary} />
					<Txt variant="heading">Freezer buffer</Txt>
				</HStack>
				<Txt variant="small" muted>
					{status.freezer.portions} of {status.freezer.target} cooked portions in the freezer
					{status.freezer.short_by > 0 && `: cook ${status.freezer.short_by} extra to have a backup for busy days`}
				</Txt>
				<ProgressBar value={status.freezer.target ? Math.min(1, status.freezer.portions / status.freezer.target) : 1} />
				{status.freezer.boxes.map((b, i) => (
					<HStack key={i} style={{ justifyContent: "space-between" }}>
						<Txt variant="small">{b.title}</Txt>
						<Txt variant="caption" muted>
							×{b.portions_left}
							{b.use_by && ` · by ${shortDate(b.use_by, { day: "numeric", month: "short" })}`}
						</Txt>
					</HStack>
				))}
			</Card>
		</VStack>
	);
}
