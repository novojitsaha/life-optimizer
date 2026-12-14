// Review an analyzed statement before its transactions are saved: every
// transaction with its suggested category, which you can change. Changes stay
// in the browser until you confirm; only then are the transactions stored.
//
// Interaction: each new transaction has a category Select (Radix: Enter/Space
// or arrows open it, arrows move, Enter picks, Escape closes; the trigger is
// labelled with the transaction). The page owns the edits. A change offers,
// in a toast, to apply the same category to the merchant's other rows. A
// changed row shows "Changed" and an Undo button. Rows already saved from an
// overlapping statement keep their stored category and are read-only.
import type { ColumnDef } from "@tanstack/react-table";
import { ArrowLeft, Check, Layers, Loader2, Trash2, Undo2 } from "lucide-react";
import { createContext, use, useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CategoryBadge, CategoryDot } from "@/components/category-badge";
import { DataTable, SortHeader } from "@/components/data-table";
import { PageHeader } from "@/components/page-header";
import { confirmStatementReview, deleteStatement, getStatementReview } from "@/api";
import { formatDate, money } from "@/format";
import { type ReviewEdits, editable, sameMerchantRows, setCategories, shownCategory, toChanges } from "@/lib/review";
import { cn } from "@/lib/utils";
import { href, navigate } from "@/router";
import type { ReviewTransaction, StatementReview as Review } from "@life-optimizer/shared/api";
import { CATEGORIES, type Category } from "@life-optimizer/shared/categories";

interface EditState {
	edits: ReviewEdits;
	change: (row: ReviewTransaction, category: Category) => void;
}
// Columns read the edits from context so they stay stable (the table keeps its page).
const Edits = createContext<EditState>({ edits: {}, change: () => {} });

type Show = "new" | "saved";

