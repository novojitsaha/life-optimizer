// Cross-tab links. Expo Router hrefs for screens other tabs open.
import { randomUUID } from "expo-crypto";
import type { Href } from "expo-router";

/** A new chat, optionally with a question to send straight away. */
export const chatHref = (q?: string): Href => ({ pathname: "/more/chat/[id]", params: { id: randomUUID(), ...(q ? { q } : {}) } });
export const merchantHref = (key: string): Href => ({ pathname: "/money/merchant/[key]", params: { key } });
export const transactionsHref = (params: Record<string, string | undefined>): Href => ({ pathname: "/money/transactions", params: Object.fromEntries(Object.entries(params).filter(([, v]) => v)) as Record<string, string> });
export const goalHref = (id: string): Href => ({ pathname: "/today/goal/[id]", params: { id } });
