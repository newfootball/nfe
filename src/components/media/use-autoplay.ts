import { type RefObject, useEffect, useRef } from "react";

let active: HTMLVideoElement | null = null;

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
	idle: boolean,
	start: () => void,
	key: string,
) {
	const state = useRef({ idle, start }),
		offscreen = useRef(false);
	state.current = { idle, start };
	// biome-ignore lint/correctness/useExhaustiveDependencies: re-armed for each post on the same element.
	useEffect(() => {
		const element = video.current;
		if (!element) return;
		element.muted = true;
		offscreen.current = false;
		const played = () => {
			if (offscreen.current) return element.pause();
			if (active && active !== element && !active.paused) active.pause();
			active = element;
		};
		element.addEventListener("play", played);
		const reduced = window.matchMedia?.(
			"(prefers-reduced-motion: reduce)",
		).matches;
		if (reduced || typeof IntersectionObserver === "undefined")
			return () => element.removeEventListener("play", played);
		let visible = false,
			resume = false;
		const play = () => {
			if (!visible || document.hidden) return;
			if (state.current.idle) state.current.start();
			else if (element.paused) playMuted(element);
		};
		const observer = new IntersectionObserver(
			([entry]) => {
				if (!entry) return;
				if (entry.intersectionRatio >= 0.6) {
					visible = true;
					offscreen.current = false;
					play();
				} else if (entry.intersectionRatio < 0.25) {
					visible = false;
					offscreen.current = true;
					element.pause();
				}
			},
			{ threshold: [0, 0.25, 0.6] },
		);
		observer.observe(element);
		const visibility = () => {
			if (document.hidden) {
				resume = !element.paused;
				element.pause();
			} else if (resume) play();
		};
		document.addEventListener("visibilitychange", visibility);
		return () => {
			observer.disconnect();
			document.removeEventListener("visibilitychange", visibility);
			element.removeEventListener("play", played);
			if (active === element) active = null;
		};
	}, [key]);
	return offscreen;
}