export function StatementReview({ id }: { id: string | null }) {
	const [review, setReview] = useState<Review | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [edits, setEdits] = useState<ReviewEdits>({});
	const [show, setShow] = useState<Show>("new");
	const [query, setQuery] = useState("");
	const [saving, setSaving] = useState(false);
	const [discard, setDiscard] = useState(false);

	useEffect(() => {
		if (!id) return;
		let cancelled = false;
		getStatementReview(id).then(
			(r) => !cancelled && setReview(r),
			(e: Error) => !cancelled && setError(e.message),
		);
		return () => {
			cancelled = true;
		};
	}, [id]);

	const changed = Object.keys(edits).length;
	// Changes only live in this tab until confirmed: warn before closing it.
	useEffect(() => {
		if (!changed) return;
		const warn = (e: BeforeUnloadEvent) => e.preventDefault();
		window.addEventListener("beforeunload", warn);
		return () => window.removeEventListener("beforeunload", warn);
	}, [changed]);

	const rows = useMemo(() => review?.transactions ?? [], [review]);
	const change = useCallback(
		(row: ReviewTransaction, category: Category) => {
			const next = setCategories(edits, [row], category);
			setEdits(next);
			const others = sameMerchantRows(rows, row, next, category);
			if (!others.length) return;
			const name = row.merchant ?? row.description;
			const n = others.length;
			toast(`${name}: ${category}`, {
				id: "same-merchant",
				description: `${n} other ${name} ${n === 1 ? "transaction" : "transactions"} in this statement ${n === 1 ? "has" : "have"} a different category.`,
				action: { label: n === 1 ? "Apply to it too" : `Apply to all ${n}`, onClick: () => setEdits((cur) => setCategories(cur, others, category)) },
			});
		},
		[edits, rows],
	);

	const fresh = rows.filter(editable);
	const saved = rows.length - fresh.length;
	const q = query.trim().toLowerCase();
	const visible = rows.filter(
		(t) =>
			(show === "new" ? editable(t) : !editable(t)) &&
			(!q || `${t.merchant ?? ""} ${t.description} ${shownCategory(t, edits)}`.toLowerCase().includes(q)),
	);

	const confirm = async () => {
		if (!id) return;
		setSaving(true);
		try {
			const { inserted } = await confirmStatementReview(id, { changes: toChanges(edits) });
			setEdits({});
			toast.success(`Saved ${inserted} ${inserted === 1 ? "transaction" : "transactions"}${changed ? `, with ${changed} ${changed === 1 ? "category" : "categories"} you changed` : ""}.`);
			navigate("/statements");
		} catch (e) {
			toast.error((e as Error).message);
		} finally {
			setSaving(false);
		}
	};

	const remove = async () => {
		if (!id) return;
		try {
			await deleteStatement(id);
			setEdits({});
			toast.success("Statement discarded. Nothing was saved.");
			navigate("/statements");
		} catch (e) {
			toast.error((e as Error).message);
		}
	};

	const back = (
		<Button variant="ghost" size="sm" asChild className="-ml-2">
			<a href={href("/statements")}>
				<ArrowLeft /> Statements
			</a>
		</Button>
	);

	if (!id || error) {
		return (
			<div className="space-y-4">
				{back}
				<Alert>
					<AlertDescription>{error ?? "No statement selected."}</AlertDescription>
				</Alert>
			</div>
		);
	}
	if (!review) {
		return (
			<div className="flex items-center gap-2 text-sm text-muted-foreground">
				<Loader2 className="size-4 animate-spin" /> Loading review…
			</div>
		);
	}

	const c = review.currency ?? "EUR";
	return (
		<div className="stagger space-y-4 pb-24 md:space-y-5">
			{back}
			<PageHeader
				title="Review categories"
				description="Check the category of each transaction before it's saved. Nothing from this statement is in your data until you confirm."
				className="animate-none"
			/>
			<Card>
				<CardHeader>
					<CardTitle className="break-all">{review.filename}</CardTitle>
					<CardDescription>
						{review.bank ?? "Unknown bank"} · {review.account_iban_or_name ?? "unknown account"} · {formatDate(review.period_start)} –{" "}
						{formatDate(review.period_end)}
					</CardDescription>
				</CardHeader>
				<CardContent className="space-y-4">
					<dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
						{[
							["To save", String(fresh.length)],
							["Already saved", String(saved)],
							["Money in", money(fresh.filter((t) => t.amount > 0).reduce((a, t) => a + t.amount, 0), c)],
							["Money out", money(fresh.filter((t) => t.amount < 0).reduce((a, t) => a + t.amount, 0), c)],
						].map(([k, v]) => (
							<div key={k} className="rounded-lg border p-3">
								<dt className="text-xs text-muted-foreground">{k}</dt>
								<dd className="font-medium tabular-nums">{v}</dd>
							</div>
						))}
					</dl>
					{review.warning && (
						<Alert>
							<AlertDescription className="text-warning">⚠ {review.warning}</AlertDescription>
						</Alert>
					)}
					{saved > 0 && (
						<Alert>
							<Layers />
							<AlertDescription>
								{saved === 1 ? "1 transaction is" : `${saved} transactions are`} already saved from an overlapping statement and{" "}
								{saved === 1 ? "keeps its" : "keep their"} category.
								Change those on the Transactions page.
							</AlertDescription>
						</Alert>
					)}
					<Edits value={{ edits, change }}>
						<DataTable
							columns={columns}
							data={visible}
							pageSize={50}
							initialSorting={[{ id: "date", desc: false }]}
							empty={q ? "No transactions match." : "Nothing here."}
							getRowClassName={(t) => cn(edits[t.index] && "bg-primary/[0.04]", !editable(t) && "text-muted-foreground")}
							toolbar={
								<>
									{saved > 0 && (
										<div className="flex gap-1" role="group" aria-label="Show">
											<Button size="sm" variant={show === "new" ? "secondary" : "ghost"} aria-pressed={show === "new"} onClick={() => setShow("new")}>
												To save ({fresh.length})
											</Button>
											<Button size="sm" variant={show === "saved" ? "secondary" : "ghost"} aria-pressed={show === "saved"} onClick={() => setShow("saved")}>
												Already saved ({saved})
											</Button>
										</div>
									)}
									<Input
										value={query}
										onChange={(e) => setQuery(e.target.value)}
										placeholder="Filter by merchant or category"
										aria-label="Filter transactions"
										className="h-8 w-full sm:w-64"
									/>
								</>
							}
						/>
					</Edits>
				</CardContent>
			</Card>

			<div className="sticky bottom-4 z-10 flex flex-wrap items-center gap-2 rounded-xl border bg-background/90 p-3 shadow-lg backdrop-blur-xl">
				<p className="mr-auto text-sm text-muted-foreground" aria-live="polite">
					{changed ? `${changed} ${changed === 1 ? "category" : "categories"} changed` : "No changes yet"}
				</p>
				<Button variant="ghost" size="sm" onClick={() => setDiscard(true)} disabled={saving}>
					<Trash2 /> Discard statement
				</Button>
				{changed > 0 && (
					<Button variant="outline" size="sm" onClick={() => setEdits({})} disabled={saving}>
						<Undo2 /> Reset changes
					</Button>
				)}
				<Button size="sm" onClick={confirm} disabled={saving}>
					{saving ? <Loader2 className="animate-spin" /> : <Check />}
					Confirm and save {fresh.length} {fresh.length === 1 ? "transaction" : "transactions"}
				</Button>
			</div>

			<Dialog open={discard} onOpenChange={setDiscard}>
				<DialogContent>
					<DialogHeader>
						<DialogTitle>Discard {review.filename}?</DialogTitle>
						<DialogDescription>The PDF is deleted and none of its transactions are saved. You can upload it again later.</DialogDescription>
					</DialogHeader>
					<DialogFooter>
						<Button variant="outline" onClick={() => setDiscard(false)}>
							Cancel
						</Button>
						<Button variant="destructive" onClick={remove}>
							Discard
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>
		</div>
	);
}

