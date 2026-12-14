// Statements: upload bank statement PDFs, follow their processing, review
// analyzed ones, open done ones, delete.
import * as DocumentPicker from "expo-document-picker";
import { Stack, router } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";
import type { Statement } from "@life-optimizer/shared/api";
import { deleteStatement, listStatements, uploadStatement } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { attempt, confirm, showError, success } from "@/lib/notify";
import { useLoad } from "@/lib/use-load";
import { HeaderButton } from "@/components/nav";
import { Badge, Button, Card, Divider, Empty, HStack, Icon, Loaded, Screen, Txt, useColors } from "@/ui";

export function overlapText(s: Statement): string | null {
	if (s.status !== "done" || s.transaction_count === null || s.inserted_count === null) return null;
	const present = s.transaction_count - s.inserted_count;
	if (present <= 0) return null;
	return `Overlaps with an earlier statement: ${present} ${present === 1 ? "transaction" : "transactions"} already present, ${s.inserted_count} new`;
}

function StatusBadge({ s }: { s: Statement }) {
	switch (s.status) {
		case "uploaded":
			return <Badge>Queued</Badge>;
		case "processing":
			return <Badge tone="primary">Processing…</Badge>;
		case "review":
			return <Badge tone="warning">Needs review</Badge>;
		case "done":
			return <Badge tone="positive">{s.extraction_method === "vision" ? "Done (OCR)" : s.extraction_method?.startsWith("parser:") ? "Done (parsed)" : "Done"}</Badge>;
		case "failed":
			return <Badge tone="negative">Failed</Badge>;
	}
}

export default function StatementsScreen() {
	const c = useColors();
	const load = useLoad(() => listStatements(), []);
	const [uploading, setUploading] = useState<string[]>([]);
	const busy = load.data?.some((s) => s.status === "uploaded" || s.status === "processing") ?? false;
	const { reload } = load;
	useEffect(() => {
		if (!busy) return;
		const t = setInterval(() => void reload(), 2500);
		return () => clearInterval(t);
	}, [busy, reload]);
	const toReview = load.data?.filter((s) => s.status === "review") ?? [];
	const sorted = [...(load.data ?? [])].sort((a, b) => b.uploaded_at.localeCompare(a.uploaded_at));

	const pick = async () => {
		const r = await DocumentPicker.getDocumentAsync({ type: "application/pdf", multiple: true, copyToCacheDirectory: true });
		if (r.canceled) return;
		for (const a of r.assets) {
			if ((a.size ?? 0) > 10 * 1024 * 1024) {
				showError(new Error(`${a.name} is larger than 10 MB.`));
				continue;
			}
			setUploading((u) => [...u, a.name]);
			try {
				await uploadStatement({ uri: a.uri, name: a.name, mimeType: a.mimeType ?? "application/pdf" });
				success();
			} catch (e) {
				showError(e);
			} finally {
				setUploading((u) => u.filter((n) => n !== a.name));
				void load.reload();
			}
		}
	};

	return (
		<>
			<Stack.Screen options={{ title: "Statements", headerRight: () => <HeaderButton ios="square.and.arrow.up" android="upload_file" label="Upload statements" onPress={() => void pick()} /> }} />
			<Screen onRefresh={load.refresh} refreshing={load.refreshing}>
				<Txt variant="small" muted>
					Upload bank statement PDFs. Overlapping statements are fine: transactions already imported are recognised and not counted twice.
				</Txt>
				<Card style={{ alignItems: "center", gap: 8, paddingVertical: 22 }} onPress={() => void pick()}>
					<Icon ios="doc.badge.plus" android="upload_file" size={28} color={c.primary} />
					<Txt variant="label">Choose PDF statements</Txt>
					<Txt variant="caption" muted style={{ textAlign: "center" }}>
						PDF only, up to 10 MB each. Statements with a text layer (all bank downloads) work best; scanned PDFs are OCR’d on the web app.
					</Txt>
				</Card>
				{uploading.map((n) => (
					<HStack key={n}>
						<ActivityIndicator size="small" color={c.primary} />
						<Txt variant="small">Uploading {n}…</Txt>
					</HStack>
				))}
				{toReview.length > 0 && (
					<Card style={{ gap: 8, borderColor: c.warning }}>
						<Txt variant="small">
							{toReview.length === 1 ? `${toReview[0].filename} is analyzed. Check its categories, then confirm to save its transactions.` : `${toReview.length} statements are analyzed. Check their categories, then confirm to save their transactions.`}
						</Txt>
						<Button title={`Review${toReview.length > 1 ? " oldest" : ""}`} small style={{ alignSelf: "flex-start" }} onPress={() => router.push({ pathname: "/money/statement/[id]", params: { id: toReview[toReview.length - 1].id } })} />
					</Card>
				)}
				<Loaded load={load}>
					{() =>
						sorted.length === 0 ? (
							<Empty title="No statements yet" />
						) : (
							<Card style={{ padding: 0 }}>
								{sorted.map((s, i) => {
									const overlap = overlapText(s);
									return (
										<View key={s.id}>
											{i > 0 && <Divider />}
											<Pressable
												onPress={() => (s.status === "done" || s.status === "review") && router.push({ pathname: "/money/statement/[id]", params: { id: s.id } })}
												style={({ pressed }) => ({ padding: 14, gap: 4, backgroundColor: pressed ? c.muted : undefined })}
											>
												<HStack>
													<Txt variant="label" style={{ flex: 1 }} numberOfLines={1}>
														{s.filename}
													</Txt>
													<StatusBadge s={s} />
												</HStack>
												<Txt variant="caption" muted>
													{s.bank ?? "—"}
													{s.period_start ? ` · ${formatDate(s.period_start)} – ${formatDate(s.period_end)}` : ""}
													{s.status === "done" || s.status === "review" ? ` · ${s.transaction_count} transactions` : ""}
												</Txt>
												{overlap && (
													<Txt variant="caption" muted>
														{overlap}
													</Txt>
												)}
												{s.warning && (
													<Txt variant="caption" tone="warning">
														⚠ {s.warning}
													</Txt>
												)}
												{s.error && (
													<Txt variant="caption" tone="destructive">
														{s.error}
													</Txt>
												)}
												<HStack>
													<Txt variant="caption" muted style={{ flex: 1 }}>
														Uploaded {formatDate(s.uploaded_at.slice(0, 10))}
													</Txt>
													<Pressable
														accessibilityLabel={`Delete ${s.filename}`}
														hitSlop={8}
														onPress={() =>
															confirm(`Delete ${s.filename}?`, "The PDF and the transactions that only appear in this statement are deleted. Transactions another statement also contains are kept. This can't be undone.", "Delete", () =>
																void attempt(() => deleteStatement(s.id)).then(() => load.reload()),
															)
														}
													>
														<Icon ios="trash" android="delete" size={15} color={c.mutedForeground} />
													</Pressable>
												</HStack>
											</Pressable>
										</View>
									);
								})}
							</Card>
						)
					}
				</Loaded>
			</Screen>
		</>
	);
}
