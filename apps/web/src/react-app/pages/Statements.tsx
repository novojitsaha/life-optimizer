import type { ColumnDef } from "@tanstack/react-table";
import { FileUp, Layers, Loader2, Trash2, CircleAlert, CircleCheck, FileText, ListChecks } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { CategoryBadge } from "@/components/category-badge";
import { DataTable, SortHeader } from "@/components/data-table";
import { Button as SdkButton } from "@/components/life/ui";
import { PageHeader } from "@/components/page-header";
import { deleteStatement, getStatement, listStatements, uploadStatement } from "@/api";
import { formatDate, money } from "@/format";
import { PdfError, preparePdf } from "@/pdf";
import { cn } from "@/lib/utils";
import { href, navigate } from "@/router";
import type { Statement, StatementWithTransactions, Transaction } from "@life-optimizer/shared/api";

const POLL_MS = 2500;

/** "41 already present, 12 new" for statements that overlap earlier ones. */
export function overlapText(s: Statement): string | null {
	if (s.status !== "done" || s.transaction_count === null || s.inserted_count === null) return null;
	const present = s.transaction_count - s.inserted_count;
	if (present <= 0) return null;
	return `Overlaps with an earlier statement: ${present} ${present === 1 ? "transaction" : "transactions"} already present, ${s.inserted_count} new`;
}

