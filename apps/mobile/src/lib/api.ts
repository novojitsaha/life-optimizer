// API client: the same endpoints as the web app's src/react-app/api.ts, with
// the server address and the Cloudflare Access service token from config.
import { authHeaders, getConfig } from "./config";
import type {
	Conversation,
	Digest,
	Memory,
	UsageOverview,
	BudgetOverview,
	Dashboard,
	MerchantDetail,
	MerchantSummary,
	RecurringOverview,
	Statement,
	StatementWithTransactions,
	StatementReview,
	ConfirmReviewBody,
	TransactionList,
} from "@life-optimizer/shared/api";
import type { Category } from "@life-optimizer/shared/categories";
import type {
	CalendarEvent,
	CalendarSourceInfo,
	DayOverviewResponse,
	EditScope,
	EventInput,
	GoalCheckin,
	GoalInput,
	GoalWithProgress,
	HabitInput,
	HabitLog,
	HabitDaySummary,
	HabitWithStats,
	Occurrence,
} from "@life-optimizer/shared/life";
import type { Batch, CookSession, DayStatus, PantryStatus, Receipt, WeeklyReview, GroceryItem, GroceryList, MealProfile, MealSlot, NutritionTarget, PlanView, Recipe } from "@life-optimizer/shared/meals";

export class ApiError extends Error {
	constructor(
		message: string,
		readonly status: number,
	) {
		super(message);
	}
}

export const apiUrl = (path: string) => `${getConfig().baseUrl}${path}`;

