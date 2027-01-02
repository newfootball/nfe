import { type RefObject, useEffect, useState } from "react";

// Safari drops the poster as soon as play() is called and shows black until the
// first frame is decoded. True once a frame of the current source is on screen.
export function useFirstFrame(
	video: RefObject<HTMLVideoElement | null>,
	key: string,
) {
	const [painted, setPainted] = useState(false);
	// biome-ignore lint/correctness/useExhaustiveDependencies: re-armed for each post on the same element.
	useEffect(() => {
		const element = video.current;
		if (!element) return;
		const frames = typeof element.requestVideoFrameCallback === "function";
		let request = 0;
		const shown = () => setPainted(true);
		const arm = () => {
			setPainted(false);
			if (!frames) return;
			element.cancelVideoFrameCallback(request);
			request = element.requestVideoFrameCallback(shown);
		};
		const advanced = () => {
			if (element.currentTime > 0 && element.readyState >= 2) shown();
		};
		arm();
		element.addEventListener("emptied", arm);
		element.addEventListener("timeupdate", advanced);
		return () => {
			if (frames) element.cancelVideoFrameCallback(request);
			element.removeEventListener("emptied", arm);
			element.removeEventListener("timeupdate", advanced);
		};
	}, [key]);
	return painted;
}