export function Statements() {
	const [statements, setStatements] = useState<Statement[] | null>(null);
	const [loadFailed, setLoadFailed] = useState(false);
	const [selected, setSelected] = useState<string | null>(null);
	const [toDelete, setToDelete] = useState<Statement | null>(null);

	const [revision, setRevision] = useState(0);
	const refresh = useCallback(() => setRevision((value) => value + 1), []);
	useEffect(() => {
		let cancelled = false;
		listStatements().then(
			(rows) => {
				if (cancelled) return;
				setStatements(rows);
				setLoadFailed(false);
			},
			() => !cancelled && setLoadFailed(true),
		);
		return () => { cancelled = true; };
	}, [revision]);
	const busy = statements?.some((s) => s.status === "uploaded" || s.status === "processing") ?? false;
	const toReview = statements?.filter((s) => s.status === "review") ?? [];
	useEffect(() => {
		if (!busy) return;
		const t = setInterval(refresh, POLL_MS);
		return () => clearInterval(t);
	}, [busy, refresh]);

	const openStatement = useCallback((s: Statement) => {
		if (s.status === "done") setSelected(s.id);
		if (s.status === "review") navigate("/statements/review", { id: s.id });
	}, []);

	const columns = useMemo<ColumnDef<Statement, unknown>[]>(
		() => [
			{
				accessorKey: "filename",
				header: ({ column }) => <SortHeader column={column} title="File" />,
				cell: ({ row }) => {
					const s = row.original;
					const overlap = overlapText(s);
					return (
						<div className="max-w-[360px] space-y-1">
							{s.status === "done" || s.status === "review" ? (
								<SdkButton
									variant="link"
									className="block h-auto max-w-full truncate p-0 text-left"
									onClick={(event) => {
										event.stopPropagation();
										openStatement(s);
									}}
								>
									{s.filename}
								</SdkButton>
							) : <div className="truncate font-medium">{s.filename}</div>}
							{overlap && (
								<p className="flex items-center gap-1 text-xs text-muted-foreground">
									<Layers className="size-3" /> {overlap}
								</p>
							)}
							{s.warning && <p className="text-xs text-warning">⚠ {s.warning}</p>}
							{s.error && <p className="text-xs text-destructive">{s.error}</p>}
						</div>
					);
				},
				enableHiding: false,
			},
			{ accessorKey: "bank", header: "Bank", cell: ({ row }) => row.original.bank ?? "—" },
			{
				id: "period",
				header: "Period",
				accessorFn: (s) => s.period_start ?? "",
				cell: ({ row }) =>
					row.original.period_start ? (
						<span className="whitespace-nowrap">
							{formatDate(row.original.period_start)} – {formatDate(row.original.period_end)}
						</span>
					) : (
						"—"
					),
			},
			{
				accessorKey: "transaction_count",
				header: ({ column }) => <SortHeader column={column} title="Transactions" align="right" />,
				cell: ({ row }) => (
					<div className="text-right tabular-nums">{row.original.status === "done" || row.original.status === "review" ? row.original.transaction_count : "—"}</div>
				),
				meta: { className: "text-right" },
			},
			{
				accessorKey: "status",
				header: "Status",
				cell: ({ row }) => <StatusBadge s={row.original} />,
				enableHiding: false,
			},
			{
				accessorKey: "uploaded_at",
				header: ({ column }) => <SortHeader column={column} title="Uploaded" />,
				cell: ({ row }) => <span className="whitespace-nowrap">{formatDate(row.original.uploaded_at.slice(0, 10))}</span>,
			},
			{
				id: "delete",
				header: () => <span className="sr-only">Delete</span>,
				cell: ({ row }) => (
					<Button
						variant="ghost"
						size="icon"
						className="size-7"
						aria-label={`Delete ${row.original.filename}`}
						onClick={(e) => {
							e.stopPropagation();
							setToDelete(row.original);
						}}
					>
						<Trash2 />
					</Button>
				),
				enableHiding: false,
			},
		],
		[openStatement],
	);

	return (
		<div className="stagger space-y-4 md:space-y-5">
			<PageHeader
				title="Statements"
				description="Upload PDF statements. Transactions you’ve already imported are counted once."
				className="animate-none"
			/>
			<Upload onUploaded={refresh} />
			{toReview.length > 0 && (
				<Alert className="animate-rise">
					<ListChecks />
					<AlertDescription className="flex flex-wrap items-center gap-x-3 gap-y-2">
						<span className="mr-auto">
							{toReview.length === 1
								? `${toReview[0].filename} is analyzed. Check its categories, then confirm to save its transactions.`
								: `${toReview.length} statements are analyzed. Check their categories, then confirm to save their transactions.`}
						</span>
						<Button size="sm" asChild>
							<a href={href("/statements/review", { id: toReview[toReview.length - 1].id })}>Review{toReview.length > 1 ? " oldest" : ""}</a>
						</Button>
					</AlertDescription>
				</Alert>
			)}
			<Card>
				<CardHeader>
					<CardTitle>Uploaded statements</CardTitle>
					<CardDescription>Open a statement to review categories or see transactions.</CardDescription>
				</CardHeader>
				<CardContent>
					{loadFailed && (
						<Alert className="mb-3">
							<CircleAlert className="text-warning" />
							<AlertDescription className="flex flex-wrap items-center justify-between gap-2">
								{statements ? "Couldn’t refresh statements. Showing the last available list." : "Couldn’t load your statements."}
								<SdkButton variant="outline" size="sm" onClick={refresh}>Try again</SdkButton>
							</AlertDescription>
						</Alert>
					)}
					{(!loadFailed || statements) && (
						<DataTable
							columns={columns}
							data={statements ?? []}
							initialSorting={[{ id: "uploaded_at", desc: true }]}
							initialHidden={{ uploaded_at: true }}
							onRowClick={openStatement}
							empty={statements ? "No statements yet." : "Loading…"}
						/>
					)}
				</CardContent>
			</Card>
			<StatementSheet id={selected} onClose={() => setSelected(null)} />
			<Dialog open={!!toDelete} onOpenChange={(o) => !o && setToDelete(null)}>
				<DialogContent>
					<DialogHeader>
						<DialogTitle>Delete {toDelete?.filename}?</DialogTitle>
						<DialogDescription>
							The PDF and the transactions that only appear in this statement are deleted. Transactions that another uploaded statement also
							contains are kept. This can't be undone.
						</DialogDescription>
					</DialogHeader>
					<DialogFooter>
						<Button variant="outline" onClick={() => setToDelete(null)}>
							Cancel
						</Button>
						<Button
							variant="destructive"
							onClick={async () => {
								if (!toDelete) return;
								try {
									const r = await deleteStatement(toDelete.id);
									toast.success(`Statement deleted, with ${r.deleted_transactions} transactions no other statement contains.`);
									setToDelete(null);
									refresh();
								} catch (e) {
									toast.error((e as Error).message);
								}
							}}
						>
							Delete
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>
		</div>
	);
}

