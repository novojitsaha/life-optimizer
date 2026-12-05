import { describe, expect, it } from "vitest";
import { expandEvents } from "./recurrence";
import { parseDuration, parseIcs } from "./ics";

const TZ = "Europe/Amsterdam";
const FEED = [
	"BEGIN:VCALENDAR",
	"VERSION:2.0",
	"BEGIN:VEVENT",
	"UID:weekly@google.com",
	"DTSTART;TZID=Europe/Amsterdam:20261005T090000",
	"DTEND;TZID=Europe/Amsterdam:20261005T093000",
	"RRULE:FREQ=WEEKLY;BYDAY=MO",
	"EXDATE;TZID=Europe/Amsterdam:20261012T090000",
	"SUMMARY:Planning\\, weekly",
	"DESCRIPTION:Line one\\nLine two with a long text that is folded",
	"  onto the next line",
	"BEGIN:VALARM",
	"ACTION:DISPLAY",
	"DESCRIPTION:Reminder",
	"END:VALARM",
	"END:VEVENT",
	"BEGIN:VEVENT",
	"UID:weekly@google.com",
	"RECURRENCE-ID;TZID=Europe/Amsterdam:20261019T090000",
	"DTSTART;TZID=Europe/Amsterdam:20261019T110000",
	"DTEND;TZID=Europe/Amsterdam:20261019T113000",
	"SUMMARY:Planning (moved)",
	"END:VEVENT",
	"BEGIN:VEVENT",
	"UID:holiday@google.com",
	"DTSTART;VALUE=DATE:20261225",
	"DTEND;VALUE=DATE:20261227",
	"SUMMARY:Christmas",
	"END:VEVENT",
	"BEGIN:VEVENT",
	"UID:utc@google.com",
	"DTSTART:20261020T170000Z",
	"DURATION:PT1H30M",
	"SUMMARY:Call",
	"LOCATION:Zoom",
	"END:VEVENT",
	"BEGIN:VEVENT",
	"UID:cancelled@google.com",
	"DTSTART:20261021T170000Z",
	"STATUS:CANCELLED",
	"SUMMARY:Gone",
	"END:VEVENT",
	"BEGIN:VEVENT",
	"UID:old@google.com",
	"DTSTART:20200101T170000Z",
	"SUMMARY:Too old",
	"END:VEVENT",
	"END:VCALENDAR",
].join("\r\n");

describe("ics import", () => {
	const feed = parseIcs(FEED, { id: "src", color: "#4285f4" }, TZ, "2026-10-01");
	it("parses events, text escapes, folding and all-day dates", () => {
		const by = Object.fromEntries(feed.events.map((e) => [e.external_id, e]));
		expect(Object.keys(by).sort()).toEqual(["holiday@google.com", "utc@google.com", "weekly@google.com"]);
		expect(by["weekly@google.com"]).toMatchObject({ title: "Planning, weekly", start: "2026-10-05T07:00:00.000Z", rrule: "FREQ=WEEKLY;BYDAY=MO", source: "ics", color: "#4285f4" });
		expect(by["weekly@google.com"].notes).toBe("Line one\nLine two with a long text that is folded onto the next line");
		expect(by["holiday@google.com"]).toMatchObject({ all_day: 1, start: "2026-12-25", end: "2026-12-27" });
		expect(by["utc@google.com"]).toMatchObject({ end: "2026-10-20T18:30:00.000Z", location: "Zoom" });
	});
	it("turns EXDATE and RECURRENCE-ID into exceptions", () => {
		const occ = expandEvents(feed.events, feed.exceptions, "2026-10-01", "2026-10-31", TZ).filter((o) => o.event_id.includes("weekly"));
		expect(occ.map((o) => [o.occurrence_date, o.title, o.start])).toEqual([
			["2026-10-05", "Planning, weekly", "2026-10-05T07:00:00.000Z"],
			["2026-10-19", "Planning (moved)", "2026-10-19T09:00:00.000Z"],
			["2026-10-26", "Planning, weekly", "2026-10-26T08:00:00.000Z"],
		]);
		expect(occ.every((o) => o.read_only)).toBe(true);
	});
	it("parses durations", () => {
		expect(parseDuration("PT1H30M")).toBe(5_400_000);
		expect(parseDuration("P1D")).toBe(86_400_000);
		expect(parseDuration("P1W")).toBe(604_800_000);
	});
});
