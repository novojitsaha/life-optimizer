// AI usage and cost: every Workers AI call with its tokens and cost (USD).
import { Stack } from "expo-router";
import { useMemo, useState } from "react";
import { View } from "react-native";
import type { UsageOverview } from "@life-optimizer/shared/api";
import { getUsage } from "@/lib/api";
import { formatDate, monthLabel, usd } from "@/lib/format";
import { useLoad } from "@/lib/use-load";
import { Card, Divider, Dot, HStack, Loaded, ProgressBar, Screen, Segmented, Stat, Txt, VStack, useColors } from "@/ui";

const FEATURES: Record<string, { label: string; color: [string, string] }> = {
	extraction: { label: "Statement reading", color: ["#3a7bd5", "#5c9cf0"] },
	categorization: { label: "Categorization", color: ["#2e9e5b", "#4fc07a"] },
	chat: { label: "Chat", color: ["#e0663a", "#f08560"] },
	summary: { label: "Conversation summaries", color: ["#c99a1c", "#e3b84a"] },
	highlights: { label: "Highlights", color: ["#9b4fc9", "#b67ae0"] },
	digest: { label: "Monthly digests", color: ["#3f8f9e", "#62b3c2"] },
};
const featureLabel = (f: string) => FEATURES[f]?.label ?? f;

export default function UsageScreen() {
	const load = useLoad(() => getUsage(), []);
	return (
		<>
			<Stack.Screen options={{ title: "AI usage" }} />
			<Screen onRefresh={load.refresh} refreshing={load.refreshing}>
				<Txt variant="small" muted>
					Every AI call the app makes, with its cost in US dollars (Workers AI bills in USD). Statements read by the bunq and Revolut parsers only use AI for categories.
				</Txt>
				<Loaded load={load}>{(data) => <Body data={data} />}</Loaded>
			</Screen>
		</>
	);
}

