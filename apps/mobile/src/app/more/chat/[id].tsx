// One conversation: streaming answers, tool cards, Undo for the assistant's
// changes, copy / regenerate / stop. ?q= asks a question straight away.
import * as Clipboard from "expo-clipboard";
import { Stack, router, useLocalSearchParams } from "expo-router";
import type { UIMessage } from "ai";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, TextInput, View, type ScrollViewInstance } from "react-native";
import { useAgentChat, useInitialMessages } from "@/lib/chat";
import { tick } from "@/lib/notify";
import { MessageView, messageText } from "@/components/chat-parts";
import { HeaderButton } from "@/components/nav";
import { chatHref } from "@/components/links";
import { Button, Card, Icon, Loading, Txt, VStack, useColors } from "@/ui";

const SUGGESTIONS = ["How much did I spend last month, and on what?", "Which subscriptions went up in price?", "What's on my plate today?", "Were there any unusual charges recently?"];

export default function ChatScreen() {
	const { id, q } = useLocalSearchParams<{ id: string; q?: string }>();
	const initial = useInitialMessages(id);
	return (
		<>
			<Stack.Screen options={{ title: "Chat", headerLargeTitle: false, headerRight: () => <HeaderButton ios="square.and.pencil" android="edit_square" label="New chat" onPress={() => router.replace(chatHref())} /> }} />
			{initial ? <Thread id={id} initial={initial} question={q ?? null} /> : <Loading />}
		</>
	);
}

function Thread({ id, initial, question }: { id: string; initial: UIMessage[]; question: string | null }) {
	const c = useColors();
	const chat = useAgentChat(id, initial);
	const { messages, status, error } = chat;
	const [input, setInput] = useState("");
	const scroller = useRef<ScrollViewInstance>(null);
	const busy = status === "submitted" || status === "streaming";
	const asked = useRef(false);
	useEffect(() => {
		if (!question || asked.current) return;
		asked.current = true;
		if (messages.length === 0) void chat.sendMessage({ text: question });
	}, [question, messages.length, chat]);

	const send = (text: string) => {
		const t = text.trim();
		if (!t || busy) return;
		tick();
		void chat.sendMessage({ text: t });
		setInput("");
	};
	const retry = () => {
		chat.clearError();
		void chat.regenerate();
	};
	const last = messages[messages.length - 1];

	return (
		<KeyboardAvoidingView style={{ flex: 1, backgroundColor: c.background }} behavior={Platform.OS === "ios" ? "padding" : undefined} keyboardVerticalOffset={Platform.OS === "ios" ? 100 : 0}>
			<ScrollView ref={scroller} contentContainerStyle={{ padding: 16, gap: 18 }} onContentSizeChange={() => scroller.current?.scrollToEnd({ animated: true })} keyboardDismissMode="interactive">
				{messages.length === 0 && (
					<VStack style={{ paddingTop: 24 }}>
						<Txt variant="title" style={{ textAlign: "center" }}>
							✨ Ask about your life
						</Txt>
						<Txt muted style={{ textAlign: "center" }}>
							Answers come from your statements, calendar, habits, goals and meals. Changes the assistant makes show with an Undo button.
						</Txt>
						{SUGGESTIONS.map((s) => (
							<Card key={s} onPress={() => send(s)}>
								<Txt variant="small">{s}</Txt>
							</Card>
						))}
					</VStack>
				)}
				{messages.map((m, i) => (
					<View key={m.id} style={{ gap: 6 }}>
						<MessageView message={m} streaming={busy && i === messages.length - 1} />
						{m.role === "assistant" && !(busy && i === messages.length - 1) && messageText(m) && (
							<View style={{ flexDirection: "row", gap: 14 }}>
								<Pressable accessibilityLabel="Copy answer" hitSlop={8} onPress={() => void Clipboard.setStringAsync(messageText(m)).then(tick)}>
									<Icon ios="doc.on.doc" android="content_copy" size={14} color={c.mutedForeground} />
								</Pressable>
								{i === messages.length - 1 && (
									<Pressable accessibilityLabel="Regenerate answer" hitSlop={8} onPress={retry}>
										<Icon ios="arrow.clockwise" android="refresh" size={14} color={c.mutedForeground} />
									</Pressable>
								)}
							</View>
						)}
					</View>
				))}
				{(status === "submitted" || (status === "streaming" && last?.role === "user")) && <ActivityIndicator color={c.primary} style={{ alignSelf: "flex-start" }} />}
				{error && !busy && (
					<Card style={{ borderColor: c.destructive, gap: 8 }}>
						<Txt variant="small">{/websocket|connection|network|failed to fetch|load failed/i.test(error.message) ? "The connection dropped before the answer arrived. Please try again." : error.message}</Txt>
						<Button title="Retry" variant="secondary" small style={{ alignSelf: "flex-start" }} onPress={retry} />
					</Card>
				)}
			</ScrollView>
			<View style={{ flexDirection: "row", alignItems: "flex-end", gap: 8, padding: 10, borderTopWidth: 1, borderColor: c.border, backgroundColor: c.card }}>
				<TextInput
					value={input}
					onChangeText={setInput}
					placeholder="Ask about your spending, plans, meals…"
					placeholderTextColor={c.mutedForeground}
					multiline
					accessibilityLabel="Message"
					style={{ flex: 1, maxHeight: 140, minHeight: 40, paddingHorizontal: 12, paddingTop: 10, paddingBottom: 10, borderRadius: 20, backgroundColor: c.muted, color: c.foreground, fontSize: 15 }}
				/>
				{busy ? (
					<Pressable accessibilityLabel="Stop" onPress={() => void chat.stop()} style={{ width: 40, height: 40, borderRadius: 20, borderWidth: 1, borderColor: c.border, alignItems: "center", justifyContent: "center" }}>
						<Icon ios="stop.fill" android="stop" size={14} />
					</Pressable>
				) : (
					<Pressable accessibilityLabel="Send" disabled={!input.trim()} onPress={() => send(input)} style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: c.primary, opacity: input.trim() ? 1 : 0.4, alignItems: "center", justifyContent: "center" }}>
						<Icon ios="arrow.up" android="arrow_upward" size={16} color={c.primaryForeground} />
					</Pressable>
				)}
			</View>
		</KeyboardAvoidingView>
	);
}
