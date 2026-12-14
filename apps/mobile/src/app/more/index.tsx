// Everything that isn't a tab: chat, memory, habits, goals, data and settings.
import { Stack, router, type Href } from "expo-router";
import type { AndroidSymbol, SFSymbol } from "expo-symbols";
import { View } from "react-native";
import { isConfigured, useConfig } from "@/lib/config";
import { chatHref } from "@/components/links";
import { Button, Card, Divider, Icon, ListRow, Screen, Txt, useColors } from "@/ui";

const SECTIONS: { title: string; items: { title: string; href: Href; ios: SFSymbol; android: AndroidSymbol }[] }[] = [
	{
		title: "Assistant",
		items: [
			{ title: "Chats", href: "/more/chat", ios: "bubble.left.and.bubble.right", android: "forum" },
			{ title: "Memory", href: "/more/memory", ios: "brain", android: "psychology" },
		],
	},
	{
		title: "Life",
		items: [
			{ title: "Habits", href: "/today/habits", ios: "flame", android: "local_fire_department" },
			{ title: "Goals", href: "/today/goals", ios: "target", android: "target" },
			{ title: "Imported calendars", href: "/calendar/sources", ios: "calendar.badge.plus", android: "event_upcoming" },
		],
	},
	{
		title: "Money",
		items: [
			{ title: "Transactions", href: "/money/transactions", ios: "list.bullet.rectangle", android: "receipt_long" },
			{ title: "Subscriptions", href: "/money/subscriptions", ios: "repeat", android: "autorenew" },
			{ title: "Budgets", href: "/money/budgets", ios: "chart.pie", android: "savings" },
		],
	},
	{
		title: "Data",
		items: [
			{ title: "Statements", href: "/money/statements", ios: "doc.text", android: "description" },
			{ title: "AI usage", href: "/more/usage", ios: "cpu", android: "memory" },
			{ title: "Settings", href: "/more/settings", ios: "gearshape", android: "settings" },
		],
	},
];

export default function MoreScreen() {
	const c = useColors();
	useConfig();
	return (
		<>
			<Stack.Screen options={{ title: "More" }} />
			<Screen>
				{!isConfigured() && (
					<Card style={{ gap: 8, borderColor: c.warning }}>
						<Txt variant="label">Connect to your server</Txt>
						<Txt variant="small" muted>
							Add a Cloudflare Access service token so the app can reach your data.
						</Txt>
						<Button title="Open settings" small style={{ alignSelf: "flex-start" }} onPress={() => router.push("/more/settings")} />
					</Card>
				)}
				<Button title="New chat" onPress={() => router.push(chatHref())} icon={<Icon ios="sparkles" android="auto_awesome" size={15} color={c.primaryForeground} />} />
				{SECTIONS.map((s) => (
					<View key={s.title} style={{ gap: 6 }}>
						<Txt variant="caption" muted style={{ marginLeft: 4, textTransform: "uppercase", letterSpacing: 0.5 }}>
							{s.title}
						</Txt>
						<Card style={{ padding: 0 }}>
							{s.items.map((it, i) => (
								<View key={it.title}>
									{i > 0 && <Divider />}
									<ListRow title={it.title} left={<Icon ios={it.ios} android={it.android} color={c.primary} />} onPress={() => router.push(it.href)} />
								</View>
							))}
						</Card>
					</View>
				))}
			</Screen>
		</>
	);
}
