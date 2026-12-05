// The undo log for changes the chat makes (ai_actions): shared by the
// calendar/habit tools and the meal tools.
import { z } from "zod";
import type { ApifyConfig } from "./meals/ah";
import { newId } from "./life/store";

export interface ActionContext {
	db: D1Database;
	conversationId?: string;
	/** Albert Heijn via Apify, when APIFY_TOKEN is set. */
	apify?: ApifyConfig;
}

export interface ActionResult {
	ok: boolean;
	action_id?: string;
	summary?: string;
	error?: string;
	[k: string]: unknown;
}

export interface ActionTool<S extends z.ZodObject = z.ZodObject> {
	name: string;
	description: string;
	inputSchema: S;
	execute(input: z.infer<S>, ctx: ActionContext): Promise<ActionResult>;
}
export const action = <S extends z.ZodObject>(t: ActionTool<S>) => t;

/** Store a change with the state before it; returns the action id for Undo. */
export async function recordAction(ctx: ActionContext, tool: string, summary: string, before: unknown, created: string[] = []): Promise<string> {
	const id = newId();
	await ctx.db
		.prepare("INSERT INTO ai_actions (id, conversation_id, tool, summary, before, created) VALUES (?, ?, ?, ?, ?, ?)")
		.bind(id, ctx.conversationId ?? null, tool, summary, JSON.stringify(before), JSON.stringify(created))
		.run();
	return id;
}
