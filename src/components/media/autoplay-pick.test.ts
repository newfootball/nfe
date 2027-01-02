import { expect, test } from "bun:test";
import { nextVideo, pickVideo, visibleShare } from "./autoplay-pick";

const viewport = 664;

test("the video nearest the middle wins over another fully visible one", () => {
	const boxes = [
		{ top: 60, height: 219 },
		{ top: 300, height: 219 },
	];
	expect(pickVideo(boxes, viewport, -1)).toBe(1);
	expect(pickVideo([...boxes].reverse(), viewport, -1)).toBe(0);
});
test("scrolling back hands playback to the previous video", () => {
	const at = (scroll: number) => [
		{ top: 100 - scroll, height: 390 },
		{ top: 670 - scroll, height: 390 },
	];
	expect(pickVideo(at(0), viewport, -1)).toBe(0);
	expect(pickVideo(at(570), viewport, 0)).toBe(1);
	expect(pickVideo(at(0), viewport, 1)).toBe(0);
});
test("the current video keeps playing until a rival is clearly closer", () => {
	const at = (shift: number) => [
		{ top: 80 - shift, height: 200 },
		{ top: 348 - shift, height: 200 },
	];
	expect(pickVideo(at(5), viewport, 0)).toBe(0);
	expect(pickVideo(at(5), viewport, 1)).toBe(1);
	expect(pickVideo(at(40), viewport, 0)).toBe(1);
});
test("a video hidden by the site bars or mostly offscreen is never picked", () => {
	expect(pickVideo([{ top: 500, height: 390 }], viewport, -1)).toBe(-1);
	expect(pickVideo([], viewport, -1)).toBe(-1);
	expect(visibleShare({ top: 600, height: 200 }, viewport)).toBe(0);
	expect(visibleShare({ top: 0, height: 0 }, viewport)).toBe(0);
});
test("a video taller than the screen can still play", () => {
	expect(pickVideo([{ top: -100, height: 1200 }], viewport, -1)).toBe(0);
});
test("the next video is the closest one below, whatever the order", () => {
	expect(nextVideo([1400, 100, 700, -500], 100)).toBe(2);
	expect(nextVideo([100, -500], 100)).toBe(-1);
	expect(nextVideo([], 0)).toBe(-1);
});
