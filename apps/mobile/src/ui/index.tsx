// The app's small component kit: plain React Native views styled with the web
// app's colours, so every screen looks like one app in light and dark mode.
import { router } from "expo-router";
import { SymbolView, type AndroidSymbol, type SFSymbol } from "expo-symbols";
import { type ReactNode, useState } from "react";
import {
	ActivityIndicator,
	KeyboardAvoidingView,
	Modal,
	Platform,
	Pressable,
	RefreshControl,
	ScrollView,
	Switch,
	StyleSheet,
	Text,
	TextInput,
	View,
	type StyleProp,
	type TextInputProps,
	type TextProps,
	type TextStyle,
	type ViewStyle,
} from "react-native";
import { categoryColor, useColors } from "./theme";

export { useColors } from "./theme";

// ---------------------------------------------------------------------------
// Text

type Variant = "title" | "heading" | "body" | "label" | "small" | "caption" | "number";
const TEXT: Record<Variant, TextStyle> = {
	title: { fontSize: 26, fontWeight: "700", letterSpacing: -0.4 },
	heading: { fontSize: 17, fontWeight: "600" },
	body: { fontSize: 15 },
	label: { fontSize: 15, fontWeight: "500" },
	small: { fontSize: 13 },
	caption: { fontSize: 12 },
	number: { fontSize: 22, fontWeight: "700", fontVariant: ["tabular-nums"] },
};

export function Txt({
	variant = "body",
	muted,
	tone,
	style,
	...rest
}: TextProps & { variant?: Variant; muted?: boolean; tone?: "positive" | "negative" | "warning" | "primary" | "destructive" }) {
	const c = useColors();
	const color = tone ? c[tone] : muted ? c.mutedForeground : c.foreground;
	return <Text style={[TEXT[variant], { color }, style]} {...rest} />;
}

// ---------------------------------------------------------------------------
// Icons (SF Symbols on iOS, Material Symbols on Android)

export function Icon({ ios, android, size = 18, color, style }: { ios: SFSymbol; android: AndroidSymbol; size?: number; color?: string; style?: StyleProp<ViewStyle> }) {
	const c = useColors();
	return <SymbolView name={{ ios, android, web: android }} size={size} tintColor={color ?? c.foreground} style={style} />;
}

// ---------------------------------------------------------------------------
// Layout

/** A scrolling screen with pull-to-refresh. */
export function Screen({ children, onRefresh, refreshing = false, padded = true }: { children: ReactNode; onRefresh?: () => void; refreshing?: boolean; padded?: boolean }) {
	const c = useColors();
	return (
		<ScrollView
			style={{ flex: 1, backgroundColor: c.background }}
			contentContainerStyle={padded ? styles.screen : undefined}
			contentInsetAdjustmentBehavior="automatic"
			keyboardShouldPersistTaps="handled"
			refreshControl={onRefresh ? <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={c.primary} /> : undefined}
		>
			{children}
		</ScrollView>
	);
}

export function Card({ children, style, onPress }: { children: ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void }) {
	const c = useColors();
	const base = [styles.card, { backgroundColor: c.card, borderColor: c.border }, style];
	if (!onPress) return <View style={base}>{children}</View>;
	return (
		<Pressable onPress={onPress} style={({ pressed }) => [...base, pressed && { opacity: 0.7 }]}>
			{children}
		</Pressable>
	);
}

export function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
	return (
		<View style={[styles.row, { marginTop: 8, marginBottom: 2 }]}>
			<Txt variant="heading" style={{ flex: 1 }}>
				{children}
			</Txt>
			{action}
		</View>
	);
}

export function HStack({ children, gap = 8, style, wrap }: { children: ReactNode; gap?: number; style?: StyleProp<ViewStyle>; wrap?: boolean }) {
	return <View style={[styles.row, { gap, flexWrap: wrap ? "wrap" : "nowrap" }, style]}>{children}</View>;
}

export function VStack({ children, gap = 12, style }: { children: ReactNode; gap?: number; style?: StyleProp<ViewStyle> }) {
	return <View style={[{ gap }, style]}>{children}</View>;
}

export function Divider() {
	const c = useColors();
	return <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: c.border }} />;
}

