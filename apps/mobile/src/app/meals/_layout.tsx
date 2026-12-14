import { Stack } from "expo-router";
import { stackOptions } from "@/components/nav";

export default function Layout() {
	return <Stack screenOptions={stackOptions} />;
}