function CategoryCell({ t }: { t: ReviewTransaction }) {
	const { edits, change } = use(Edits);
	if (!editable(t)) {
		return (
			<span className="inline-flex items-center gap-2">
				<CategoryBadge category={shownCategory(t, edits)} />
				<Badge variant="outline" className="text-[10px] font-normal">
					Already saved
				</Badge>
			</span>
		);
	}
	const category = shownCategory(t, edits);
	const isChanged = edits[t.index] !== undefined;
	return (
		<div className="flex items-center gap-1.5">
			<Select value={category} onValueChange={(v) => change(t, v as Category)}>
				<SelectTrigger size="sm" className="h-7 w-[180px] text-xs" aria-label={`Category for ${t.merchant ?? t.description} on ${formatDate(t.date)}`}>
					<SelectValue />
				</SelectTrigger>
				<SelectContent>
					{CATEGORIES.map((c) => (
						<SelectItem key={c} value={c}>
							<CategoryDot category={c} /> {c}
						</SelectItem>
					))}
				</SelectContent>
			</Select>
			{isChanged ? (
				<>
					<Badge variant="secondary" className="text-[10px]" title={`Suggested: ${t.category}`}>
						Changed
					</Badge>
					<Button variant="ghost" size="icon" className="size-7" aria-label={`Undo: back to ${t.category}`} onClick={() => change(t, t.category)}>
						<Undo2 />
					</Button>
				</>
			) : (
				t.category_source === "user" && (
					<span className="text-xs text-muted-foreground" title="From your rule for this merchant">
						your rule
					</span>
				)
			)}
		</div>
	);
}

const columns: ColumnDef<ReviewTransaction, unknown>[] = [
	{
		accessorKey: "date",
		header: ({ column }) => <SortHeader column={column} title="Date" />,
		cell: ({ row }) => <span className="whitespace-nowrap">{formatDate(row.original.date)}</span>,
	},
	{
		id: "merchant",
		header: "Merchant",
		accessorFn: (t) => t.merchant ?? t.description,
		cell: ({ row }) => (
			<div className="max-w-[320px] min-w-0">
				<div className="truncate font-medium">{row.original.merchant ?? "—"}</div>
				<div className="truncate text-xs text-muted-foreground" title={row.original.description}>
					{row.original.description}
				</div>
			</div>
		),
		enableHiding: false,
	},
	{
		accessorKey: "amount",
		header: ({ column }) => <SortHeader column={column} title="Amount" align="right" />,
		cell: ({ row }) => (
			<div className={cn("text-right whitespace-nowrap tabular-nums", row.original.amount > 0 && "text-positive")}>
				{money(row.original.amount, row.original.currency)}
			</div>
		),
		meta: { className: "text-right" },
		enableHiding: false,
	},
	{
		id: "category",
		header: () => "Category",
		cell: ({ row }) => <CategoryCell t={row.original} />,
		enableHiding: false,
	},
];