/** A tappable list row: title, optional subtitle, right side and chevron. */
export function ListRow({
	title,
	subtitle,
	right,
	left,
	onPress,
	chevron = !!onPress,
	onLongPress,
}: {
	title: ReactNode;
	subtitle?: ReactNode;
	right?: ReactNode;
	left?: ReactNode;
	onPress?: () => void;
	onLongPress?: () => void;
	chevron?: boolean;
}) {
	const c = useColors();
	return (
		<Pressable onPress={onPress} onLongPress={onLongPress} disabled={!onPress && !onLongPress} style={({ pressed }) => [styles.listRow, pressed && { backgroundColor: c.muted }]}>
			{left}
			<View style={{ flex: 1, minWidth: 0 }}>
				{typeof title === "string" ? (
					<Txt variant="label" numberOfLines={1}>
						{title}
					</Txt>
				) : (
					title
				)}
				{subtitle != null &&
					(typeof subtitle === "string" ? (
						<Txt variant="small" muted numberOfLines={2}>
							{subtitle}
						</Txt>
					) : (
						subtitle
					))}
			</View>
			{right}
			{chevron && <Icon ios="chevron.right" android="chevron_right" size={13} color={c.mutedForeground} />}
		</Pressable>
	);
}

// ---------------------------------------------------------------------------
// Controls

export function Button({
	title,
	onPress,
	variant = "primary",
	disabled,
	loading,
	small,
	icon,
	style,
}: {
	title: string;
	onPress?: () => void | Promise<unknown>;
	variant?: "primary" | "secondary" | "ghost" | "destructive";
	disabled?: boolean;
	loading?: boolean;
	small?: boolean;
	icon?: ReactNode;
	style?: StyleProp<ViewStyle>;
}) {
	const c = useColors();
	const [busy, setBusy] = useState(false);
	const bg = variant === "primary" ? c.primary : variant === "destructive" ? c.destructive : variant === "secondary" ? c.muted : "transparent";
	const fg = variant === "primary" ? c.primaryForeground : variant === "destructive" ? "#fff" : variant === "ghost" ? c.primary : c.foreground;
	const spinning = loading || busy;
	return (
		<Pressable
			accessibilityRole="button"
			disabled={disabled || spinning}
			onPress={async () => {
				const r = onPress?.();
				if (r && typeof (r as Promise<unknown>).then === "function") {
					setBusy(true);
					try {
						await r;
					} finally {
						setBusy(false);
					}
				}
			}}
			style={({ pressed }) => [styles.button, small && styles.buttonSmall, { backgroundColor: bg, opacity: disabled ? 0.45 : pressed ? 0.75 : 1 }, style]}
		>
			{spinning ? <ActivityIndicator size="small" color={fg} /> : icon}
			<Text style={{ color: fg, fontWeight: "600", fontSize: small ? 13 : 15 }}>{title}</Text>
		</Pressable>
	);
}

export function Field({ label, hint, style, ...props }: TextInputProps & { label?: string; hint?: string }) {
	const c = useColors();
	return (
		<View style={{ gap: 4 }}>
			{label && (
				<Txt variant="small" muted>
					{label}
				</Txt>
			)}
			<TextInput
				placeholderTextColor={c.mutedForeground}
				style={[styles.input, { color: c.foreground, backgroundColor: c.card, borderColor: c.border }, props.multiline && { minHeight: 80, textAlignVertical: "top" }, style]}
				{...props}
			/>
			{hint && (
				<Txt variant="caption" muted>
					{hint}
				</Txt>
			)}
		</View>
	);
}

/** A segmented control (tabs within a screen, small option sets). */
export function Segmented<T extends string>({ value, options, onChange, scroll }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; scroll?: boolean }) {
	const c = useColors();
	const items = options.map((o) => {
		const active = o.value === value;
		return (
			<Pressable
				key={o.value}
				accessibilityRole="tab"
				accessibilityState={{ selected: active }}
				onPress={() => onChange(o.value)}
				style={[styles.segment, !scroll && { flex: 1 }, active && { backgroundColor: c.card, shadowOpacity: 0.08 }]}
			>
				<Text numberOfLines={1} style={{ color: active ? c.foreground : c.mutedForeground, fontWeight: active ? "600" : "500", fontSize: 13 }}>
					{o.label}
				</Text>
			</Pressable>
		);
	});
	if (scroll)
		return (
			<ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={[styles.segmented, { backgroundColor: c.muted }]}>
				{items}
			</ScrollView>
		);
	return <View style={[styles.segmented, { backgroundColor: c.muted }]}>{items}</View>;
}

