// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { settle } from "@ui-sdk/core/testing";
import { createAgent } from "@ui-sdk/react/agent";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import type { DayOverviewResponse } from "@life-optimizer/shared/life";
import { getToday } from "@/api";
import { longDate } from "@/lib/dates";
import { Schedule } from "./schedule";

vi.mock("@/api", () => ({ getToday: vi.fn() }));

const day: DayOverviewResponse = {
	date: "2026-12-14", today: "2026-12-14", timezone: "UTC", is_today: true, weekday: "Monday", habits: [], goals: [],
	events: [{ event_id: "event", occurrence_date: "2026-12-14", title: "Lunch", all_day: false, start: "2026-12-14T12:00:00Z",
		end: "2026-12-14T13:00:00Z", location: null, notes: null, color: null, area: null, source_id: null, recurring: false, read_only: false }],
};

beforeAll(() => {
	globalThis.ResizeObserver ??= class {
		observe() {}
		unobserve() {}
		disconnect() {}
	};
	Element.prototype.getAnimations ??= () => [];
});
afterEach(cleanup);

it("navigates dates from one tab stop and announces the new day and empty state", async () => {
	const user = userEvent.setup();
	vi.mocked(getToday).mockResolvedValueOnce({ ...day, date: "2026-12-15", events: [], is_today: false });
	render(<Schedule day={day} />);
	await user.tab();
	await user.tab();
	expect(document.activeElement).toBe(screen.getByRole("radio", { name: longDate(day.today) }));
	await user.keyboard("{ArrowRight}");
	expect(getToday).toHaveBeenCalledWith("2026-12-15");
	const empty = await screen.findByText("No events scheduled");
	expect(empty.closest("[aria-live=polite]")?.textContent).toContain(longDate("2026-12-15") + ", 0 events");
	expect(screen.getByRole("link", { name: "Calendar" }).getAttribute("href")).toBe("#/calendar?date=2026-12-15&view=day");
	await user.keyboard("{ArrowLeft}");
	expect(screen.getByText("Lunch")).toBeTruthy();
	expect(screen.getByRole("radio", { checked: true })).toBe(document.activeElement);
});

it("respects the week start and allows the SDK to select another day", async () => {
	vi.mocked(getToday).mockRejectedValueOnce(new Error("offline"));
	render(<Schedule day={day} weekStartsOn="sunday" />);
	const agent = createAgent();
	await act(async () => { await settle(); });
	expect(screen.getAllByRole("radio")[0].getAttribute("aria-label")).toBe(longDate("2026-12-13"));
	expect(agent.snapshot().map((entry) => entry.label)).toContain("Schedule date");
	const result = await agent.act({ steps: [{ ref: "Schedule date", action: "setValue", args: ["2026-12-13"] }] });
	expect(result.ok, result.error?.message).toBe(true);
	expect(await screen.findByText(/Couldn’t load the schedule/)).toBeTruthy();
});
