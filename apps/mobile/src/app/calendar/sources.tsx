// Google calendars imported by their secret iCal address. One-way: events
// show read-only and refresh every 30 minutes.
import { Stack } from "expo-router";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { addCalendar, deleteCalendar, listCalendars, syncCalendar, updateCalendar } from "@/lib/api";
import { attempt, confirm, success } from "@/lib/notify";
import { useLoad } from "@/lib/use-load";
import { Button, Card, Divider, Dot, Field, HStack, Icon, Loaded, Screen, Txt, VStack, useColors } from "@/ui";
import { Switch } from "react-native";

const ago = (iso: string | null) => {
	if (!iso) return "never";
	const min = Math.round((Date.now() - Date.parse(iso)) / 60_000);
	return min < 1 ? "just now" : min < 60 ? `${min} min ago` : min < 1440 ? `${Math.round(min / 60)} h ago` : `${Math.round(min / 1440)} d ago`;
};

export default function CalendarSourcesScreen() {
	const c = useColors();
	const load = useLoad(() => listCalendars(), []);
	const [name, setName] = useState("Google Calendar");
	const [url, setUrl] = useState("");

	return (
		<>
			<Stack.Screen options={{ title: "Imported calendars", headerLargeTitle: false }} />
			<Screen onRefresh={load.refresh} refreshing={load.refreshing}>
				<Txt variant="small" muted>
					In Google Calendar, open Settings, choose the calendar, and copy "Secret address in iCal format". Its events show here read-only and refresh every 30 minutes.
				</Txt>
				<Loaded load={load}>
					{(sources) =>
						sources.length > 0 ? (
							<Card style={{ paddingVertical: 4 }}>
								{sources.map((s, i) => (
									<View key={s.id}>
										{i > 0 && <Divider />}
										<HStack style={{ paddingVertical: 10 }} gap={10}>
											<Dot color={s.color ?? c.positive} size={10} />
											<View style={{ flex: 1 }}>
												<Txt variant="label" numberOfLines={1}>
													{s.name}
												</Txt>
												<Txt variant="caption" muted numberOfLines={2}>
													{s.event_count} events · synced {ago(s.last_synced_at)} · {s.url_hint}
												</Txt>
												{s.last_error && (
													<Txt variant="caption" tone="destructive">
														{s.last_error}
													</Txt>
												)}
											</View>
											<Switch accessibilityLabel={`Show ${s.name}`} value={!!s.enabled} onValueChange={(v) => void attempt(() => updateCalendar(s.id, { enabled: v })).then(() => load.reload())} />
											<Pressable accessibilityLabel={`Sync ${s.name} now`} hitSlop={8} onPress={() => void attempt(() => syncCalendar(s.id)).then((ok) => (ok && success(), load.reload()))}>
												<Icon ios="arrow.clockwise" android="refresh" color={c.primary} />
											</Pressable>
											<Pressable accessibilityLabel={`Remove ${s.name}`} hitSlop={8} onPress={() => confirm(`Remove ${s.name}?`, "Removes the calendar and its imported events.", "Remove", () => void attempt(() => deleteCalendar(s.id)).then(() => load.reload()))}>
												<Icon ios="trash" android="delete" color={c.mutedForeground} />
											</Pressable>
										</HStack>
									</View>
								))}
							</Card>
						) : null
					}
				</Loaded>
				<Card>
					<VStack>
						<Txt variant="label">Import a calendar</Txt>
						<Field label="Name" value={name} onChangeText={setName} />
						<Field label="Secret iCal address" value={url} onChangeText={setUrl} placeholder="https://calendar.google.com/calendar/ical/…/basic.ics" autoCapitalize="none" autoCorrect={false} keyboardType="url" />
						<Button
							title="Import"
							disabled={!url.trim()}
							onPress={async () => {
								const ok = await attempt(() => addCalendar({ name: name.trim() || "Google Calendar", url: url.trim() }));
								if (ok) {
									success();
									setUrl("");
									void load.reload();
								}
							}}
						/>
					</VStack>
				</Card>
			</Screen>
		</>
	);
}
