// A small Markdown renderer for AI text (digests, chat answers): headings,
// paragraphs, bullet and numbered lists, **bold**, *italic*, `code`, code
// blocks and simple tables. Enough for what the models write.
import { Fragment, type ReactNode } from "react";
import { ScrollView, Text, View, type TextStyle } from "react-native";
import { useColors } from "./theme";

function inline(text: string, base: TextStyle, code: TextStyle): ReactNode[] {
	const out: ReactNode[] = [];
	const re = /(\*\*[^*]+\*\*|__[^_]+__|`[^`]+`|\*[^*\s][^*]*\*|\[[^\]]+\]\([^)]+\))/g;
	let last = 0;
	let m: RegExpExecArray | null;
	let i = 0;
	while ((m = re.exec(text))) {
		if (m.index > last) out.push(text.slice(last, m.index));
		const t = m[0];
		if (t.startsWith("**") || t.startsWith("__"))
			out.push(
				<Text key={i++} style={[base, { fontWeight: "700" }]}>
					{inline(t.slice(2, -2), base, code)}
				</Text>,
			);
		else if (t.startsWith("`"))
			out.push(
				<Text key={i++} style={code}>
					{t.slice(1, -1)}
				</Text>,
			);
		else if (t.startsWith("["))
			out.push(
				<Text key={i++} style={[base, { textDecorationLine: "underline" }]}>
					{t.slice(1, t.indexOf("]"))}
				</Text>,
			);
		else
			out.push(
				<Text key={i++} style={[base, { fontStyle: "italic" }]}>
					{t.slice(1, -1)}
				</Text>,
			);
		last = m.index + t.length;
	}
	if (last < text.length) out.push(text.slice(last));
	return out;
}

export function Markdown({ children, size = 15 }: { children: string; size?: number }) {
	const c = useColors();
	const base: TextStyle = { color: c.foreground, fontSize: size, lineHeight: size * 1.45 };
	const code: TextStyle = { fontFamily: "Menlo", fontSize: size - 2, backgroundColor: c.muted, color: c.foreground };
	const lines = children.replace(/\r/g, "").split("\n");
	const blocks: ReactNode[] = [];
	let k = 0;
	for (let i = 0; i < lines.length; i++) {
		const line = lines[i];
		if (!line.trim()) continue;
		if (line.startsWith("```")) {
			const body: string[] = [];
			for (i++; i < lines.length && !lines[i].startsWith("```"); i++) body.push(lines[i]);
			blocks.push(
				<ScrollView key={k++} horizontal style={{ backgroundColor: c.muted, borderRadius: 8 }} contentContainerStyle={{ padding: 10 }}>
					<Text style={code}>{body.join("\n")}</Text>
				</ScrollView>,
			);
			continue;
		}
		const h = /^(#{1,6})\s+(.*)$/.exec(line);
		if (h) {
			blocks.push(
				<Text key={k++} style={[base, { fontWeight: "700", fontSize: size + (h[1].length <= 2 ? 3 : 1) }]}>
					{inline(h[2], base, code)}
				</Text>,
			);
			continue;
		}
		if (/^\s*\|/.test(line)) {
			const rows: string[][] = [];
			for (; i < lines.length && /^\s*\|/.test(lines[i]); i++) {
				if (/^\s*\|?\s*:?-{2,}/.test(lines[i].replace(/\|/g, "|"))) continue;
				rows.push(lines[i].trim().replace(/^\||\|$/g, "").split("|").map((s) => s.trim()));
			}
			i--;
			blocks.push(
				<ScrollView key={k++} horizontal>
					<View style={{ borderWidth: 1, borderColor: c.border, borderRadius: 8 }}>
						{rows.map((r, ri) => (
							<View key={ri} style={{ flexDirection: "row", borderTopWidth: ri ? 1 : 0, borderColor: c.border, backgroundColor: ri === 0 ? c.muted : undefined }}>
								{r.map((cell, ci) => (
									<Text key={ci} style={[base, { fontSize: size - 2, minWidth: 90, maxWidth: 200, padding: 6, fontWeight: ri === 0 ? "600" : "400" }]}>
										{inline(cell, base, code)}
									</Text>
								))}
							</View>
						))}
					</View>
				</ScrollView>,
			);
			continue;
		}
		const li = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(line);
		if (li) {
			const indent = Math.min(3, Math.floor(li[1].length / 2));
			blocks.push(
				<View key={k++} style={{ flexDirection: "row", paddingLeft: indent * 14, gap: 6 }}>
					<Text style={[base, { color: c.mutedForeground }]}>{/\d/.test(li[2]) ? li[2] : "•"}</Text>
					<Text style={[base, { flex: 1 }]}>{inline(li[3], base, code)}</Text>
				</View>,
			);
			continue;
		}
		// Paragraph: join following plain lines.
		const para = [line];
		while (i + 1 < lines.length && lines[i + 1].trim() && !/^(\s*([-*+]|\d+[.)])\s|#{1,6}\s|```|\s*\|)/.test(lines[i + 1])) para.push(lines[++i]);
		blocks.push(
			<Text key={k++} style={base}>
				{inline(para.join(" "), base, code)}
			</Text>,
		);
	}
	return <View style={{ gap: 8 }}>{blocks.map((b, i) => <Fragment key={i}>{b}</Fragment>)}</View>;
}
