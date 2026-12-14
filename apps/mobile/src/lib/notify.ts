import { Alert } from "react-native";
import * as Haptics from "expo-haptics";

export const showError = (e: unknown) => Alert.alert("Something went wrong", e instanceof Error ? e.message : String(e));

/** Run an action; show its error instead of throwing. Returns whether it worked. */
export async function attempt(fn: () => Promise<unknown>): Promise<boolean> {
	try {
		await fn();
		return true;
	} catch (e) {
		showError(e);
		return false;
	}
}

export function confirm(title: string, message: string, action: string, onConfirm: () => void, destructive = true) {
	Alert.alert(title, message, [
		{ text: "Cancel", style: "cancel" },
		{ text: action, style: destructive ? "destructive" : "default", onPress: onConfirm },
	]);
}

export const tick = () => void Haptics.selectionAsync().catch(() => {});
export const success = () => void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
