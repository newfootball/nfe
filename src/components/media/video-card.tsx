import { mediaError, mediaMessages } from "../../lib/media-messages";
import type { TransferSnapshot } from "../../lib/media-upload";
import { type Locale, messages } from "../../lib/messages";
import { Button } from "../ui/button";

const active = ["hashing", "uploading", "validating"];

// One card per selected video: preview, remove, and a single upload status on its edge.
export function VideoCard({
	src,
	snapshot,
	locale,
	onPause,
	onResume,
	onRemove,
}: {
	src: string;
	snapshot: TransferSnapshot;
	locale: Locale;
	onPause: () => void;
	onResume: () => void;
	onRemove: () => void;
}) {
	const t = mediaMessages[locale],
		phase = snapshot.phase,
		ready = phase === "ready";
	return (
		<div className="overflow-hidden rounded-md border border-hair bg-muted">
			<div className="relative">
				{src && (
					<video
						controls
						playsInline
						preload="metadata"
						src={src}
						className="block h-auto max-h-[70vh] w-full bg-black object-contain"
						aria-label={t.video}
					>
						<track kind="captions" />
					</video>
				)}
				<button
					type="button"
					aria-label={t.remove}
					onClick={onRemove}
					className="grid absolute top-2 right-2 size-11 place-items-center rounded-full bg-background/80 text-foreground backdrop-blur-sm transition-colors hover:bg-background focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
				>
					<svg
						aria-hidden="true"
						width="18"
						height="18"
						viewBox="0 0 24 24"
						fill="none"
						stroke="currentColor"
						strokeWidth="2"
						strokeLinecap="round"
					>
						<path d="M6 6l12 12M18 6L6 18" />
					</svg>
				</button>
			</div>
			<progress
				className="block h-[3px] w-full appearance-none bg-hair accent-primary [&::-moz-progress-bar]:bg-primary [&::-webkit-progress-bar]:bg-hair [&::-webkit-progress-value]:bg-primary"
				value={phase === "hashing" ? undefined : snapshot.progress}
				max={100}
				aria-label={t.phases[phase]}
			/>
			<div className="flex items-center gap-3 min-h-12 px-3 py-1.5">
				<p
					role="status"
					aria-live="polite"
					className={`flex items-center gap-1.5 font-label font-medium tracking-[0.12em] uppercase text-[12px] tabular-nums ${ready ? "text-emerald-500" : phase === "error" ? "text-red-500" : "text-muted-foreground"}`}
				>
					{ready && (
						<svg
							aria-hidden="true"
							width="14"
							height="14"
							viewBox="0 0 24 24"
							fill="none"
							stroke="currentColor"
							strokeWidth="2.5"
							strokeLinecap="round"
							strokeLinejoin="round"
						>
							<path d="M5 12.5l4.5 4.5L19 7.5" />
						</svg>
					)}
					{t.phases[phase]}
					{phase === "uploading" ? ` · ${snapshot.progress}%` : ""}
				</p>
				<div className="flex gap-1 ml-auto">
					{active.includes(phase) && (
						<Button type="button" variant="ghost" size="sm" onClick={onPause}>
							{t.pause}
						</Button>
					)}
					{["idle", "paused", "error"].includes(phase) && (
						<Button
							type="button"
							variant="outline"
							size="sm"
							onClick={onResume}
						>
							{phase === "idle"
								? t.upload
								: phase === "paused"
									? t.resume
									: messages[locale].retry}
						</Button>
					)}
				</div>
			</div>
			{phase === "error" && (
				<p role="alert" className="px-3 pb-3 text-[13px] text-red-500">
					{mediaError(locale, snapshot.error ?? "unavailable")}
				</p>
			)}
		</div>
	);
}