/** Choice chips: one or many selected. */
export function Chips<T extends string>({ options, selected, onToggle }: { options: { value: T; label: string; color?: string }[]; selected: T[]; onToggle: (v: T) => void }) {
	const c = useColors();
	return (
		<View style={[styles.row, { flexWrap: "wrap", gap: 6 }]}>
			{options.map((o) => {
				const on = selected.includes(o.value);
				return (
					<Pressable key={o.value} onPress={() => onToggle(o.value)} style={[styles.chip, { borderColor: on ? c.primary : c.border, backgroundColor: on ? c.accent : c.card }]}>
						{o.color && <View style={[styles.dot, { backgroundColor: o.color }]} />}
						<Text style={{ color: on ? c.primary : c.foreground, fontSize: 13, fontWeight: "500" }}>{o.label}</Text>
					</Pressable>
				);
			})}
		</View>
	);
}

export function Badge({ children, tone = "neutral" }: { children: ReactNode; tone?: "neutral" | "positive" | "negative" | "warning" | "primary" }) {
	const c = useColors();
	const fg = tone === "neutral" ? c.mutedForeground : c[tone];
	return (
		<View style={[styles.badge, { borderColor: tone === "neutral" ? c.border : fg, backgroundColor: tone === "neutral" ? c.muted : "transparent" }]}>
			<Text style={{ color: fg, fontSize: 11, fontWeight: "600" }}>{children}</Text>
		</View>
	);
}

export function CategoryBadge({ category }: { category: string }) {
	const c = useColors();
	return (
		<View style={[styles.badge, { borderColor: c.border, backgroundColor: c.card, flexDirection: "row", alignItems: "center", gap: 4 }]}>
			<View style={[styles.dot, { backgroundColor: categoryColor(category, c.dark) }]} />
			<Text style={{ color: c.foreground, fontSize: 11, fontWeight: "500" }}>{category}</Text>
		</View>
	);
}

export function Dot({ color, size = 8 }: { color: string; size?: number }) {
	return <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: color }} />;
}

export function ProgressBar({ value, color, height = 6 }: { value: number; color?: string; height?: number }) {
	const c = useColors();
	const pct = Math.max(0, Math.min(1, value));
	return (
		<View style={{ height, borderRadius: height, backgroundColor: c.muted, overflow: "hidden" }}>
			<View style={{ width: `${pct * 100}%`, height, borderRadius: height, backgroundColor: color ?? c.primary }} />
		</View>
	);
}

/** A KPI tile. */
export function Stat({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "positive" | "negative" | "warning" }) {
	return (
		<Card style={{ flex: 1, minWidth: 140, gap: 2 }}>
			<Txt variant="small" muted>
				{label}
			</Txt>
			<Txt variant="number" tone={tone} adjustsFontSizeToFit numberOfLines={1}>
				{value}
			</Txt>
			{sub && (
				<Txt variant="caption" muted numberOfLines={2}>
					{sub}
				</Txt>
			)}
		</Card>
	);
}

/** Simple vertical bar chart: one bar per item, optional second series. */
export function BarChart({ data, height = 120, color, color2 }: { data: { label: string; value: number; value2?: number }[]; height?: number; color?: string; color2?: string }) {
	const c = useColors();
	const max = Math.max(1, ...data.flatMap((d) => [Math.abs(d.value), Math.abs(d.value2 ?? 0)]));
	return (
		<View>
			<View style={{ height, flexDirection: "row", alignItems: "flex-end", gap: 4 }}>
				{data.map((d, i) => (
					<View key={i} style={{ flex: 1, flexDirection: "row", alignItems: "flex-end", gap: 1, height }}>
						<View style={{ flex: 1, height: Math.max(1, (Math.abs(d.value) / max) * height), backgroundColor: color ?? c.primary, borderTopLeftRadius: 3, borderTopRightRadius: 3 }} />
						{d.value2 != null && <View style={{ flex: 1, height: Math.max(1, (Math.abs(d.value2) / max) * height), backgroundColor: color2 ?? c.positive, borderTopLeftRadius: 3, borderTopRightRadius: 3 }} />}
					</View>
				))}
			</View>
			<View style={{ flexDirection: "row", gap: 4, marginTop: 4 }}>
				{data.map((d, i) => (
					<Text key={i} numberOfLines={1} style={{ flex: 1, fontSize: 10, color: c.mutedForeground, textAlign: "center" }}>
						{d.label}
					</Text>
				))}
			</View>
		</View>
	);
}