async function request<T>(path: string, init?: RequestInit): Promise<T> {
	let res: Response;
	try {
		res = await fetch(apiUrl(path), { ...init, headers: { ...authHeaders(), ...(init?.headers as Record<string, string> | undefined) } });
	} catch {
		throw new ApiError("Can't reach the server. Check your connection and the server address in Settings.", 0);
	}
	// Cloudflare Access answers an unauthenticated request with its login page
	// (HTML, or a redirect to it) instead of the API's JSON.
	const type = res.headers.get("content-type") ?? "";
	if (res.status === 401 || res.status === 403 || (res.ok && res.status !== 204 && !type.includes("json"))) {
		throw new ApiError("Cloudflare Access refused the request. Add a service token in Settings.", res.status || 401);
	}
	if (!res.ok) {
		const body = (await res.json().catch(() => null)) as { error?: string } | null;
		throw new ApiError(body?.error ?? `Request failed (${res.status})`, res.status);
	}
	return (res.status === 204 ? undefined : await res.json()) as T;
}
const send = <T>(method: string, path: string, body?: unknown) =>
	request<T>(path, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
const qs = (params: Record<string, string | null | undefined>) => {
	const q = new URLSearchParams();
	for (const [k, v] of Object.entries(params)) if (v) q.set(k, v);
	return q.toString();
};

// Statements
export const listStatements = () => request<Statement[]>("/api/statements");
export const getStatement = (id: string) => request<StatementWithTransactions>(`/api/statements/${id}`);
export const deleteStatement = (id: string) => request<{ deleted_transactions: number }>(`/api/statements/${id}`, { method: "DELETE" });
export const getStatementReview = (id: string) => request<StatementReview>(`/api/statements/${id}/review`);
export const confirmStatementReview = (id: string, body: ConfirmReviewBody) =>
	send<{ statement: Statement; inserted: number }>("POST", `/api/statements/${id}/confirm`, body);
/** A file picked on the device (expo-document-picker / expo-image-picker). */
export interface PickedFile {
	uri: string;
	name: string;
	mimeType: string;
}
const formFile = (f: PickedFile) => ({ uri: f.uri, name: f.name, type: f.mimeType }) as unknown as Blob;

/**
 * Upload a statement PDF. The web app renders scanned (image-only) PDFs to
 * page images in the browser first; the phone sends the PDF alone, so a scan
 * is read from the PDF's text layer only (text PDFs from banks work fully).
 */
export function uploadStatement(file: PickedFile) {
	const form = new FormData();
	form.append("file", formFile(file), file.name);
	return request<Statement>("/api/statements", { method: "POST", body: form });
}

// Dashboard and transactions
export const getDashboard = (period: string | null) => request<Dashboard>(`/api/dashboard?${qs({ period })}`);
export const listTransactions = (params: Record<string, string | null | undefined>) =>
	request<TransactionList>(`/api/transactions?${qs(params)}`);
export const setCategory = (id: string, category: Category, scope: "one" | "merchant") =>
	send<{ updated: number }>("PATCH", `/api/transactions/${id}`, { category, scope });
export const dismissFlag = (transaction_id: string, code: string) => send<void>("POST", "/api/flags/dismiss", { transaction_id, code });

// Merchants
const mk = (key: string) => encodeURIComponent(key);
export const listMerchants = () => request<MerchantSummary[]>("/api/merchants");
export const getMerchant = (key: string) => request<MerchantDetail>(`/api/merchants/${mk(key)}`);
export const renameMerchant = (key: string, name: string) =>
	send<{ merchant_key: string; merchant: string }>("POST", `/api/merchants/${mk(key)}/rename`, { name });
export const mergeMerchant = (key: string, into: string) =>
	send<{ merchant_key: string; merchant: string }>("POST", `/api/merchants/${mk(key)}/merge`, { into });
export const splitVariant = (key: string, variant_key: string, name: string) =>
	send<{ merchant_key: string }>("POST", `/api/merchants/${mk(key)}/split`, { variant_key, name });

// Recurring
export const getRecurring = () => request<RecurringOverview>("/api/recurring");
export const markRecurring = (body: { transaction_id?: string; merchant_key?: string; amount?: number }) =>
	send<{ id: number }>("POST", "/api/recurring", body);
export const deleteRecurring = (id: number) => request<void>(`/api/recurring/${id}`, { method: "DELETE" });
export const dismissSuggestion = (key: string) => send<void>("POST", `/api/recurring/suggestions/${mk(key)}/dismiss`);

// Budgets
export const getBudgets = () => request<BudgetOverview>("/api/budgets");
export const setBudget = (category: string, amount: number | null) => send<unknown>("PUT", `/api/budgets/${mk(category)}`, { amount });

export const getUsage = () => request<UsageOverview>("/api/usage");
export const listConversations = () => request<Conversation[]>("/api/conversations");
export const renameConversation = (id: string, title: string) => send<unknown>("PATCH", `/api/conversations/${id}`, { title });
export const deleteConversation = (id: string) => request<void>(`/api/conversations/${id}`, { method: "DELETE" });
export const getDigest = (month: string) => request<{ digest: Digest | null; generating: boolean }>(`/api/digest?month=${month}`);
export const listMemories = () => request<Memory[]>("/api/memories");
export const addMemory = (kind: string, text: string) => send<{ id: number }>("POST", "/api/memories", { kind, text });
export const updateMemory = (id: number, kind: string, text: string) => send<unknown>("PATCH", `/api/memories/${id}`, { kind, text });
export const deleteMemory = (id: number) => request<void>(`/api/memories/${id}`, { method: "DELETE" });

// Life: calendar, habits, goals
export const getToday = (date?: string) => request<DayOverviewResponse>(`/api/today?${qs({ date })}`);
export const getLifeSettings = () => request<{ timezone: string; week_start: "monday" | "sunday"; today: string }>("/api/settings");
export const updateLifeSettings = (body: { timezone?: string; week_start?: "monday" | "sunday" }) => send<unknown>("PATCH", "/api/settings", body);
export const listEvents = (from: string, to: string, q?: string) => request<{ timezone: string; occurrences: Occurrence[] }>(`/api/events?${qs({ from, to, q })}`);
export const getEvent = (id: string) => request<CalendarEvent>(`/api/events/${encodeURIComponent(id)}`);
export const createEvent = (body: EventInput) => send<CalendarEvent>("POST", "/api/events", body);
const scopeQs = (scope?: EditScope, occurrence?: string) => qs({ scope, occurrence });
export const updateEvent = (id: string, body: Partial<EventInput>, scope?: EditScope, occurrence?: string) =>
	send<unknown>("PATCH", `/api/events/${encodeURIComponent(id)}?${scopeQs(scope, occurrence)}`, body);
export const deleteEvent = (id: string, scope?: EditScope, occurrence?: string) => send<unknown>("DELETE", `/api/events/${encodeURIComponent(id)}?${scopeQs(scope, occurrence)}`);
export const listHabits = (includeArchived = false) => request<{ today: string; habits: HabitWithStats[] }>(`/api/habits?${qs({ include_archived: includeArchived ? "1" : null })}`);
export const createHabit = (body: Partial<HabitInput>) => send<{ id: string }>("POST", "/api/habits", body);
export const updateHabit = (id: string, body: Partial<HabitInput> & { archived?: boolean }) => send<unknown>("PATCH", `/api/habits/${id}`, body);
export const deleteHabit = (id: string) => send<{ result: "deleted" | "archived" }>("DELETE", `/api/habits/${id}`);
export const getHabitDays = (from: string, to: string) => request<HabitDaySummary[]>(`/api/habits/days?${qs({ from, to })}`);
export const getHabitLogs = (id: string, from?: string, to?: string) => request<HabitLog[]>(`/api/habits/${id}/logs?${qs({ from, to })}`);
export const setHabitLog = (id: string, date: string, body: { status: HabitLog["status"]; count?: number; note?: string | null }) => send<HabitLog>("PUT", `/api/habits/${id}/logs/${date}`, body);
export const clearHabitLog = (id: string, date: string) => send<unknown>("DELETE", `/api/habits/${id}/logs/${date}`);
export const listGoals = (status = "all") => request<{ today: string; goals: GoalWithProgress[] }>(`/api/goals?${qs({ status })}`);
export const createGoal = (body: Partial<GoalInput>) => send<{ id: string }>("POST", "/api/goals", body);
export const updateGoal = (id: string, body: Partial<GoalInput>) => send<unknown>("PATCH", `/api/goals/${id}`, body);
export const deleteGoal = (id: string) => send<unknown>("DELETE", `/api/goals/${id}`);
export const listCheckins = (id: string) => request<GoalCheckin[]>(`/api/goals/${id}/checkins`);
export const addCheckin = (id: string, body: { date?: string; value?: number | null; note?: string | null }) => send<{ id: number }>("POST", `/api/goals/${id}/checkins`, body);
export const deleteCheckin = (id: string, checkinId: number) => send<unknown>("DELETE", `/api/goals/${id}/checkins/${checkinId}`);
export const listCalendars = () => request<CalendarSourceInfo[]>("/api/calendars");
export const addCalendar = (body: { name: string; url: string; color?: string | null }) => send<{ id: string; events: number }>("POST", "/api/calendars", body);
export const updateCalendar = (id: string, body: { name?: string; color?: string | null; enabled?: boolean }) => send<unknown>("PATCH", `/api/calendars/${id}`, body);
export const syncCalendar = (id: string) => send<{ events: number }>("POST", `/api/calendars/${id}/sync`);
export const deleteCalendar = (id: string) => send<unknown>("DELETE", `/api/calendars/${id}`);
export const undoAiAction = (id: string) => send<{ ok: true }>("POST", `/api/ai-actions/${id}/undo`);

// Meals
export const getMealProfile = () =>
	request<{ today: string; profile: MealProfile; weight: { date: string; weight_kg: number } | null; targets: { today: NutritionTarget | null; training: NutritionTarget | null }; setup_missing: string[] }>("/api/meals/profile");
export const updateMealProfile = (patch: Partial<Omit<MealProfile, "rules">> & { rules?: Partial<MealProfile["rules"]> }) => send<MealProfile>("PATCH", "/api/meals/profile", patch);
export const getMealPlan = (week?: string) => request<PlanView>(`/api/meal-plans?${qs({ week })}`);
export const confirmMealPlan = (week: string) => send<{ plan_id: string; list_id: string }>("POST", `/api/meal-plans/confirm?${qs({ week })}`);
export const getGroceryList = (week?: string) => request<(GroceryList & { items: GroceryItem[]; week_start: string | null }) | null>(`/api/grocery-lists?${qs({ week })}`);
export const checkGroceryItem = (id: string, checked: boolean) => send<unknown>("PATCH", `/api/grocery-items/${id}`, { checked });
export const getMealDay = (date?: string) => request<DayStatus>(`/api/meals/day?${qs({ date })}`);
export const logMeal = (body: { date: string; slot: MealSlot; status: "eaten" | "skipped"; portions?: number }) => send<DayStatus>("POST", "/api/meal-logs", body);
export const deleteMealLog = (id: string) => send<DayStatus>("DELETE", `/api/meal-logs/${id}`);
export const getCookSessions = (week: string) => request<CookSession[]>(`/api/cook-sessions?${qs({ week })}`);
export const getCookSession = (id: string) => request<CookSession & { recipes: Recipe[] }>(`/api/cook-sessions/${id}`);
export const scheduleCookSessions = (week: string) => send<CookSession[]>("POST", `/api/cook-sessions?${qs({ week })}`);
export const recordBatch = (body: { recipe_id: string; cooked_on: string; portions?: number; freeze?: number; cooked_grams?: number | null }) => send<{ batches: Batch[]; linked_slots: number }>("POST", "/api/batches", body);
export const getMealReview = (week: string) => request<WeeklyReview>(`/api/meals/review?${qs({ week })}`);
export const getPantry = () => request<PantryStatus & { today: string }>("/api/pantry");
export const updatePantryItem = (id: string, body: { quantity?: number; location?: "pantry" | "fridge" | "freezer"; use_by?: string | null }) => send<{ ok: true }>("PATCH", `/api/pantry/${id}`, body);
export const listReceipts = () => request<Receipt[]>("/api/receipts");
export const deleteReceipt = (id: string) => send<{ ok: true }>("DELETE", `/api/receipts/${id}`);
export async function uploadReceipt(file: PickedFile): Promise<Receipt> {
	const form = new FormData();
	form.append("file", formFile(file), file.name);
	return request<Receipt>("/api/receipts", { method: "POST", body: form });
}
export const listRecipes = (params: { q?: string; meal_type?: string } = {}) => request<Recipe[]>(`/api/recipes?${qs(params)}`);
export const getRecipe = (id: string) => request<Recipe>(`/api/recipes/${id}`);
export const updateRecipe = (id: string, body: { rating?: number | null; archived?: boolean; notes?: string | null }) => send<Recipe>("PATCH", `/api/recipes/${id}`, body);
