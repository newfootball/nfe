import { expect, test } from "bun:test";
import { coverAction, isBlankRgba } from "../scripts/media-covers";

const pixels = (rgba: number[], count = 4) =>
	new Uint8Array(Array.from({ length: count }, () => rgba).flat());

test("transparent and black frames are blank", () => {
	expect(isBlankRgba(pixels([0, 0, 0, 0]))).toBe(true);
	expect(isBlankRgba(pixels([200, 200, 200, 120]))).toBe(true);
	expect(isBlankRgba(pixels([5, 8, 3, 255]))).toBe(true);
	expect(isBlankRgba(pixels([90, 140, 60, 255]))).toBe(false);
});

test("blank covers are repaired before oversized ones are shrunk", () => {
	expect(coverAction({ width: 1920, height: 1080, blank: true })).toBe(
		"repair",
	);
	expect(coverAction({ width: 1920, height: 1080, blank: false })).toBe(
		"shrink",
	);
	expect(coverAction({ width: 1366, height: 720, blank: false })).toBe("keep");
});
