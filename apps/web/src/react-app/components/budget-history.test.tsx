// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it } from "vitest";
import { BudgetHistory } from "./budget-history";

const overview = {
	currency: "EUR", budgets: { "*": 200 },
	months: [
		{ month: "2026-11", total: { spent: 100, budget: 200, diff: 100, over: false }, categories: [] },
		{ month: "2026-10", total: { spent: 240, budget: 200, diff: -40, over: true }, categories: [] },
	],
};
afterEach(cleanup);

it("exposes the active month and precise overage and keeps the entire row keyboard accessible", async () => {
	const user = userEvent.setup();
	render(<BudgetHistory overview={overview} selected="2026-11" />);
	const current = screen.getByRole("link", { current: true });
	await user.tab();
	expect(document.activeElement).toBe(current);
	expect(current.textContent).toContain("left");
	await user.tab();
	const previous = screen.getByRole("link", { name: /Budget .*200.*40.*over/ });
	expect(document.activeElement).toBe(previous);
	expect(previous.getAttribute("href")).toBe("#/budgets?month=2026-10");
});

it("offers the upload flow for empty history", () => {
	render(<BudgetHistory overview={{ ...overview, months: [] }} selected="all" />);
	expect(screen.getByRole("link").getAttribute("href")).toBe("#/statements");
});
