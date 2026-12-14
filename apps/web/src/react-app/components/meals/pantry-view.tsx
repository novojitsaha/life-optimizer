// The Pantry tab: scan a receipt (photo or the AH app's PDF) to stock the
// pantry and tick the grocery list; what's at home by place with use-by dates;
// what runs out before this week's planned meals; and the freezer buffer.
//
// Interaction: the file input takes one file from the picker, a drop or a
// paste; choosing a file uploads it at once (photos are shrunk to a JPEG
// first). Progress and the result are announced politely. "Used up" removes a
// pantry row; "Delete" on a receipt takes back the stock it added. Adding or
// correcting items happens in the chat.
import { FileInput, FileInputDropzone, FileInputTrigger } from "@ui-sdk/react/file-input";
import { AlertTriangle, Camera, Landmark, MessageSquare, Receipt as ReceiptIcon, Refrigerator, Snowflake, Trash2, Warehouse } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import type { PantryItem, PantryStatus, Receipt } from "@life-optimizer/shared/meals";
import { deleteReceipt, getPantry, listReceipts, updatePantryItem, uploadReceipt } from "@/api";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/life/ui";
import { money } from "@/format";
import { shortDate } from "@/lib/dates";
import { href } from "@/router";
import { cn } from "@/lib/utils";

const PLACES: { key: PantryItem["location"]; label: string; icon: typeof Refrigerator }[] = [
	{ key: "fridge", label: "Fridge", icon: Refrigerator },
	{ key: "freezer", label: "Freezer", icon: Snowflake },
	{ key: "pantry", label: "Cupboard", icon: Warehouse },
];
const amount = (q: number, unit: PantryItem["unit"]) => (unit === "piece" ? `${q} pcs` : q >= 1000 ? `${(q / 1000).toFixed(1)} ${unit === "g" ? "kg" : "l"}` : `${Math.round(q)} ${unit}`);
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** Phone photos can be huge (and HEIC); send a JPEG at most 2000 px on the long side. */
async function shrink(file: File): Promise<File> {
	if (!file.type.startsWith("image/")) return file;
	try {
		const bmp = await createImageBitmap(file);
		const scale = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
		const canvas = document.createElement("canvas");
		canvas.width = Math.round(bmp.width * scale);
		canvas.height = Math.round(bmp.height * scale);
		canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
		const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/jpeg", 0.85));
		return blob ? new File([blob], "receipt.jpg", { type: "image/jpeg" }) : file;
	} catch {
		return file;
	}
}