function Body({ data }: { data: UsageOverview }) {
	const c = useColors();
	const [range, setRange] = useState<"days" | "months">("days");
	const color = (f: string) => (FEATURES[f]?.color ?? [c.mutedForeground, c.mutedForeground])[c.dark ? 1 : 0];
	const periods = range === "days" ? data.by_day : data.by_month;
	const max = Math.max(1e-9, ...periods.map((p) => p.total));
	const used = useMemo(() => Object.keys(FEATURES).filter((k) => periods.some((p) => p.by_feature[k])), [periods]);
	const total = data.all_time.cost || 1;
	return (
		<VStack>
			<View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
				<Stat label={`This month (${monthLabel(data.this_month.month, "short")})`} value={usd(data.this_month.cost)} sub={`${data.this_month.calls} AI calls`} />
				<Stat label="All time" value={usd(data.all_time.cost)} sub={`${data.all_time.calls} AI calls`} />
				<Stat label="Chat" value={usd(data.chat.cost)} sub={`${data.chat.conversations} conversations · ${data.chat.messages} questions`} />
				<Stat label="Per statement" value={data.statements.avg_cost == null ? "—" : usd(data.statements.avg_cost)} sub={`Average over ${data.statements.count} statement${data.statements.count === 1 ? "" : "s"}`} />
			</View>
			<Card style={{ gap: 10 }}>
				<Txt variant="heading">Cost over time</Txt>
				<Segmented
					value={range}
					onChange={setRange}
					options={[
						{ value: "days", label: "Last 30 days" },
						{ value: "months", label: "Months" },
					]}
				/>
				{used.length === 0 ? (
					<Txt variant="small" muted>
						No AI calls recorded yet.
					</Txt>
				) : (
					<>
						<View style={{ height: 130, flexDirection: "row", alignItems: "flex-end", gap: 2 }}>
							{periods.map((p) => (
								<View key={p.period} style={{ flex: 1, height: 130, justifyContent: "flex-end" }}>
									{[...used].reverse().map((k) => (p.by_feature[k] ? <View key={k} style={{ height: (p.by_feature[k] / max) * 130, backgroundColor: color(k) }} /> : null))}
								</View>
							))}
						</View>
						<HStack style={{ justifyContent: "space-between" }}>
							<Txt variant="caption" muted>
								{periods[0] && (range === "days" ? formatDate(periods[0].period) : monthLabel(periods[0].period, "short"))}
							</Txt>
							<Txt variant="caption" muted>
								max {usd(max)}
							</Txt>
							<Txt variant="caption" muted>
								{periods.length > 0 && (range === "days" ? formatDate(periods[periods.length - 1].period) : monthLabel(periods[periods.length - 1].period, "short"))}
							</Txt>
						</HStack>
						<HStack wrap gap={10}>
							{used.map((k) => (
								<HStack key={k} gap={4}>
									<Dot color={color(k)} />
									<Txt variant="caption" muted>
										{featureLabel(k)}
									</Txt>
								</HStack>
							))}
						</HStack>
					</>
				)}
			</Card>
			<Card style={{ gap: 10 }}>
				<Txt variant="heading">By feature</Txt>
				{data.by_feature.length === 0 && (
					<Txt variant="small" muted>
						No AI calls recorded yet.
					</Txt>
				)}
				{data.by_feature.map((f) => (
					<View key={f.feature} style={{ gap: 4 }}>
						<HStack>
							<Dot color={color(f.feature)} />
							<Txt variant="small" style={{ flex: 1 }}>
								{featureLabel(f.feature)}
							</Txt>
							<Txt variant="small">{usd(f.cost)}</Txt>
						</HStack>
						<ProgressBar value={Math.max(0.01, f.cost / total)} color={color(f.feature)} />
						<Txt variant="caption" muted>
							{f.calls} calls · {f.input_tokens.toLocaleString()} tokens in · {f.output_tokens.toLocaleString()} tokens out
						</Txt>
					</View>
				))}
			</Card>
			<Card style={{ gap: 2 }}>
				<Txt variant="heading">Chat and statements</Txt>
				{[
					["Conversations", data.chat.conversations.toLocaleString()],
					["Questions asked", data.chat.messages.toLocaleString()],
					["Average per conversation", usd(data.chat.avg_per_conversation)],
					["Average per question", usd(data.chat.avg_per_message)],
					["Average per statement", usd(data.statements.avg_cost)],
				].map(([k, v]) => (
					<HStack key={k} style={{ paddingVertical: 6 }}>
						<Txt variant="small" muted style={{ flex: 1 }}>
							{k}
						</Txt>
						<Txt variant="small">{v}</Txt>
					</HStack>
				))}
			</Card>
			{data.tool_cache.length > 0 && (
				<Card style={{ gap: 6 }}>
					<Txt variant="heading">Tool cache</Txt>
					<Txt variant="caption" muted>
						Tool calls answered from the cache instead of the database
					</Txt>
					{data.tool_cache.map((t) => (
						<View key={t.source} style={{ gap: 4 }}>
							<HStack>
								<Txt variant="small" style={{ flex: 1 }}>
									{t.source === "chat" ? "In-app chat" : "MCP server"}
								</Txt>
								<Txt variant="small">
									{Math.round(t.hit_rate * 100)}% · {t.hits} of {t.calls}
								</Txt>
							</HStack>
							<ProgressBar value={t.hit_rate} />
						</View>
					))}
				</Card>
			)}
			<Card style={{ padding: 0 }}>
				<Txt variant="heading" style={{ padding: 14, paddingBottom: 6 }}>
					Recent AI calls
				</Txt>
				{data.recent.map((r, i) => (
					<View key={r.id}>
						{i > 0 && <Divider />}
						<HStack style={{ paddingHorizontal: 14, paddingVertical: 9, alignItems: "flex-start" }}>
							<View style={{ flex: 1 }}>
								<Txt variant="small" numberOfLines={1}>
									{featureLabel(r.feature)} · {r.task}
									{r.ok ? "" : " (failed)"}
								</Txt>
								<Txt variant="caption" muted numberOfLines={1}>
									{new Date(r.created_at.endsWith("Z") ? r.created_at : `${r.created_at.replace(" ", "T")}Z`).toLocaleString()} · {r.input_tokens.toLocaleString()} in · {r.output_tokens.toLocaleString()} out
									{r.filename ? ` · ${r.filename}` : ""}
								</Txt>
							</View>
							<Txt variant="small">{usd(r.cost_usd)}</Txt>
						</HStack>
					</View>
				))}
			</Card>
		</VStack>
	);
}
