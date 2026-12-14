// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { settle } from "@ui-sdk/core/testing";
import { createAgent } from "@ui-sdk/react/agent";
import { Target } from "lucide-react";
import { afterEach, beforeAll, expect, it } from "vitest";
import { Reminders, type Reminder } from "./reminders";

const items: Reminder[] = [{ key: "goal", icon: Target, text: "Reading is behind pace", to: "#/goals?goal=reading", tone: "warning" }];
beforeAll(() => { Element.prototype.getAnimations ??= () => []; });
afterEach(cleanup);

it("leaves no empty panel when there are no reminders", () => {
	const { container } = render(<Reminders items={[]} />);
	expect(container.childElementCount).toBe(0);
});

it("keeps focus on the disclosure and tabs to the destination when open", async () => {
	const user = userEvent.setup();
	render(<Reminders items={items} />);
	const trigger = screen.getByRole("button", { name: /1 item needs your attention/ });
	await user.tab();
	expect(document.activeElement).toBe(trigger);
	expect(trigger.getAttribute("aria-expanded")).toBe("false");
	await user.keyboard("{Enter}");
	expect(trigger.getAttribute("aria-expanded")).toBe("true");
	await user.tab();
	const link = screen.getByRole("link", { name: items[0].text });
	expect(document.activeElement).toBe(link);
	expect(link.getAttribute("href")).toBe(items[0].to);
	await user.tab({ shift: true });
	await user.keyboard(" ");
	await waitFor(() => expect(screen.queryByRole("link")).toBeNull());
	expect(document.activeElement).toBe(trigger);
});

it("exposes the reminder count and action to UI SDK", async () => {
	render(<Reminders items={items} />);
	const agent = createAgent();
	await act(async () => { await settle(); });
	expect(agent.snapshot().some((item) => item.label?.includes("1 item needs your attention"))).toBe(true);
	await act(async () => {
		const result = await agent.act({ steps: [{ ref: "1 item needs your attention", action: "setOpen", args: [true] }] });
		expect(result.ok, result.error?.message).toBe(true);
	});
	expect(screen.getByRole("link", { name: items[0].text })).toBeTruthy();
});
