import type { ComponentProps } from "react";
import { Platform, Pressable } from "react-native";
import type { Stack } from "expo-router";
import { Icon, useColors } from "@/ui";
import type { AndroidSymbol, SFSymbol } from "expo-symbols";

export const stackOptions: ComponentProps<typeof Stack>["screenOptions"] = {
	headerLargeTitle: Platform.OS === "ios",
	headerTransparent: Platform.OS === "ios",
	headerBlurEffect: "systemMaterial",
	headerLargeTitleShadowVisible: false,
	headerShadowVisible: false,
	headerBackButtonDisplayMode: "minimal",
};

/** An icon button for a stack header. */
export function HeaderButton({ ios, android, label, onPress }: { ios: SFSymbol; android: AndroidSymbol; label: string; onPress: () => void }) {
	const c = useColors();
	return (
		<Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={10} style={({ pressed }) => ({ opacity: pressed ? 0.5 : 1, paddingHorizontal: 4 })}>
			<Icon ios={ios} android={android} color={c.primary} size={22} />
		</Pressable>
	);
}
