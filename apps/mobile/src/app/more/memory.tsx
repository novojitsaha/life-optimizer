// What the chat remembers: short notes saved from conversations (goals,
// facts, preferences, notes). Add, edit and delete.
import { Stack, router } from "expo-router";
import { useState } from "react";
import { Pressable, View } from "react-native";
import type { Memory as Note } from "@life-optimizer/shared/api";
import { addMemory, deleteMemory, listMemories, updateMemory } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { attempt, confirm, showError } from "@/lib/notify";
import { useLoad } from "@/lib/use-load";
import { HeaderButton } from "@/components/nav";
import { Card, Divider, Empty, Field, HStack, Icon, Loaded, Screen, Segmented, Sheet, Txt, VStack, useColors } from "@/ui";

const KINDS: { kind: Note["kind"]; title: string; description: string }[] = [
	{ kind: "goal", title: "Goals", description: "Targets and plans you mentioned" },
	{ kind: "preference", title: "Preferences", description: "How you like answers" },
	{ kind: "fact", title: "Facts", description: "Things you explained that the statements don't show" },
	{ kind: "note", title: "Notes", description: "Conclusions worth remembering" },
];

export default function MemoryScreen() {
	const c = useColors();
	const load = useLoad(() => listMemories(), []);
	const [editing, setEditing] = useState<{ id: number | null; kind: Note["kind"]; text: string } | null>(null);
	const save = async () => {
		if (!editing || !editing.text.trim()) return;
		try {
			if (editing.id === null) await addMemory(editing.kind, editing.text.trim());
			else await updateMemory(editing.id, editing.kind, editing.text.trim());
			setEditing(null);
			void load.reload();
		} catch (e) {
			showError(e);
		}
	};
	return (
		<>
			<Stack.Screen options={{ title: "Memory", headerRight: () => <HeaderButton ios="plus" android="add" label="Add note" onPress={() => setEditing({ id: null, kind: "goal", text: "" })} /> }} />
			<Screen onRefresh={load.refresh} refreshing={load.refreshing}>
				<Txt variant="small" muted>
					The chat saves short notes from your conversations a few minutes after they go quiet, so new chats don’t start from zero. Edit or delete anything that’s wrong.
				</Txt>
				<Loaded load={load}>
					{(notes) =>
						notes.length === 0 ? (
							<Empty title="Nothing remembered yet" body="Chat about your goals or explain a payment, and notes will appear here." />
						) : (
							<VStack>
								{KINDS.map(({ kind, title, description }) => {
									const list = notes.filter((n) => n.kind === kind);
									if (!list.length) return null;
									return (
										<Card key={kind} style={{ gap: 4 }}>
											<Txt variant="heading">{title}</Txt>
											<Txt variant="caption" muted>
												{description}
											</Txt>
											{list.map((n, i) => (
												<View key={n.id}>
													{i > 0 && <Divider />}
													<HStack style={{ alignItems: "flex-start", paddingVertical: 8 }}>
														<View style={{ flex: 1, gap: 2 }}>
															<Txt variant="small">{n.text}</Txt>
															<Pressable disabled={!(n.source === "ai" && n.conversation_id)} onPress={() => n.conversation_id && router.push({ pathname: "/more/chat/[id]", params: { id: n.conversation_id } })}>
																<Txt variant="caption" muted>
																	{n.source === "user" ? "Added or edited by you" : `Saved from ${n.conversation_title ?? "a deleted chat"}`} · {formatDate(n.updated_at.slice(0, 10))}
																</Txt>
															</Pressable>
														</View>
														<Pressable accessibilityLabel="Edit note" hitSlop={8} onPress={() => setEditing({ id: n.id, kind: n.kind, text: n.text })}>
															<Icon ios="pencil" android="edit" size={15} color={c.mutedForeground} />
														</Pressable>
														<Pressable accessibilityLabel="Delete note" hitSlop={8} onPress={() => confirm("Delete note?", n.text, "Delete", () => void attempt(() => deleteMemory(n.id)).then(() => load.reload()))}>
															<Icon ios="trash" android="delete" size={15} color={c.mutedForeground} />
														</Pressable>
													</HStack>
												</View>
											))}
										</Card>
									);
								})}
							</VStack>
						)
					}
				</Loaded>
			</Screen>
			<Sheet visible={!!editing} title={editing?.id === null ? "Add note" : "Edit note"} onClose={() => setEditing(null)} action={{ title: "Save", onPress: save, disabled: !editing?.text.trim() }}>
				{editing && (
					<VStack>
						<Segmented value={editing.kind} onChange={(kind) => setEditing({ ...editing, kind })} options={KINDS.map((k) => ({ value: k.kind, label: k.title }))} />
						<Field value={editing.text} onChangeText={(text) => setEditing({ ...editing, text })} multiline autoFocus placeholder="e.g. Wants to keep eating out under €200 a month" />
					</VStack>
				)}
			</Sheet>
		</>
	);
}
