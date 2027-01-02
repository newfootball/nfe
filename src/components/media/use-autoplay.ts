import { type RefObject, useEffect, useRef } from "react";
import { nextVideo, pickVideo, visibleShare } from "./autoplay-pick";

type Player = {
	element: HTMLVideoElement;
	start: () => void;
	// Loads without playing, so the video starts at once when reached.
	prepare: () => void;
	// Paused by the reader: stays paused until scrolled away.
	held: boolean;
	offscreen: { current: boolean };
	// Lost its turn: a load finishing late must not start it.
	yielded: { current: boolean };
};

const players = new Set<Player>();
let current: Player | null = null;
let frame = 0;

function inFullscreen() {
	if (document.fullscreenElement) return true;
	const element = current?.element as
		| (HTMLVideoElement & { webkitDisplayingFullscreen?: boolean })
		| undefined;
	return element?.webkitDisplayingFullscreen === true;
}
function take(player: Player | null) {
	const previous = current;
	current = player;
	if (player) player.yielded.current = false;
	if (!previous || previous === player) return;
	previous.yielded.current = true;
	previous.element.pause();
}
function elect() {
	frame = 0;
	if (document.hidden || inFullscreen()) return;
	const list = [...players];
	const boxes = list.map(({ element }) => element.getBoundingClientRect());
	for (const [index, player] of list.entries()) {
		const box = boxes[index];
		player.offscreen.current =
			!box || visibleShare(box, window.innerHeight) < 0.25;
		if (player.offscreen.current) player.held = false;
	}
	const best =
		list[
			pickVideo(boxes, window.innerHeight, current ? list.indexOf(current) : -1)
		];
	if (best && best !== current) {
		take(best);
		if (!best.held) best.start();
	} else if (!best && current?.offscreen.current) take(null);
}
// Waits for the current video to be comfortably buffered: loading the next one
// must never slow it down.
function prepareNext() {
	const playing = current?.element;
	if (!playing || playing.paused || playing.readyState < 4 || savesData())
		return;
	const list = [...players];
	const tops = list.map(({ element }) => element.getBoundingClientRect().top);
	list[nextVideo(tops, playing.getBoundingClientRect().top)]?.prepare();
}
function savesData() {
	const { connection } = navigator as Navigator & {
		connection?: { saveData?: boolean; effectiveType?: string };
	};
	return (
		connection?.saveData === true ||
		connection?.effectiveType?.endsWith("2g") === true
	);
}
function schedule() {
	frame ||= requestAnimationFrame(elect);
}
function visibility() {
	if (document.hidden) current?.element.pause();
	else {
		if (current && !current.held) current.start();
		schedule();
	}
}
function register(player: Player) {
	if (players.size === 0) {
		window.addEventListener("scroll", schedule, { passive: true });
		window.addEventListener("resize", schedule);
		document.addEventListener("fullscreenchange", schedule);
		document.addEventListener("visibilitychange", visibility);
	}
	players.add(player);
	// Also catches layout shifts that move a video without any scroll.
	const observer = new IntersectionObserver(schedule, {
		threshold: [0, 0.25, 0.6, 1],
	});
	observer.observe(player.element);
	return () => {
		observer.disconnect();
		players.delete(player);
		if (players.size > 0) return schedule();
		cancelAnimationFrame(frame);
		frame = 0;
		window.removeEventListener("scroll", schedule);
		window.removeEventListener("resize", schedule);
		document.removeEventListener("fullscreenchange", schedule);
		document.removeEventListener("visibilitychange", visibility);
	};
}
function playMuted(element: HTMLVideoElement) {
	void element.play().catch((error: unknown) => {
		if (!(error instanceof DOMException && error.name === "NotAllowedError"))
			return;
		element.muted = true;
		void element.play().catch(() => {});
	});
}

export function useAutoplay(
	video: RefObject<HTMLVideoElement | null>,
	unloaded: boolean,
	start: () => void,
	prepare: () => void,
	key: string,
) {
	const state = useRef({ unloaded, start, prepare }),
		offscreen = useRef(false),
		yielded = useRef(false),
		claim = useRef(() => {});
	state.current = { unloaded, start, prepare };
	// biome-ignore lint/correctness/useExhaustiveDependencies: re-armed for each post on the same element.
	useEffect(() => {
		const element = video.current;
		if (!element) return;
		element.muted = true;
		offscreen.current = false;
		yielded.current = false;
		const player: Player = {
			element,
			held: false,
			offscreen,
			yielded,
			start: () => {
				if (state.current.unloaded) state.current.start();
				else if (element.paused) playMuted(element);
			},
			prepare: () => {
				if (state.current.unloaded) state.current.prepare();
			},
		};
		claim.current = () => {
			player.held = false;
			take(player);
		};
		const played = () => {
			if (offscreen.current && !inFullscreen()) return element.pause();
			claim.current();
		};
		const paused = () => {
			if (current === player && element.paused && !document.hidden)
				player.held = true;
		};
		element.addEventListener("play", played);
		element.addEventListener("pause", paused);
		element.addEventListener("playing", prepareNext);
		element.addEventListener("canplaythrough", prepareNext);
		const reduced = window.matchMedia?.(
			"(prefers-reduced-motion: reduce)",
		).matches;
		const unregister =
			reduced || typeof IntersectionObserver === "undefined"
				? undefined
				: register(player);
		return () => {
			unregister?.();
			element.removeEventListener("play", played);
			element.removeEventListener("pause", paused);
			element.removeEventListener("playing", prepareNext);
			element.removeEventListener("canplaythrough", prepareNext);
			claim.current = () => {};
			if (current === player) current = null;
		};
	}, [key]);
	return { offscreen, yielded, claim };
}