/** A horizontal stacked bar (category shares). */
export function StackedBar({ parts, height = 12 }: { parts: { value: number; color: string }[]; height?: number }) {
	const c = useColors();
	const total = parts.reduce((s, p) => s + Math.max(0, p.value), 0) || 1;
	return (
		<View style={{ flexDirection: "row", height, borderRadius: height / 2, overflow: "hidden", backgroundColor: c.muted }}>
			{parts.map((p, i) => (
				<View key={i} style={{ width: `${(Math.max(0, p.value) / total) * 100}%`, backgroundColor: p.color }} />
			))}
		</View>
	);
}

// ---------------------------------------------------------------------------
// States

export function Loading() {
	const c = useColors();
	return (
		<View style={{ padding: 32, alignItems: "center" }}>
			<ActivityIndicator color={c.primary} />
		</View>
	);
}

export function ErrorBox({ error, onRetry }: { error: Error; onRetry?: () => void }) {
	const c = useColors();
	return (
		<Card style={{ borderColor: c.destructive, gap: 8 }}>
			<Txt tone="destructive" variant="label">
				Something went wrong
			</Txt>
			<Txt variant="small" muted>
				{error.message}
			</Txt>
			<View style={{ flexDirection: "row", gap: 8 }}>
				{onRetry && <Button title="Retry" variant="secondary" small onPress={onRetry} />}
				{/Settings/.test(error.message) && <Button title="Open settings" small onPress={() => router.push("/more/settings")} />}
			</View>
		</Card>
	);
}

export function Empty({ title, body, action }: { title: string; body?: string; action?: ReactNode }) {
	return (
		<Card style={{ alignItems: "center", gap: 6, paddingVertical: 28 }}>
			<Txt variant="label">{title}</Txt>
			{body && (
				<Txt variant="small" muted style={{ textAlign: "center" }}>
					{body}
				</Txt>
			)}
			{action}
		</Card>
	);
}

/** Renders loading / error / content for a useLoad() result. */
export function Loaded<T>({ load, children }: { load: { data: T | undefined; error: Error | null; reload: () => void }; children: (data: T) => ReactNode }) {
	if (load.data !== undefined) return <>{children(load.data)}</>;
	if (load.error) return <ErrorBox error={load.error} onRetry={load.reload} />;
	return <Loading />;
}

// ---------------------------------------------------------------------------
// Sheets

/** A bottom sheet / page sheet with a title, Close and an optional primary action. */
export function Sheet({ visible, title, onClose, children, action }: { visible: boolean; title: string; onClose: () => void; children: ReactNode; action?: { title: string; onPress: () => void | Promise<unknown>; disabled?: boolean } }) {
	const c = useColors();
	return (
		<Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
			<KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1, backgroundColor: c.background }}>
				<View style={[styles.sheetHeader, { borderColor: c.border }]}>
					<Button title="Close" variant="ghost" small onPress={onClose} />
					<Txt variant="heading" style={{ flex: 1, textAlign: "center" }} numberOfLines={1}>
						{title}
					</Txt>
					{action ? <Button title={action.title} small onPress={action.onPress} disabled={action.disabled} /> : <View style={{ width: 64 }} />}
				</View>
				<ScrollView contentContainerStyle={styles.screen} keyboardShouldPersistTaps="handled">
					{children}
				</ScrollView>
			</KeyboardAvoidingView>
		</Modal>
	);
}

/** Pick one option from a list in a sheet. */
export function Picker<T extends string>({ visible, title, options, value, onPick, onClose }: { visible: boolean; title: string; options: { value: T; label: string; color?: string }[]; value?: T | null; onPick: (v: T) => void; onClose: () => void }) {
	const c = useColors();
	return (
		<Sheet visible={visible} title={title} onClose={onClose}>
			<Card style={{ padding: 0 }}>
				{options.map((o, i) => (
					<View key={o.value}>
						{i > 0 && <Divider />}
						<ListRow
							title={o.label}
							left={o.color ? <Dot color={o.color} size={10} /> : undefined}
							right={o.value === value ? <Icon ios="checkmark" android="check" color={c.primary} size={15} /> : undefined}
							chevron={false}
							onPress={() => {
								onPick(o.value);
								onClose();
							}}
						/>
					</View>
				))}
			</Card>
		</Sheet>
	);
}

