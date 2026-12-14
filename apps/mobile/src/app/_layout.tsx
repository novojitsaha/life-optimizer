import "@/polyfills";
import { DarkTheme, DefaultTheme, ThemeProvider } from "expo-router";
import { NativeTabs } from "expo-router/native-tabs";
import * as SplashScreen from "expo-splash-screen";
import { useEffect, useState } from "react";
import { useColorScheme } from "react-native";
import { loadConfig } from "@/lib/config";
import { useColors } from "@/ui";

SplashScreen.preventAutoHideAsync();

export const unstable_settings = { initialRouteName: "today" };

export default function RootLayout() {
	const scheme = useColorScheme();
	const c = useColors();
	const [ready, setReady] = useState(false);
	useEffect(() => {
		loadConfig().finally(() => {
			setReady(true);
			SplashScreen.hideAsync();
		});
	}, []);
	if (!ready) return null;
	const base = scheme === "dark" ? DarkTheme : DefaultTheme;
	return (
		<ThemeProvider value={{ ...base, colors: { ...base.colors, primary: c.primary, background: c.background, card: c.card, border: c.border, text: c.foreground } }}>
			<NativeTabs tintColor={c.primary}>
				<NativeTabs.Trigger name="today">
					<NativeTabs.Trigger.Label>Today</NativeTabs.Trigger.Label>
					<NativeTabs.Trigger.Icon sf="checkmark.circle" md="task_alt" />
				</NativeTabs.Trigger>
				<NativeTabs.Trigger name="calendar">
					<NativeTabs.Trigger.Label>Calendar</NativeTabs.Trigger.Label>
					<NativeTabs.Trigger.Icon sf="calendar" md="calendar_month" />
				</NativeTabs.Trigger>
				<NativeTabs.Trigger name="money">
					<NativeTabs.Trigger.Label>Money</NativeTabs.Trigger.Label>
					<NativeTabs.Trigger.Icon sf="eurosign.circle" md="account_balance_wallet" />
				</NativeTabs.Trigger>
				<NativeTabs.Trigger name="meals">
					<NativeTabs.Trigger.Label>Meals</NativeTabs.Trigger.Label>
					<NativeTabs.Trigger.Icon sf="fork.knife" md="restaurant" />
				</NativeTabs.Trigger>
				<NativeTabs.Trigger name="more">
					<NativeTabs.Trigger.Label>More</NativeTabs.Trigger.Label>
					<NativeTabs.Trigger.Icon sf="ellipsis.circle" md="more_horiz" />
				</NativeTabs.Trigger>
			</NativeTabs>
		</ThemeProvider>
	);
}