export function PantryView() {
	const [status, setStatus] = useState<(PantryStatus & { today: string }) | null>(null);
	const [receipts, setReceipts] = useState<Receipt[] | null>(null);
	const [files, setFiles] = useState<File[]>([]);
	const [busy, setBusy] = useState(false);
	const [said, setSaid] = useState("");
	const load = useCallback(() => {
		getPantry().then(setStatus, (e: Error) => toast.error(e.message));
		listReceipts().then(setReceipts, (e: Error) => toast.error(e.message));
	}, []);
	useEffect(load, [load]);

	const upload = async (file: File) => {
		setBusy(true);
		setSaid("Reading the receipt…");
		try {
			const r = await uploadReceipt(await shrink(file));
			const added = r.lines.filter((l) => l.added).length;
			const unmatched = r.lines.filter((l) => !l.ingredient_id).length;
			const msg = `Receipt read: ${r.lines.length} lines, ${added} added to the pantry${unmatched ? `, ${unmatched} not matched` : ""}.`;
			setSaid(msg);
			toast.success(msg);
			load();
		} catch (e) {
			setSaid((e as Error).message);
			toast.error((e as Error).message);
		} finally {
			setBusy(false);
			setFiles([]);
		}
	};

	const usedUp = async (i: PantryItem) => {
		setStatus((s) => s && { ...s, items: s.items.filter((x) => x.id !== i.id) });
		try {
			await updatePantryItem(i.id, { quantity: 0 });
			setSaid(`${i.name} removed`);
		} catch (e) {
			toast.error((e as Error).message);
			load();
		}
	};

	const removeReceipt = async (r: Receipt) => {
		try {
			await deleteReceipt(r.id);
			toast.success("Receipt deleted; its items were taken out of the pantry");
			load();
		} catch (e) {
			toast.error((e as Error).message);
		}
	};

	if (!status || !receipts) return <Skeleton className="h-96" />;
	const runsOut = status.forecast.filter((f) => f.runs_out_on);
	const soon = addDays(status.today, 2);

	return (
		<div className="grid items-start gap-4 md:gap-5 lg:grid-cols-[3fr_2fr]">
			<div className="grid gap-4 md:gap-5">
				{PLACES.map(({ key, label, icon: Icon }) => {
					const items = status.items.filter((i) => i.location === key);
					return (
						<Card key={key}>
							<CardHeader>
								<CardTitle className="flex items-center gap-2">
									<Icon className="size-4 text-primary" aria-hidden="true" /> {label}
								</CardTitle>
								<CardDescription>{items.length ? `${items.length} item${items.length > 1 ? "s" : ""}` : "Empty"}</CardDescription>
							</CardHeader>
							{items.length > 0 && (
								<CardContent>
									<ul className="divide-y">
										{items.map((i) => (
											<li key={i.id} className="flex items-center gap-3 py-1.5 text-sm first:pt-0 last:pb-0">
												<span className="min-w-0 flex-1 truncate">{i.name}</span>
												{i.use_by && (
													<span className={cn("shrink-0 text-xs", i.use_by <= soon ? "font-medium text-destructive" : "text-muted-foreground")}>
														{i.use_by < status.today ? "expired " : "use by "}
														{shortDate(i.use_by, { day: "numeric", month: "short" })}
													</span>
												)}
												<span className="w-16 shrink-0 text-right text-muted-foreground tabular-nums">{amount(i.quantity, i.unit)}</span>
												<Button variant="ghost" size="sm" onClick={() => void usedUp(i)} aria-label={`${i.name} used up`}>
													Used up
												</Button>
											</li>
										))}
									</ul>
								</CardContent>
							)}
						</Card>
					);
				})}
				<a href={href("/chat", { q: "Update my pantry: " })} className="inline-flex items-center gap-1 text-sm font-medium text-primary underline-offset-4 hover:underline">
					<MessageSquare className="size-4" aria-hidden="true" /> Add or correct items in chat
				</a>
			</div>

			<div className="grid gap-4 md:gap-5">
				<Card>
					<CardHeader>
						<CardTitle className="flex items-center gap-2">
							<ReceiptIcon className="size-4 text-primary" aria-hidden="true" /> Scan a receipt
						</CardTitle>
						<CardDescription>A photo of the paper receipt or the PDF from the AH app. Items go into the pantry, the grocery list is ticked off, and the payment is matched with your bank statement.</CardDescription>
					</CardHeader>
					<CardContent>
						<FileInput
							accept={["image/*", ".pdf"]}
							maxSize={25 * 1024 * 1024}
							disabled={busy}
							value={files}
							onValueChange={(v) => {
								setFiles(v);
								if (v[0]) void upload(v[0]);
							}}
							onReject={(r) => toast.error(r[0]?.reasons.includes("file-type") ? "Choose a photo or a PDF." : "That file is too large.")}
						>
							<FileInputDropzone className="flex flex-col items-center gap-2 rounded-lg border border-dashed p-5 text-center text-sm text-muted-foreground data-dragging:border-primary data-drag-reject:border-destructive">
								<Camera className="size-5" aria-hidden="true" />
								<span>{busy ? "Reading the receipt…" : "Drop or paste a receipt here"}</span>
								<FileInputTrigger className="inline-flex h-8 items-center rounded-lg bg-primary px-3 font-medium text-primary-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50">
									Choose photo or PDF
								</FileInputTrigger>
							</FileInputDropzone>
						</FileInput>
						<p className="sr-only" aria-live="polite">
							{said}
						</p>
						{receipts.length > 0 && (
							<ul className="mt-4 space-y-2">
								{receipts.slice(0, 6).map((r) => {
									const unmatched = r.lines.filter((l) => !l.ingredient_id);
									return (
										<li key={r.id} className="rounded-lg border p-2.5 text-sm">
											<div className="flex items-center gap-2">
												<span className="font-medium">{shortDate(r.purchased_at)}</span>
												{r.total != null && <span className="tabular-nums">{money(r.total)}</span>}
												{r.transaction_id ? (
													<Badge variant="secondary" className="gap-1 font-normal">
														<Landmark className="size-3" aria-hidden="true" /> Payment matched
													</Badge>
												) : (
													<Badge variant="outline" className="font-normal">
														Payment not in a statement yet
													</Badge>
												)}
												<Button variant="ghost" size="icon" className="ml-auto" onClick={() => void removeReceipt(r)} aria-label={`Delete receipt of ${r.purchased_at}`}>
													<Trash2 />
												</Button>
											</div>
											<p className="text-xs text-muted-foreground">
												{r.lines.length - unmatched.length} of {r.lines.length} lines matched
												{unmatched.length > 0 && `: not matched ${unmatched.map((l) => l.name).slice(0, 4).join(", ")}${unmatched.length > 4 ? "…" : ""}`}
											</p>
										</li>
									);
								})}
							</ul>
						)}
					</CardContent>
				</Card>

				<Card>
					<CardHeader>
						<CardTitle className="flex items-center gap-2">
							<AlertTriangle className="size-4 text-amber-500" aria-hidden="true" /> Runs out this week
						</CardTitle>
						<CardDescription>Against the meals still planned</CardDescription>
					</CardHeader>
					<CardContent>
						{runsOut.length === 0 ? (
							<p className="text-sm text-muted-foreground">Nothing runs out before the planned meals.</p>
						) : (
							<ul className="space-y-1 text-sm">
								{runsOut.map((f) => (
									<li key={f.ingredient_id} className="flex justify-between gap-2">
										<span>{f.name}</span>
										<span className="text-muted-foreground">
											{shortDate(f.runs_out_on!)} · have {Math.round(f.have_grams)} g, need {Math.round(f.need_grams)} g
										</span>
									</li>
								))}
							</ul>
						)}
					</CardContent>
				</Card>

				<Card>
					<CardHeader>
						<CardTitle className="flex items-center gap-2">
							<Snowflake className="size-4 text-sky-500" aria-hidden="true" /> Freezer buffer
						</CardTitle>
						<CardDescription>
							{status.freezer.portions} of {status.freezer.target} cooked portions in the freezer
							{status.freezer.short_by > 0 && `: cook ${status.freezer.short_by} extra to have a backup for busy days`}
						</CardDescription>
						<Progress value={status.freezer.target ? Math.min(100, (status.freezer.portions / status.freezer.target) * 100) : 100} aria-label={`${status.freezer.portions} of ${status.freezer.target} freezer portions`} className="mt-1" />
					</CardHeader>
					{status.freezer.boxes.length > 0 && (
						<CardContent>
							<ul className="space-y-1 text-sm">
								{status.freezer.boxes.map((b, i) => (
									<li key={i} className="flex justify-between gap-2">
										<span>{b.title}</span>
										<span className="text-muted-foreground">
											×{b.portions_left}
											{b.use_by && ` · by ${shortDate(b.use_by, { day: "numeric", month: "short" })}`}
										</span>
									</li>
								))}
							</ul>
						</CardContent>
					)}
				</Card>
			</div>
		</div>
	);
}