const styles = StyleSheet.create({
	screen: { padding: 16, gap: 12, paddingBottom: 48 },
	card: { borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, padding: 14 },
	row: { flexDirection: "row", alignItems: "center" },
	listRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, paddingVertical: 11 },
	button: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, paddingHorizontal: 16, paddingVertical: 11, borderRadius: 10 },
	buttonSmall: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 8 },
	input: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15 },
	segmented: { flexDirection: "row", padding: 3, borderRadius: 10, gap: 2 },
	segment: { paddingVertical: 7, paddingHorizontal: 12, borderRadius: 8, alignItems: "center", shadowColor: "#000", shadowOffset: { width: 0, height: 1 }, shadowRadius: 2, shadowOpacity: 0 },
	chip: { flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, borderWidth: 1 },
	dot: { width: 8, height: 8, borderRadius: 4 },
	badge: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 999, borderWidth: StyleSheet.hairlineWidth, alignSelf: "flex-start" },
	sheetHeader: { flexDirection: "row", alignItems: "center", paddingHorizontal: 8, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, gap: 8 },
});

/** A − n + stepper for small whole numbers. */
export function Stepper({ label, value, onChange, min = 0, max = 999, hint }: { label?: string; value: number; onChange: (n: number) => void; min?: number; max?: number; hint?: string }) {
	const c = useColors();
	const btn = (d: number, ios: SFSymbol, android: AndroidSymbol, a11y: string) => (
		<Pressable accessibilityLabel={a11y} disabled={value + d < min || value + d > max} onPress={() => onChange(value + d)} style={({ pressed }) => [{ width: 40, height: 38, alignItems: "center", justifyContent: "center", opacity: value + d < min || value + d > max ? 0.3 : pressed ? 0.5 : 1 }]}>
			<Icon ios={ios} android={android} size={14} />
		</Pressable>
	);
	return (
		<View style={{ gap: 4 }}>
			{label && (
				<Txt variant="small" muted>
					{label}
				</Txt>
			)}
			<View style={{ flexDirection: "row", alignItems: "center", alignSelf: "flex-start", borderWidth: StyleSheet.hairlineWidth, borderColor: c.border, borderRadius: 10, backgroundColor: c.card }}>
				{btn(-1, "minus", "remove", `Less${label ? ` ${label}` : ""}`)}
				<Text style={{ minWidth: 36, textAlign: "center", color: c.foreground, fontSize: 15, fontVariant: ["tabular-nums"] }}>{value}</Text>
				{btn(1, "plus", "add", `More${label ? ` ${label}` : ""}`)}
			</View>
			{hint && (
				<Txt variant="caption" muted>
					{hint}
				</Txt>
			)}
		</View>
	);
}

/** A labelled row that opens a picker (select field). */
export function SelectRow({ label, value, placeholder = "Choose", onPress }: { label: string; value?: string | null; placeholder?: string; onPress: () => void }) {
	const c = useColors();
	return (
		<View style={{ gap: 4 }}>
			<Txt variant="small" muted>
				{label}
			</Txt>
			<Pressable onPress={onPress} style={({ pressed }) => [styles.input, { flexDirection: "row", alignItems: "center", borderColor: c.border, backgroundColor: pressed ? c.muted : c.card }]}>
				<Text style={{ flex: 1, color: value ? c.foreground : c.mutedForeground, fontSize: 15 }} numberOfLines={1}>
					{value || placeholder}
				</Text>
				<Icon ios="chevron.up.chevron.down" android="unfold_more" size={13} color={c.mutedForeground} />
			</Pressable>
		</View>
	);
}

export function SwitchRow({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
	const c = useColors();
	return (
		<View style={[styles.row, { justifyContent: "space-between", gap: 12 }]}>
			<Txt variant="label" style={{ flex: 1 }}>
				{label}
			</Txt>
			<Switch value={value} onValueChange={onChange} trackColor={{ true: c.primary }} />
		</View>
	);
}