function StatusBadge({ s }: { s: Statement }) {
	const how = s.extraction_method?.startsWith("parser:")
		? `Read by the ${s.extraction_method.slice(7)} parser (no AI); AI only for categories`
		: s.extraction_method === "vision"
			? "Scanned PDF read with AI (OCR)"
			: "Read with AI";
	switch (s.status) {
		case "uploaded":
			return <Badge variant="secondary">Queued</Badge>;
		case "processing":
			return (
				<Badge variant="secondary">
					<Loader2 className="animate-spin" /> Processing
				</Badge>
			);
		case "review":
			return (
				<Badge variant="outline" className="border-transparent bg-[color-mix(in_oklch,var(--warning)_15%,transparent)] text-warning" title="Analyzed. Check the categories, then confirm to save.">
					<ListChecks /> Needs review
				</Badge>
			);
		case "done":
			return (
				<Badge variant="outline" className="border-transparent bg-[color-mix(in_oklch,var(--positive)_13%,transparent)] text-positive" title={how}>
					{s.extraction_method === "vision" ? "Done (OCR)" : s.extraction_method?.startsWith("parser:") ? "Done (parsed)" : "Done"}
				</Badge>
			);
		case "failed":
			return <Badge variant="destructive">Failed</Badge>;
	}
}

interface UploadItem {
	key: string;
	name: string;
	state: "reading" | "uploading" | "done" | "error";
	message?: string;
}

function Upload({ onUploaded }: { onUploaded: () => void }) {
	const [items, setItems] = useState<UploadItem[]>([]);
	const [dragging, setDragging] = useState(false);
	const input = useRef<HTMLInputElement>(null);
	const update = (key: string, patch: Partial<UploadItem>) => setItems((l) => l.map((i) => (i.key === key ? { ...i, ...patch } : i)));

	const handleFiles = async (files: File[]) => {
		const queued = files.map((file) => ({ file, key: crypto.randomUUID() }));
		setItems((l) => [...queued.map(({ file, key }) => ({ key, name: file.name, state: "reading" as const })), ...l]);
		for (const { file, key } of queued) {
			try {
				const prepared = await preparePdf(file);
				update(key, { state: "uploading", message: prepared.pageImages.length ? `Scanned PDF: sending ${prepared.pageImages.length} page image(s) for OCR` : undefined });
				await uploadStatement(file, prepared);
				update(key, { state: "done", message: "Uploaded. Once it's analyzed you can review the categories before anything is saved." });
				onUploaded();
			} catch (err) {
				update(key, { state: "error", message: err instanceof PdfError ? `This file ${err.message}.` : (err as Error).message });
			}
		}
	};

	return (
		<Card>
			<CardContent className="space-y-3">
				<div
					role="button"
					tabIndex={0}
					className={cn(
						"group/drop flex cursor-pointer flex-col items-center gap-2 rounded-xl border-2 border-dashed px-4 py-10 text-center transition-all duration-300 hover:border-primary/60 hover:bg-primary/[0.03] focus-visible:border-primary focus-visible:outline-none",
						dragging && "scale-[1.01] border-primary bg-primary/[0.06] shadow-lg shadow-primary/10",
					)}
					onClick={() => input.current?.click()}
					onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && input.current?.click()}
					onDragOver={(e) => {
						e.preventDefault();
						setDragging(true);
					}}
					onDragLeave={() => setDragging(false)}
					onDrop={(e) => {
						e.preventDefault();
						setDragging(false);
						void handleFiles([...e.dataTransfer.files]);
					}}
				>
					<span
						className={cn(
							"brand-gradient mb-1 flex size-12 items-center justify-center rounded-2xl text-white shadow-lg shadow-primary/25 transition-transform duration-500 ease-[var(--ease-spring)] group-hover/drop:-translate-y-1 group-hover/drop:scale-105",
							dragging && "-translate-y-1.5 scale-110",
						)}
					>
						<FileUp className="size-6" />
					</span>
					<p className="font-medium">{dragging ? "Drop to upload" : "Drop PDF statements here"}</p>
					<p className="text-sm text-muted-foreground">or click to choose files · PDF only, up to 10 MB each</p>
					<input
						ref={input}
						type="file"
						accept="application/pdf,.pdf"
						multiple
						hidden
						onChange={(e) => {
							void handleFiles([...(e.target.files ?? [])]);
							e.target.value = "";
						}}
					/>
				</div>
				{items.length > 0 && (
					<ul className="space-y-1.5 text-sm">
						{items.map((i) => (
							<li key={i.key} className="animate-rise flex items-start gap-2.5 rounded-lg bg-muted/50 px-3 py-2">
								{i.state === "error" ? (
									<CircleAlert className="mt-0.5 size-4 shrink-0 text-destructive" />
								) : i.state === "done" ? (
									<CircleCheck className="animate-pop mt-0.5 size-4 shrink-0 text-positive" />
								) : (
									<Loader2 className="mt-0.5 size-4 shrink-0 animate-spin text-primary" />
								)}
								<FileText className="mt-0.5 hidden size-4 shrink-0 text-muted-foreground sm:block" />
								<span className="font-medium break-all">{i.name}</span>
								<span className={i.state === "error" ? "text-destructive" : "text-muted-foreground"}>
									{i.state === "reading" && "Reading PDF…"}
									{i.state === "uploading" && "Uploading…"}
									{i.message && ` ${i.message}`}
								</span>
							</li>
						))}
					</ul>
				)}
			</CardContent>
		</Card>
	);
}

