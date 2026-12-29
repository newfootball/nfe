import {
	type RefObject,
	useCallback,
	useEffect,
	useReducer,
	useState,
} from "react";
import { posterPath } from "../../lib/media-contract";

// Remembered across navigations so a revisited feed restores its height on the
// first render. Filled by effects only: empty on the server and at hydration.
const ratios = new Map<string, number>();
const margin = "1500px 0px";

// Posters load shortly before their player is reached: the ratio settles
// offscreen, so nothing visible shifts.
export function usePoster(
	video: RefObject<HTMLVideoElement | null>,
	postId: string,
	eager: boolean,
) {
	const [nearId, setNearId] = useState<string | null>(null);
	const [, render] = useReducer((count: number) => count + 1, 0);
	const near = eager || nearId === postId;
	const learnRatio = useCallback(
		(ratio: number) => {
			ratios.set(postId, ratio);
			render();
		},
		[postId],
	);
	useEffect(() => {
		if (near) return;
		const element = video.current;
		if (!element || typeof IntersectionObserver === "undefined") {
			setNearId(postId);
			return;
		}
		const observer = new IntersectionObserver(
			(entries) => {
				if (entries.some((entry) => entry.isIntersecting)) setNearId(postId);
			},
			{ rootMargin: margin },
		);
		observer.observe(element);
		return () => observer.disconnect();
	}, [near, postId, video]);
	useEffect(() => {
		if (!near || ratios.has(postId)) return;
		const poster = new Image();
		poster.onload = () => {
			if (poster.naturalWidth && poster.naturalHeight && !ratios.has(postId))
				learnRatio(poster.naturalWidth / poster.naturalHeight);
		};
		poster.src = posterPath(postId);
		return () => {
			poster.onload = null;
		};
	}, [near, postId, learnRatio]);
	return {
		near,
		ratio: ratios.get(postId) ?? null,
		learnRatio,
	};
}
