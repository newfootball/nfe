import { mediaError, mediaMessages } from "../../lib/media-messages";
import type { TransferSnapshot } from "../../lib/media-upload";
import { type Locale, messages } from "../../lib/messages";
import { Button } from "../ui/button";
export function TransferStatus({
	snapshot,
	locale,
	onPause,
	onResume,
	onCancel,
	disabled = false,
}: {
	snapshot: TransferSnapshot;
	locale: Locale;
	onPause: () => void;
	onResume: () => void;
	onCancel: () => void;
	disabled?: boolean;
}) {
	const t = mediaMessages[locale],
		phase = snapshot.phase;
	return (
		<div className="space-y-3 border-l-2 border-hair pl-4">
			<p
				role="status"
				aria-live="polite"
				className="font-label font-medium tracking-[0.12em] uppercase text-[12px] tabular-nums"
			>
				{t.phases[phase]}
				{phase === "uploading" ? ` · ${snapshot.progress}%` : ""}
			</p>
			<progress
				className="block h-1 w-full accent-primary"
				value={phase === "hashing" ? undefined : snapshot.progress}
				max={100}
				aria-label={t.phases[phase]}
			/>
			{phase === "error" && (
				<p role="alert" className="text-[13px] text-red-500">
					{mediaError(locale, snapshot.error ?? "unavailable")}
				</p>
			)}
			<div className="flex flex-wrap gap-2">
				{["hashing", "uploading", "validating"].includes(phase) && (
					<Button
						disabled={disabled}
						type="button"
						variant="outline"
						onClick={onPause}
					>
						{t.pause}
					</Button>
				)}
				{["idle", "paused", "error"].includes(phase) && (
					<Button
						disabled={disabled}
						type="button"
						variant="outline"
						onClick={onResume}
					>
						{phase === "idle"
							? t.upload
							: phase === "paused"
								? t.resume
								: messages[locale].retry}
					</Button>
				)}
				{phase !== "cancelled" && (
					<Button
						disabled={disabled}
						type="button"
						variant="ghost"
						onClick={onCancel}
					>
						{t.cancel}
					</Button>
				)}
			</div>
		</div>
	);
}
