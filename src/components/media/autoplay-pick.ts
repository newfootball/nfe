export type Box = { top: number; height: number };

// Heights of the sticky site header and the fixed bottom bar.
const header = 52;
const bottomBar = 68;
// A rival must be clearly closer, so a small scroll never flips two videos.
const lead = 40;

export function visibleShare({ top, height }: Box, viewport: number) {
	const room = viewport - bottomBar - header;
	if (height <= 0 || room <= 0) return 0;
	const shown =
		Math.min(top + height, viewport - bottomBar) - Math.max(top, header);
	return Math.max(0, shown) / Math.min(height, room);
}

// Index of the video nearest the middle of the area left free by the site bars.
export function pickVideo(boxes: Box[], viewport: number, current: number) {
	const middle = (header + viewport - bottomBar) / 2;
	let best = -1,
		distance = Number.POSITIVE_INFINITY;
	for (const [index, box] of boxes.entries()) {
		if (visibleShare(box, viewport) < 0.6) continue;
		const gap =
			Math.abs(box.top + box.height / 2 - middle) -
			(index === current ? lead : 0);
		if (gap < distance) {
			best = index;
			distance = gap;
		}
	}
	return best;
}

// Index of the closest video below the one being watched.
export function nextVideo(tops: number[], from: number) {
	let next = -1,
		closest = Number.POSITIVE_INFINITY;
	for (const [index, top] of tops.entries()) {
		if (top <= from || top >= closest) continue;
		next = index;
		closest = top;
	}
	return next;
}