const txColumns: ColumnDef<Transaction, unknown>[] = [
	{ accessorKey: "date", header: ({ column }) => <SortHeader column={column} title="Date" />, cell: ({ row }) => <span className="whitespace-nowrap">{formatDate(row.original.date)}</span> },
	{ accessorKey: "merchant", header: "Merchant", cell: ({ row }) => row.original.merchant ?? "—" },
	{ accessorKey: "category", header: "Category", cell: ({ row }) => <CategoryBadge category={row.original.category} /> },
	{
		accessorKey: "amount",
		header: ({ column }) => <SortHeader column={column} title="Amount" align="right" />,
		cell: ({ row }) => <div className={cn("text-right tabular-nums", row.original.amount > 0 && "text-positive")}>{money(row.original.amount, row.original.currency)}</div>,
		meta: { className: "text-right" },
	},
];

function StatementSheet({ id, onClose }: { id: string | null; onClose: () => void }) {
	const [data, setData] = useState<StatementWithTransactions | null>(null);
	useEffect(() => {
		if (!id) return;
		let cancelled = false;
		getStatement(id).then(
			(d) => !cancelled && setData(d),
			(e: Error) => toast.error(e.message),
		);
		return () => {
			cancelled = true;
			setData(null);
		};
	}, [id]);
	const c = data?.currency ?? "EUR";
	const totalIn = data?.transactions.filter((t) => t.amount > 0).reduce((a, t) => a + t.amount, 0) ?? 0;
	const totalOut = data?.transactions.filter((t) => t.amount < 0).reduce((a, t) => a + t.amount, 0) ?? 0;
	return (
		<Sheet open={!!id} onOpenChange={(o) => !o && onClose()}>
			<SheetContent className="w-full overflow-y-auto sm:max-w-2xl">
				<SheetHeader>
					<SheetTitle className="break-all">{data?.filename ?? "Loading…"}</SheetTitle>
					<SheetDescription>
						{data ? `${data.bank ?? "Unknown bank"} · ${data.account_iban_or_name ?? "unknown account"} · ${formatDate(data.period_start)} – ${formatDate(data.period_end)}` : ""}
					</SheetDescription>
				</SheetHeader>
				{data && (
					<div className="space-y-4 px-4 pb-6">
						<dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
							{[
								["Opening", data.opening_balance !== null ? money(data.opening_balance, c) : "—"],
								["Money in", money(totalIn, c)],
								["Money out", money(totalOut, c)],
								["Closing", data.closing_balance !== null ? money(data.closing_balance, c) : "—"],
							].map(([k, v]) => (
								<div key={k} className="rounded-lg border p-3">
									<dt className="text-xs text-muted-foreground">{k}</dt>
									<dd className="font-medium tabular-nums">{v}</dd>
								</div>
							))}
						</dl>
						{overlapText(data) && (
							<Alert>
								<Layers />
								<AlertDescription>{overlapText(data)}. All of them are listed here.</AlertDescription>
							</Alert>
						)}
						<DataTable columns={txColumns} data={data.transactions} initialSorting={[{ id: "date", desc: false }]} />
					</div>
				)}
			</SheetContent>
		</Sheet>
	);
}
