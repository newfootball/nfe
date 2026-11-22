import { expect, test } from "bun:test";
import { commentAge, commentFullDate } from "../src/lib/interactions-contract";

const now = Date.parse("2026-11-05T12:00:00Z");
const age = (iso: string, locale: string) =>
	commentAge(iso, locale, now).replace(/\s/g, " ");

test("comment age is a localized relative time within a week", () => {
	expect(age("2026-11-05T11:59:50Z", "en")).toBe("now");
	expect(age("2026-11-05T11:59:50Z", "fr")).toBe("maintenant");
	expect(age("2026-11-05T11:55:00Z", "en")).toBe("5 min. ago");
	expect(age("2026-11-05T10:00:00Z", "fr")).toBe("il y a 2 h");
	expect(age("2026-11-04T10:00:00Z", "en")).toBe("yesterday");
	expect(age("2026-11-02T10:00:00Z", "fr")).toBe("il y a 3 j");
	expect(age("2026-11-06T12:00:00Z", "en")).toBe("now");
});

test("older comments fall back to a short date, with the year when it differs", () => {
	expect(age("2026-10-01T10:00:00Z", "fr")).toBe("1 oct.");
	expect(age("2025-10-01T10:00:00Z", "en")).toBe("Oct 1, 2025");
});

test("full date carries day, month, year and time", () => {
	const full = commentFullDate("2026-11-05T10:00:00Z", "en");
	expect(full).toContain("November");
	expect(full).toContain("2026");
	expect(commentFullDate("2026-11-05T10:00:00Z", "fr")).toContain("novembre");
});
