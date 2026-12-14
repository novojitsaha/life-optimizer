// Chats, most recently used first: open, rename, delete, or start a new one.
import { Stack, router } from "expo-router";
import { useState } from "react";
import { Alert, View } from "react-native";
import type { Conversation } from "@life-optimizer/shared/api";
import { deleteConversation, listConversations, renameConversation } from "@/lib/api";
import { usd } from "@/lib/format";
import { attempt, confirm } from "@/lib/notify";
import { useLoad } from "@/lib/use-load";
import { chatHref } from "@/components/links";
import { NameSheet } from "@/components/name-sheet";
import { HeaderButton } from "@/components/nav";
import { Card, Divider, Empty, ListRow, Loaded, Screen } from "@/ui";

export default function ChatsScreen() {
	const load = useLoad(() => listConversations(), []);
	const [renaming, setRenaming] = useState<Conversation | null>(null);
	const actions = (c: Conversation) =>
		Alert.alert(c.title, undefined, [
			{ text: "Rename", onPress: () => setRenaming(c) },
			{ text: "Delete", style: "destructive", onPress: () => confirm("Delete this chat?", `“${c.title}” and its messages will be deleted. This can't be undone. Its cost stays on the AI usage page.`, "Delete", () => void attempt(() => deleteConversation(c.id)).then(() => load.reload())) },
			{ text: "Cancel", style: "cancel" },
		]);
	return (
		<>
			<Stack.Screen options={{ title: "Chats", headerRight: () => <HeaderButton ios="square.and.pencil" android="edit_square" label="New chat" onPress={() => router.push(chatHref())} /> }} />
			<Screen onRefresh={load.refresh} refreshing={load.refreshing}>
				<Loaded load={load}>
					{(list) =>
						list.length === 0 ? (
							<Empty title="No chats yet." body="Ask about your money, plan your day, or log a meal." />
						) : (
							<Card style={{ padding: 0 }}>
								{list.map((c, i) => (
									<View key={c.id}>
										{i > 0 && <Divider />}
										<ListRow
											title={c.title}
											subtitle={`${new Date(c.updated_at).toLocaleDateString(undefined, { day: "numeric", month: "short" })} · ${c.message_count} question${c.message_count === 1 ? "" : "s"} · ${usd(c.cost_usd)}`}
											onPress={() => router.push({ pathname: "/more/chat/[id]", params: { id: c.id } })}
											onLongPress={() => actions(c)}
										/>
									</View>
								))}
							</Card>
						)
					}
				</Loaded>
			</Screen>
			<NameSheet
				visible={!!renaming}
				title="Rename chat"
				initial={renaming?.title ?? ""}
				onClose={() => setRenaming(null)}
				onSave={async (t) => {
					if (!renaming) return;
					await renameConversation(renaming.id, t);
					setRenaming(null);
					void load.reload();
				}}
			/>
		</>
	);
}
