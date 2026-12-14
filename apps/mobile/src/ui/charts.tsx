// SVG charts: a line chart (goal history, usage over time) and a donut
// (spending by category).
import { Text, View } from "react-native";
import Svg, { Circle, G, Line, Path, Polyline } from "react-native-svg";
import { useState } from "react";
import { useColors } from "./theme";

export function LineChart({ data, height = 160, target, format = (n) => String(Math.round(n * 100) / 100), xLabel = (x) => x }: { data: { x: string; value: number }[]; height?: number; target?: number | null; format?: (n: number) => string; xLabel?: (x: string) => string }) {
	const c = useColors();
	const [width, setWidth] = useState(0);
	const values = data.map((d) => d.value).concat(target != null ? [target] : []);
	let min = Math.min(...values);
	let max = Math.max(...values);
	if (min === max) {
		min -= 1;
		max += 1;
	}
	const pad = (max - min) * 0.1;
	min -= pad;
	max += pad;
	const left = 44;
	const w = Math.max(1, width - left - 8);
	const h = height - 20;
	const xOf = (i: number) => left + (data.length === 1 ? w / 2 : (i / (data.length - 1)) * w);
	const yOf = (v: number) => 6 + (1 - (v - min) / (max - min)) * (h - 12);
	const ticks = [max - pad, (max + min) / 2, min + pad];
	return (
		<View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ height }}>
			{width > 0 && (
				<Svg width={width} height={h}>
					{ticks.map((t, i) => (
						<Line key={i} x1={left} x2={width - 8} y1={yOf(t)} y2={yOf(t)} stroke={c.border} strokeWidth={1} />
					))}
					{target != null && <Line x1={left} x2={width - 8} y1={yOf(target)} y2={yOf(target)} stroke={c.mutedForeground} strokeDasharray="4 4" strokeWidth={1} />}
					<Polyline points={data.map((d, i) => `${xOf(i)},${yOf(d.value)}`).join(" ")} fill="none" stroke={c.primary} strokeWidth={2} />
					{data.map((d, i) => (
						<Circle key={i} cx={xOf(i)} cy={yOf(d.value)} r={3} fill={c.primary} />
					))}
				</Svg>
			)}
			{width > 0 &&
				ticks.map((t, i) => (
					<Text key={i} style={{ position: "absolute", left: 0, width: left - 4, top: yOf(t) - 7, fontSize: 10, color: c.mutedForeground, textAlign: "right" }}>
						{format(t)}
					</Text>
				))}
			<View style={{ flexDirection: "row", justifyContent: "space-between", marginLeft: left }}>
				{data.length > 0 && <Text style={{ fontSize: 10, color: c.mutedForeground }}>{xLabel(data[0].x)}</Text>}
				{data.length > 1 && <Text style={{ fontSize: 10, color: c.mutedForeground }}>{xLabel(data[data.length - 1].x)}</Text>}
			</View>
		</View>
	);
}

/** Donut of shares; `center` text in the middle. */
export function Donut({ parts, size = 180, thickness = 26, center, sub }: { parts: { value: number; color: string }[]; size?: number; thickness?: number; center?: string; sub?: string }) {
	const c = useColors();
	const total = parts.reduce((s, p) => s + Math.max(0, p.value), 0) || 1;
	const r = (size - thickness) / 2;
	const cx = size / 2;
	const sweeps = parts.map((p) => (Math.max(0, p.value) / total) * Math.PI * 2);
	const arcs = parts.map((p, i) => {
		const sweep = sweeps[i];
		const start = -Math.PI / 2 + sweeps.slice(0, i).reduce((a, b) => a + b, 0);
		const end = start + sweep - 0.012;
		const large = end - start > Math.PI ? 1 : 0;
		const d = `M ${cx + r * Math.cos(start)} ${cx + r * Math.sin(start)} A ${r} ${r} 0 ${large} 1 ${cx + r * Math.cos(end)} ${cx + r * Math.sin(end)}`;
		return { d, color: p.color, full: sweep >= Math.PI * 2 - 0.001 };
	});
	return (
		<View style={{ width: size, height: size, alignSelf: "center" }}>
			<Svg width={size} height={size}>
				<G>
					<Circle cx={cx} cy={cx} r={r} stroke={c.muted} strokeWidth={thickness} fill="none" />
					{arcs.map((a, i) => (a.full ? <Circle key={i} cx={cx} cy={cx} r={r} stroke={a.color} strokeWidth={thickness} fill="none" /> : <Path key={i} d={a.d} stroke={a.color} strokeWidth={thickness} fill="none" />))}
				</G>
			</Svg>
			{center && (
				<View style={{ position: "absolute", inset: 0, alignItems: "center", justifyContent: "center" }}>
					<Text style={{ fontSize: 20, fontWeight: "700", color: c.foreground }}>{center}</Text>
					{sub && <Text style={{ fontSize: 12, color: c.mutedForeground }}>{sub}</Text>}
				</View>
			)}
		</View>
	);
}

/** A small ring (calendar day: share of habits done). */
export function Ring({ value, size = 16, stroke = 2.5, color }: { value: number; size?: number; stroke?: number; color?: string }) {
	const c = useColors();
	const r = (size - stroke) / 2;
	const len = 2 * Math.PI * r;
	return (
		<Svg width={size} height={size} style={{ transform: [{ rotate: "-90deg" }] }}>
			<Circle cx={size / 2} cy={size / 2} r={r} stroke={c.muted} strokeWidth={stroke} fill="none" />
			<Circle cx={size / 2} cy={size / 2} r={r} stroke={color ?? c.positive} strokeWidth={stroke} fill="none" strokeDasharray={`${len * Math.max(0, Math.min(1, value))} ${len}`} strokeLinecap="round" />
		</Svg>
	);
}
