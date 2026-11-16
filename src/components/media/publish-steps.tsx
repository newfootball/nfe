import type { ReactNode, RefObject } from "react";
import { mediaMessages } from "../../lib/media-messages";
import { FRAME_FRACTIONS } from "../../lib/media-thumbnails";
import type { Locale } from "../../lib/messages";
import { Chevron, fieldClass, labelClass } from "../settings";
import { useObjectUrl } from "./use-transfer";

export function FrameChoice({
	file,
	index,
	checked,
	onChange,
	locale,
}: {
	file: File;
	index: number;
	checked: boolean;
	onChange: () => void;
	locale: Locale;
}) {
	const url = useObjectUrl(file),
		t = mediaMessages[locale];
	return (
		<label
			className={`overflow-hidden relative block rounded-sm border p-0.5 transition-colors cursor-pointer focus-within:border-primary ${checked ? "border-primary" : "border-hair hover:border-foreground/40"}`}
		>
			<input
				type="radio"
				name="cover-frame"
				checked={checked}
				onChange={onChange}
				className="sr-only"
			/>
			<img
				src={url || undefined}
				alt={`${t.frame} ${(FRAME_FRACTIONS[index] ?? 0) * 100}%`}
				className="object-contain aspect-video w-full rounded-xs bg-muted"
			/>
			<span
				className={`block py-1 text-center font-label tracking-[0.12em] uppercase text-[11px] tabular-nums ${checked ? "text-foreground" : "text-muted-foreground"}`}
			>
				{(FRAME_FRACTIONS[index] ?? 0) * 100}%
				{checked ? ` · ${t.selected}` : ""}
			</span>
		</label>
	);
}
export function Step({
	index,
	title,
	disabled,
	children,
}: {
	index: string;
	title: string;
	disabled: boolean;
	children: ReactNode;
}) {
	return (
		<fieldset
			disabled={disabled}
			className="grid gap-4 min-w-0 border-b border-hair py-6 sm:grid-cols-[180px_1fr] sm:gap-8"
		>
			<legend className="sr-only">{`${index} · ${title}`}</legend>
			<p
				aria-hidden="true"
				className="flex gap-2 font-display font-medium tracking-[0.14em] uppercase text-[13px] text-muted-foreground"
			>
				<span className="text-foreground tabular-nums">{index}</span>
				{title}
			</p>
			<div className="space-y-4 min-w-0 text-[14.5px]">{children}</div>
		</fieldset>
	);
}
// Incomplete match details are dropped: the broadcast bug needs opponent and score.
export function readMatch(root: HTMLFieldSetElement | null) {
	const value = (name: string) =>
		root?.querySelector<HTMLInputElement>(`[name="${name}"]`)?.value.trim() ??
		"";
	const opponent = value("matchOpponent"),
		scoreFor = value("matchScoreFor"),
		scoreAgainst = value("matchScoreAgainst"),
		minute = value("matchMinute");
	if (!opponent || scoreFor === "" || scoreAgainst === "") return null;
	return {
		opponent,
		scoreFor: Number(scoreFor),
		scoreAgainst: Number(scoreAgainst),
		minute: minute === "" ? null : Number(minute),
	};
}
export function MatchFields({
	locale,
	fieldset,
}: {
	locale: Locale;
	fieldset: RefObject<HTMLFieldSetElement | null>;
}) {
	const t = mediaMessages[locale];
	return (
		<details className="border-t border-hair pt-4 group">
			<summary className="flex items-center gap-2 list-none cursor-pointer [&::-webkit-details-marker]:hidden">
				<span className="font-label font-medium tracking-[0.16em] uppercase text-[11.5px]">
					{t.match}
				</span>
				<span className="text-[13px] text-muted-foreground">{t.optional}</span>
				<span className="ml-auto transition-transform group-open:rotate-90">
					<Chevron />
				</span>
			</summary>
			<fieldset ref={fieldset} className="grid grid-cols-4 gap-3 mt-4">
				<label className="block col-span-4 space-y-2">
					<span className={labelClass}>{t.opponent}</span>
					<input
						className={`${fieldClass} h-11`}
						name="matchOpponent"
						maxLength={64}
					/>
				</label>
				<label className="block space-y-2">
					<span className={labelClass}>{t.scoreFor}</span>
					<input
						className={`${fieldClass} h-11 tabular-nums`}
						name="matchScoreFor"
						type="number"
						min={0}
						max={99}
						inputMode="numeric"
					/>
				</label>
				<label className="block space-y-2">
					<span className={labelClass}>{t.scoreAgainst}</span>
					<input
						className={`${fieldClass} h-11 tabular-nums`}
						name="matchScoreAgainst"
						type="number"
						min={0}
						max={99}
						inputMode="numeric"
					/>
				</label>
				<label className="block col-span-2 space-y-2">
					<span className={labelClass}>{t.minute}</span>
					<input
						className={`${fieldClass} h-11 tabular-nums`}
						name="matchMinute"
						type="number"
						min={0}
						max={130}
						inputMode="numeric"
					/>
				</label>
			</fieldset>
		</details>
	);
}
