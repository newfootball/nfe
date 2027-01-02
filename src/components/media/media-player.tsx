import {
	type MouseEvent,
	type ReactNode,
	useEffect,
	useRef,
	useState,
} from "react";
import { readPostMedia } from "../../lib/media";
import { posterPath } from "../../lib/media-contract";
import { mediaMessages } from "../../lib/media-messages";
import { unwrapMedia } from "../../lib/media-upload";
import { type Locale, messages } from "../../lib/messages";
import { Button } from "../ui/button";
import { useAutoplay } from "./use-autoplay";
import { useFirstFrame } from "./use-first-frame";
import { usePoster } from "./use-poster";

const doubleTap = 300;

class ExpiredMediaCapability extends Error {}

function frame(ratio: number | null, bleed: boolean, stream: boolean) {
	if (stream && ratio !== null && ratio < 1)
		return {
			style: { aspectRatio: ratio },
			className: "object-contain block w-full bg-black sm:h-[70svh] sm:w-auto",
		};
	if (stream)
		return {
			className:
				"object-contain block aspect-square max-h-[70svh] w-full bg-black",
		};
	if (ratio === null || ratio >= 1)
		return {
			className: bleed
				? "object-cover block aspect-video w-full pitch"
				: "aspect-video w-full rounded-lg bg-muted",
		};
	return {
		style: { aspectRatio: ratio, height: "min(75vh, 640px)" },
		className: bleed
			? "object-cover mx-auto block w-auto max-w-full pitch"
			: "mx-auto block w-auto max-w-full rounded-lg bg-muted",
	};
}
// iPhone Safari only opens videos full screen through its own method.
function enterFullscreen(
	element: HTMLVideoElement & { webkitEnterFullscreen?: () => void },
) {
	if (element.requestFullscreen) {
		void element.requestFullscreen().catch(() => {});
		return;
	}
	try {
		element.webkitEnterFullscreen?.();
	} catch {}
}
export function MediaPlayer({
	postId,
	locale,
	title,
	bleed = false,
	stream = false,
	eager = false,
	onPlaying,
	children,
}: {
	postId: string;
	locale: Locale;
	title: string;
	// Edge-to-edge broadcast frame with an overlaid play control.
	bleed?: boolean;
	// Home feed: portrait videos fill the width, others sit in a square frame.
	// One tap pauses, two open full screen.
	stream?: boolean;
	// Requests the poster with the document instead of when scrolled near.
	eager?: boolean;
	// Fired once per mount, after two seconds of actual playback.
	onPlaying?: () => void;
	children?: ReactNode;
}) {
	const t = mediaMessages[locale],
		video = useRef<HTMLVideoElement>(null),
		played = useRef(onPlaying);
	played.current = onPlaying;
	// biome-ignore lint/correctness/useExhaustiveDependencies: re-armed for each post on the same element.
	useEffect(() => {
		const element = video.current;
		if (!element) return;
		let watched = 0,
			last = -1,
			done = false;
		const progress = () => {
			const now = element.currentTime;
			if (last >= 0 && now > last && now - last < 1) watched += now - last;
			last = now;
			if (done || watched < 2) return;
			done = true;
			played.current?.();
		};
		const reset = () => {
			last = -1;
		};
		element.addEventListener("timeupdate", progress);
		element.addEventListener("seeking", reset);
		element.addEventListener("pause", reset);
		return () => {
			element.removeEventListener("timeupdate", progress);
			element.removeEventListener("seeking", reset);
			element.removeEventListener("pause", reset);
		};
	}, [postId]);
	const [status, setStatus] = useState<"idle" | "loading" | "ready" | "error">(
		"idle",
	);
	const { near, ratio, learnRatio } = usePoster(video, postId, eager);
	const renew = useRef<((play?: boolean, ahead?: boolean) => void) | null>(
		null,
	);
	const { offscreen, yielded, claim } = useAutoplay(
		video,
		status === "idle" || status === "loading",
		() => renew.current?.(true),
		() => renew.current?.(false, true),
		postId,
	);
	useEffect(() => {
		let alive = true,
			pending = false,
			switching = false,
			expiredRetries = 0,
			expiresAt = 0,
			renewalMargin = 20_000;
		let timer: ReturnType<typeof setTimeout> | undefined;
		const element = video.current;
		const checkpoint = { position: 0, playing: false };
		const waits = new Set<() => void>();
		setStatus("idle");
		function waitFor(name: string, action: () => void) {
			return new Promise<void>((resolve, reject) => {
				if (!element) {
					reject(new Error("Unavailable"));
					return;
				}
				const cleanup = () => {
					clearTimeout(timeout);
					clearTimeout(expiry);
					element.removeEventListener(name, ready);
					element.removeEventListener("error", failed);
					waits.delete(cancel);
				};
				const ready = () => {
					cleanup();
					resolve();
				};
				const failed = () => {
					cleanup();
					reject(new Error("Unavailable"));
				};
				const cancel = () => {
					cleanup();
					reject(new DOMException("Aborted", "AbortError"));
				};
				const timeout = setTimeout(failed, 20_000);
				// Native browsers can silently retry an expired Range URL without
				// emitting a media error. Do not leave renewal blocked on seeked.
				const expiry =
					name === "seeked"
						? setTimeout(
								() => {
									cleanup();
									reject(new ExpiredMediaCapability());
								},
								Math.max(0, expiresAt - Date.now()),
							)
						: undefined;
				waits.add(cancel);
				element.addEventListener(name, ready, { once: true });
				element.addEventListener("error", failed, { once: true });
				try {
					action();
				} catch {
					failed();
				}
			});
		}
		function record() {
			if (!element || switching || !element.readyState) return;
			checkpoint.position = element.currentTime;
			checkpoint.playing = !element.paused && !element.ended;
		}
		async function load(play = false, retryExpired = false, ahead = false) {
			if (!element || !alive) return;
			if (pending) {
				checkpoint.playing ||= play;
				return;
			}
			if (!retryExpired) expiredRetries = 0;
			let retry = false;
			pending = true;
			clearTimeout(timer);
			if (!retryExpired) record();
			checkpoint.playing ||= play;
			setStatus("loading");
			try {
				const capability = unwrapMedia(
					await readPostMedia({ data: { postId, kind: "video" } }),
				);
				if (!alive) return;
				// Playback may have advanced or been paused during the authorized read.
				const requestedPlay = checkpoint.playing;
				if (!retryExpired) record();
				checkpoint.playing ||= play || requestedPlay;
				expiresAt = capability.expiresAt;
				renewalMargin = Math.min(
					20_000,
					Math.max(500, (expiresAt - Date.now()) / 4),
				);
				switching = true;
				await waitFor("loadedmetadata", () => {
					element.src = capability.url;
					element.load();
				});
				if (!alive) return;
				const position = Math.min(
					checkpoint.position,
					Number.isFinite(element.duration)
						? element.duration
						: checkpoint.position,
				);
				if (position > 0)
					await waitFor("seeked", () => {
						element.currentTime = position;
					});
				if (checkpoint.playing && !yielded.current)
					await element.play().catch(() => {
						checkpoint.playing = false;
					});
				if (!alive) return;
				switching = false;
				expiredRetries = 0;
				record();
				setStatus("ready");
				// A new source must finish metadata/seek restoration before another renewal.
				timer = setTimeout(
					() => {
						if (!(element.paused && offscreen.current)) void load();
					},
					Math.max(500, expiresAt - Date.now() - renewalMargin),
				);
			} catch (error) {
				if (
					alive &&
					error instanceof ExpiredMediaCapability &&
					expiredRetries < 2
				) {
					expiredRetries++;
					retry = true;
				} else if (alive)
					// Nobody asked for a video loaded ahead: it loads again when reached.
					setStatus(ahead && !checkpoint.playing ? "idle" : "error");
			} finally {
				pending = false;
				switching = false;
				if (retry && alive) void load(false, true, ahead);
			}
		}
		const failed = () => {
			if (alive && !pending) {
				clearTimeout(timer);
				setStatus(element?.paused && offscreen.current ? "idle" : "error");
			}
		};
		const ensureFresh = () => {
			record();
			if (!switching && expiresAt && expiresAt - Date.now() < renewalMargin)
				void load();
		};
		window.addEventListener("focus", ensureFresh);
		element?.addEventListener("seeking", ensureFresh);
		element?.addEventListener("play", ensureFresh);
		element?.addEventListener("pause", record);
		element?.addEventListener("timeupdate", record);
		element?.addEventListener("error", failed);
		renew.current = (play, ahead) => {
			void load(play, false, ahead);
		};
		return () => {
			alive = false;
			clearTimeout(timer);
			renew.current = null;
			for (const cancel of waits) cancel();
			window.removeEventListener("focus", ensureFresh);
			if (element) {
				element.removeEventListener("seeking", ensureFresh);
				element.removeEventListener("play", ensureFresh);
				element.removeEventListener("pause", record);
				element.removeEventListener("timeupdate", record);
				element.removeEventListener("error", failed);
				element.pause();
				element.removeAttribute("src");
				element.load();
			}
		};
	}, [postId, offscreen, yielded]);
	const [playing, setPlaying] = useState(false),
		[muted, setMuted] = useState(true),
		[progress, setProgress] = useState(0);
	// biome-ignore lint/correctness/useExhaustiveDependencies: re-armed for each post on the same element.
	useEffect(() => {
		const element = video.current;
		if (!element) return;
		const sync = () => {
			setPlaying(!element.paused && !element.ended);
			setMuted(element.muted);
			setProgress(
				element.duration > 0 ? element.currentTime / element.duration : 0,
			);
		};
		const events = ["play", "pause", "ended", "volumechange", "timeupdate"];
		for (const name of events) element.addEventListener(name, sync);
		sync();
		return () => {
			for (const name of events) element.removeEventListener(name, sync);
		};
	}, [postId]);
	const painted = useFirstFrame(video, postId);
	const [fullscreen, setFullscreen] = useState(false),
		mutedInline = useRef(true);
	useEffect(() => {
		const element = video.current;
		if (!element || !stream) return;
		let open = false;
		const left = () => {
			element.muted = mutedInline.current;
		};
		const changed = () => {
			const now = document.fullscreenElement === element;
			if (open && !now) left();
			open = now;
			setFullscreen(now);
		};
		document.addEventListener("fullscreenchange", changed);
		element.addEventListener("webkitendfullscreen", left);
		return () => {
			document.removeEventListener("fullscreenchange", changed);
			element.removeEventListener("webkitendfullscreen", left);
		};
	}, [stream]);
	const playWithSound = () => {
		if (video.current) video.current.muted = false;
		claim.current();
		renew.current?.(true);
	};
	const toggle = () => {
		const element = video.current;
		if (!element) return;
		if (element.paused) void element.play().catch(() => {});
		else element.pause();
	};
	const toggleSound = () => {
		if (video.current) video.current.muted = !video.current.muted;
	};
	const openFullscreen = () => {
		const element = video.current;
		if (!element) return;
		claim.current();
		mutedInline.current = element.muted;
		element.muted = false;
		if (status !== "ready") renew.current?.(true);
		else if (element.paused) void element.play().catch(() => {});
		enterFullscreen(element);
	};
	const lastTap = useRef(Number.NEGATIVE_INFINITY);
	// Safari on iPhone does not reliably send dblclick.
	const tap = (event: MouseEvent) => {
		const second =
			event.detail > 0 && event.timeStamp - lastTap.current < doubleTap;
		lastTap.current =
			second || event.detail === 0 ? Number.NEGATIVE_INFINITY : event.timeStamp;
		if (second) openFullscreen();
		else toggle();
	};
	const portrait = stream && ratio !== null && ratio < 1;
	const controlled = bleed && status !== "idle";
	return (
		<figure className={bleed ? "flex flex-col" : "flex flex-col gap-3"}>
			<div className={portrait ? "relative sm:w-fit sm:mx-auto" : "relative"}>
				<video
					ref={video}
					controls={!bleed || fullscreen}
					loop
					playsInline
					preload={status === "idle" ? "none" : "auto"}
					poster={near ? posterPath(postId) : undefined}
					aria-label={title}
					onLoadedMetadata={(event) => {
						const { videoWidth, videoHeight } = event.currentTarget;
						if (videoWidth && videoHeight) learnRatio(videoWidth / videoHeight);
					}}
					{...frame(ratio, bleed, stream)}
				>
					<track kind="captions" />
				</video>
				{bleed && near && !painted && (
					<img
						src={posterPath(postId)}
						alt=""
						onError={(event) => {
							event.currentTarget.hidden = true;
						}}
						className={`absolute inset-0 size-full pointer-events-none ${stream || (ratio !== null && ratio < 1) ? "object-contain" : "object-cover"}`}
					/>
				)}
				{controlled && (
					<>
						<button
							type="button"
							aria-label={playing ? t.pause : t.play}
							onClick={stream ? tap : toggle}
							className="absolute inset-0 grid place-items-center touch-manipulation focus-visible:outline-2 focus-visible:outline-primary focus-visible:-outline-offset-2"
						>
							{!playing && status === "ready" && (
								<span className="grid place-items-center size-13 rounded-full bg-black/45">
									<span className="border-y-8 border-l-[13px] border-y-transparent border-l-white ml-1" />
								</span>
							)}
						</button>
						<div className="absolute inset-0 flex items-end justify-end px-2.5 py-3 pointer-events-none">
							<div className="sticky bottom-[calc(80px+env(safe-area-inset-bottom))] flex gap-2 sm:bottom-3">
								{stream && (
									<button
										type="button"
										aria-label={t.fullscreen}
										onClick={openFullscreen}
										className="grid place-items-center size-8 rounded-full bg-black/60 text-white pointer-events-auto focus-visible:outline-2 focus-visible:outline-primary"
									>
										<svg
											aria-hidden="true"
											width="16"
											height="16"
											viewBox="0 0 24 24"
											fill="none"
											stroke="currentColor"
											strokeWidth="2"
											strokeLinecap="round"
											strokeLinejoin="round"
										>
											<path d="M8 3H3v5M16 3h5v5M8 21H3v-5M16 21h5v-5" />
										</svg>
									</button>
								)}
								<button
									type="button"
									aria-label={muted ? t.unmute : t.mute}
									aria-pressed={!muted}
									onClick={toggleSound}
									className="grid place-items-center size-8 rounded-full bg-black/60 text-white pointer-events-auto focus-visible:outline-2 focus-visible:outline-primary"
								>
									<svg
										aria-hidden="true"
										width="16"
										height="16"
										viewBox="0 0 24 24"
										fill="none"
										stroke="currentColor"
										strokeWidth="2"
										strokeLinecap="round"
										strokeLinejoin="round"
									>
										<path d="M11 5 6 9H2v6h4l5 4V5z" fill="currentColor" />
										{muted ? (
											<path d="m22 9-6 6M16 9l6 6" />
										) : (
											<path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14" />
										)}
									</svg>
								</button>
							</div>
						</div>
						<span
							aria-hidden="true"
							className="absolute inset-x-0 bottom-0 h-0.5 bg-white/25 pointer-events-none"
						>
							<span
								className="block h-full bg-primary transition-transform duration-300 ease-linear origin-left"
								style={{ transform: `scaleX(${progress})` }}
							/>
						</span>
					</>
				)}
				{children}
				{bleed && status === "idle" && (
					<button
						type="button"
						aria-label={t.play}
						onClick={playWithSound}
						className="absolute top-1/2 left-1/2 grid place-items-center size-13 rounded-full border border-white/85 transition duration-300 group -translate-x-1/2 -translate-y-1/2 hover:border-primary focus-visible:outline-2 focus-visible:outline-primary hover:bg-primary/90 hover:scale-105"
					>
						<span className="border-y-8 border-l-[13px] border-y-transparent border-l-white ml-1 transition-colors group-hover:border-l-primary-foreground" />
					</button>
				)}
			</div>
			{!bleed && status === "idle" && (
				<Button type="button" variant="secondary" onClick={playWithSound}>
					{t.play}
				</Button>
			)}
			{status === "loading" && (
				<p
					role="status"
					className={bleed ? "sr-only" : "text-sm text-muted-foreground"}
				>
					{t.loading}
				</p>
			)}
			{status === "error" && (
				<figcaption
					role="alert"
					className={`flex flex-wrap items-center gap-3 text-sm${bleed ? " px-4 pt-2 sm:px-0" : ""}`}
				>
					<span>{t.playbackError}</span>
					<Button
						type="button"
						variant="outline"
						onClick={() => renew.current?.()}
					>
						{messages[locale].retry}
					</Button>
				</figcaption>
			)}
		</figure>
	);
}
