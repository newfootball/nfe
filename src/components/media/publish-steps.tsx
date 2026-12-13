import { type ChangeEvent, type ReactNode, type RefObject, useId } from "react";
import { mediaMessages } from "../../lib/media-messages";
import { FRAME_FRACTIONS } from "../../lib/media-thumbnails";
import type { Locale } from "../../lib/messages";
import { Icon } from "../home/icon";
import { Chevron, fieldClass, labelClass } from "../settings";
import { useObjectUrl } from "./use-transfer";

const tile =
	"block overflow-hidden relative rounded-sm border-2 p-0.5 transition-colors";
function FrameChoice({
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
		t = mediaMessages[locale],
		percent = (FRAME_FRACTIONS[index] ?? 0) * 100;
	return (
		<label
			className={`${tile} cursor-pointer focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ring ${checked ? "border-primary" : "border-transparent hover:border-foreground/40"}`}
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
				alt={`${t.frame} ${percent}%`}
				className="object-cover block aspect-3/4 w-full rounded-xs bg-muted"
			/>
			<span
				className={`block pt-1 text-center text-[11px] tabular-nums ${checked ? "text-foreground" : "text-muted-foreground"}`}
			>
				{percent}%
			</span>
		</label>
	);
}
export type CoverSource = "frame" | "custom" | "default";
// The cover upload stays silent; `status` only surfaces when it needs the user.
export function CoverField({
	locale,
	frames,
	coverUrl,
	preparing,
	source,
	stalled,
	status,
	onFrame,
	onImport,
	selected,
	phase,
}: {
	locale: Locale;
	frames: File[];
	coverUrl: string;
	preparing: boolean;
	source: CoverSource;
	stalled: boolean;
	status: ReactNode;
	onFrame: (file: File) => void;
	onImport: (file: File) => void;
	selected: File | null;
	phase: string;
}) {
	const t = mediaMessages[locale];
	return (
		<fieldset
			disabled={preparing}
			data-phase={phase}
			className="space-y-3 min-w-0 border-t border-hair pt-4"
		>
			<legend className="sr-only">{t.thumbnail}</legend>
			<details className="group">
				<summary className="flex items-center gap-3 list-none cursor-pointer [&::-webkit-details-marker]:hidden">
					{coverUrl ? (
						<img
							src={coverUrl}
							alt=""
							className="object-cover block shrink-0 aspect-3/4 w-10 rounded-xs bg-muted"
						/>
					) : (
						<span
							aria-hidden="true"
							className="block shrink-0 aspect-3/4 w-10 rounded-xs bg-muted animate-pulse"
						/>
					)}
					<span className="min-w-0">
						<span className={`${labelClass} block`}>{t.thumbnail}</span>
						<span
							aria-live="polite"
							className="block text-[13px] text-muted-foreground"
						>
							{preparing ? t.preparing : t.coverHint}
						</span>
					</span>
					<span className="ml-auto transition-transform group-open:rotate-90">
						<Chevron />
					</span>
				</summary>
				<div
					role="radiogroup"
					aria-label={t.frames}
					className="grid grid-cols-3 gap-2 mt-4 sm:grid-cols-6"
				>
					{preparing &&
						FRAME_FRACTIONS.map((fraction) => (
							<span
								key={fraction}
								aria-hidden="true"
								className="block aspect-3/4 rounded-sm bg-muted animate-pulse"
							/>
						))}
					{frames.map((file, index) => (
						<FrameChoice
							key={file.name}
							file={file}
							index={index}
							checked={selected === file}
							locale={locale}
							onChange={() => onFrame(file)}
						/>
					))}
					{source !== "frame" && coverUrl && (
						<figure className={`${tile} border-primary m-0`}>
							<img
								src={coverUrl}
								alt={t.thumbnail}
								className="object-cover block aspect-3/4 w-full rounded-xs bg-muted"
							/>
							<figcaption className="block pt-1 text-center text-[11px] text-foreground">
								{source === "custom" ? t.coverCustom : t.coverDefault}
							</figcaption>
						</figure>
					)}
					<label className="flex flex-col items-center justify-center gap-1.5 min-h-24 rounded-sm border border-dashed border-hair p-2 text-center text-[12px] text-muted-foreground transition-colors cursor-pointer hover:border-primary focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ring hover:text-foreground has-disabled:opacity-60 has-disabled:cursor-not-allowed">
						<input
							type="file"
							accept="image/*"
							className="sr-only"
							onChange={(event) => {
								const input = event.currentTarget,
									file = input.files?.[0];
								input.value = "";
								if (file) onImport(file);
							}}
						/>
						<ImageGlyph className="size-5" />
						{t.manual}
					</label>
				</div>
			</details>
			{stalled && status}
		</fieldset>
	);
}
export function ImageGlyph({ className }: { className?: string }) {
	return (
		<svg
			aria-hidden="true"
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth="1.8"
			strokeLinecap="round"
			strokeLinejoin="round"
			className={className}
		>
			<rect x="3" y="4" width="18" height="16" rx="2" />
			<path d="M12 9v6M9 12h6" />
		</svg>
	);
}
export function MediaDropzone({
	action,
	hint,
	accept,
	icon = <Icon name="video" className="size-7" />,
	selected,
	disabled,
	compact,
	onChange,
}: {
	action: string;
	hint: string;
	accept: string;
	icon?: ReactNode;
	selected?: string;
	disabled?: boolean;
	compact?: boolean;
	onChange: (event: ChangeEvent<HTMLInputElement>) => void;
}) {
	const hintId = useId();
	return (
		<label
			className={`flex flex-col items-center justify-center gap-3 w-full rounded-md border-2 border-dashed border-hair bg-muted/30 px-6 text-center cursor-pointer transition-colors hover:border-primary hover:bg-muted/50 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring has-disabled:cursor-not-allowed has-disabled:opacity-70 has-disabled:hover:border-hair ${compact ? "min-h-40 py-6" : "min-h-56 py-8"}`}
		>
			<input
				type="file"
				accept={accept}
				disabled={disabled}
				aria-describedby={hintId}
				className="sr-only"
				onChange={onChange}
			/>
			<span
				className={`grid place-items-center rounded-full bg-primary text-primary-foreground ${compact ? "size-11" : "size-14"}`}
			>
				{icon}
			</span>
			<span
				className={`font-display font-medium uppercase tracking-wide ${compact ? "text-[15px]" : "text-[17px]"}`}
			>
				{action}
			</span>
			<span
				id={hintId}
				className="max-w-xs break-words leading-relaxed text-[13px] text-muted-foreground"
			>
				{selected ?? hint}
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
				<legend className="sr-only">{t.match}</legend>
				<MatchInput
					className="col-span-4"
					label={t.opponent}
					name="matchOpponent"
					maxLength={64}
				/>
				<MatchInput
					className="col-span-2 sm:col-span-1"
					label={t.scoreFor}
					name="matchScoreFor"
					max={99}
				/>
				<MatchInput
					className="col-span-2 sm:col-span-1"
					label={t.scoreAgainst}
					name="matchScoreAgainst"
					max={99}
				/>
				<MatchInput
					className="col-span-4 sm:col-span-2"
					label={t.minute}
					name="matchMinute"
					max={130}
				/>
			</fieldset>
		</details>
	);
}
function MatchInput({
	className,
	label,
	name,
	max,
	maxLength,
}: {
	className: string;
	label: string;
	name: string;
	max?: number;
	maxLength?: number;
}) {
	const id = useId();
	const numeric = max !== undefined;
	return (
		<div className={`space-y-2 ${className}`}>
			<label htmlFor={id} className={`block ${labelClass}`}>
				{label}
			</label>
			<input
				id={id}
				name={name}
				aria-label={label}
				className={`${fieldClass} h-11${numeric ? " tabular-nums" : ""}`}
				{...(numeric
					? { type: "number", min: 0, max, inputMode: "numeric" as const }
					: { maxLength })}
			/>
		</div>
	);
}
