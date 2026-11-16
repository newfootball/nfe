import { describe, expect, test } from "bun:test";
import { shareLink } from "../src/lib/share-link";

const url = "https://nfe.test/fr/post/p1";
function clipboard(fail = false) {
	const written: string[] = [];
	return {
		written,
		writeText: async (text: string) => {
			if (fail) throw new Error("denied");
			written.push(text);
		},
	};
}
describe("share link", () => {
	test("reports a copy when only the clipboard is available", async () => {
		const c = clipboard();
		expect(await shareLink(url, "Title", { clipboard: c })).toBe("copied");
		expect(c.written).toEqual([url]);
	});
	test("uses the native share sheet when available", async () => {
		const c = clipboard();
		const shared: unknown[] = [];
		const outcome = await shareLink(url, "Title", {
			share: async (d) => {
				shared.push(d);
			},
			clipboard: c,
		});
		expect(outcome).toBe("shared");
		expect(shared).toEqual([{ title: "Title", url }]);
		expect(c.written).toEqual([]);
	});
	test("falls back to the clipboard when native share fails", async () => {
		const c = clipboard();
		const outcome = await shareLink(url, undefined, {
			share: async () => {
				throw new DOMException("blocked", "NotAllowedError");
			},
			clipboard: c,
		});
		expect(outcome).toBe("copied");
		expect(c.written).toEqual([url]);
	});
	test("does not copy when the user dismisses the share sheet", async () => {
		const c = clipboard();
		const outcome = await shareLink(url, undefined, {
			share: async () => {
				throw new DOMException("cancelled", "AbortError");
			},
			clipboard: c,
		});
		expect(outcome).toBe("failed");
		expect(c.written).toEqual([]);
	});
	test("reports failure when copying is denied or unavailable", async () => {
		expect(
			await shareLink(url, undefined, { clipboard: clipboard(true) }),
		).toBe("failed");
		expect(await shareLink(url, undefined, {})).toBe("failed");
	});
});
