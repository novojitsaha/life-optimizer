// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { SelectField } from "./ui";

// jsdom has no Web Animations API; the popup waits on it to finish closing.
beforeAll(() => {
	Element.prototype.getAnimations ??= () => [];
});
afterEach(cleanup);

const options = [
	{ value: "ah", label: "Albert Heijn" },
	{ value: "jumbo", label: "Jumbo" },
	{ value: "lidl", label: "Lidl" },
];
// jsdom doesn't apply :popover-open, so the open list counts as hidden to role queries.
const listbox = () => screen.queryByRole("listbox", { hidden: true });

describe("SelectField (inline, as the grocery store picker)", () => {
	it("is labelled, opens from the keyboard, and picks an option", async () => {
		const onChange = vi.fn();
		render(<SelectField inline label="Grocery store" value="ah" onChange={onChange} options={options} />);
		const trigger = screen.getByRole("combobox", { name: "Grocery store" });
		expect(trigger.textContent).toContain("Albert Heijn");
		trigger.focus();
		await userEvent.keyboard("{Enter}");
		await waitFor(() => expect(trigger.getAttribute("aria-expanded")).toBe("true"));
		expect(listbox()?.getAttribute("aria-label")).toBe("Grocery store");
		// jsdom can't move the highlight inside a popover, so pick with the pointer.
		await userEvent.click(screen.getByRole("option", { name: "Jumbo", hidden: true }));
		expect(onChange).toHaveBeenCalledWith("jumbo");
	});

	it("closes on Escape without changing the value", async () => {
		const onChange = vi.fn();
		render(<SelectField inline label="Grocery store" value="ah" onChange={onChange} options={options} />);
		const trigger = screen.getByRole("combobox", { name: "Grocery store" });
		await userEvent.click(trigger);
		await waitFor(() => expect(trigger.getAttribute("aria-expanded")).toBe("true"));
		await userEvent.keyboard("{Escape}");
		await waitFor(() => expect(trigger.getAttribute("aria-expanded")).toBe("false"));
		expect(onChange).not.toHaveBeenCalled();
	});

	it("can't be changed while disabled", async () => {
		const onChange = vi.fn();
		render(<SelectField inline label="Grocery store" value="ah" onChange={onChange} options={options} disabled />);
		const trigger = screen.getByRole("combobox", { name: "Grocery store" });
		expect(trigger.hasAttribute("data-disabled")).toBe(true);
		await userEvent.click(trigger);
		expect(trigger.getAttribute("aria-expanded")).toBe("false");
		expect(onChange).not.toHaveBeenCalled();
	});
});
