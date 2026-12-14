// The phone's chat connection to a conversation's ChatAgent. The web app
// prefers a WebSocket; the phone uses the agent's HTTP endpoint
// (POST /agents/chat-agent/<id>/http-chat, a server-sent event stream read
// with the AI SDK's DefaultChatTransport), which reads and writes the same
// saved conversation and passes Cloudflare Access with the service token.
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import { fetch as expoFetch } from "expo/fetch";
import { useEffect, useMemo, useState } from "react";
import { apiUrl } from "./api";
import { authHeaders } from "./config";
import { useOnChange } from "./use-on-change";

export async function loadMessages(id: string): Promise<UIMessage[]> {
	try {
		const r = await fetch(apiUrl(`/agents/chat-agent/${id}/get-messages`), { headers: authHeaders() });
		if (!r.ok) return [];
		const m = (await r.json()) as UIMessage[];
		return Array.isArray(m) ? m : [];
	} catch {
		return [];
	}
}

export function useInitialMessages(id: string) {
	const [messages, setMessages] = useState<UIMessage[] | null>(null);
	useOnChange([id], () => setMessages(null));
	useEffect(() => {
		let cancelled = false;
		void loadMessages(id).then((m) => !cancelled && setMessages(m));
		return () => {
			cancelled = true;
		};
	}, [id]);
	return messages;
}

export function useAgentChat(id: string, initial: UIMessage[]) {
	const transport = useMemo(
		() =>
			new DefaultChatTransport<UIMessage>({
				api: apiUrl(`/agents/chat-agent/${id}/http-chat`),
				headers: () => authHeaders(),
				fetch: expoFetch as unknown as typeof globalThis.fetch,
			}),
		[id],
	);
	return useChat({ id, messages: initial, transport });
}
