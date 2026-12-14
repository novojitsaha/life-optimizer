// Where the app finds the Worker, and how it gets past Cloudflare Access.
//
// The web app lives behind Cloudflare Access, which signs a browser in with a
// cookie. A native app has no such cookie, so it sends an Access *service
// token* on every request (CF-Access-Client-Id / CF-Access-Client-Secret).
// Create one in Zero Trust → Access → Service credentials, and add a
// "Service Auth" policy for it to the life.novojitsaha.com application.
// The token is kept in the device keychain (expo-secure-store).
import * as SecureStore from "expo-secure-store";
import { useSyncExternalStore } from "react";

export interface ServerConfig {
	baseUrl: string;
	clientId: string;
	clientSecret: string;
}

export const DEFAULT_BASE_URL = "https://life.novojitsaha.com";
const KEY = "server-config";

let current: ServerConfig = { baseUrl: DEFAULT_BASE_URL, clientId: "", clientSecret: "" };
let loaded = false;
const listeners = new Set<() => void>();

export async function loadConfig(): Promise<ServerConfig> {
	try {
		const raw = await SecureStore.getItemAsync(KEY);
		if (raw) current = { ...current, ...(JSON.parse(raw) as Partial<ServerConfig>) };
	} catch {
		/* keychain unavailable (web): keep defaults */
	}
	loaded = true;
	listeners.forEach((l) => l());
	return current;
}

export async function saveConfig(next: ServerConfig) {
	current = { ...next, baseUrl: next.baseUrl.trim().replace(/\/+$/, "") || DEFAULT_BASE_URL };
	try {
		await SecureStore.setItemAsync(KEY, JSON.stringify(current));
	} catch {
		/* web: kept for this session only */
	}
	listeners.forEach((l) => l());
}

export const getConfig = () => current;
export const isConfigured = () => !!(current.clientId && current.clientSecret);

/** Headers that let a request through Cloudflare Access. */
export function authHeaders(): Record<string, string> {
	return current.clientId ? { "CF-Access-Client-Id": current.clientId, "CF-Access-Client-Secret": current.clientSecret } : {};
}

export function useConfig(): { config: ServerConfig; loaded: boolean } {
	const config = useSyncExternalStore(
		(l) => {
			listeners.add(l);
			return () => listeners.delete(l);
		},
		() => current,
	);
	return { config, loaded };
}
