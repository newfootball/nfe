import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { publishPost } from "../../lib/media";
import { PublishPostSchema } from "../../lib/media-contract";
import { mediaError, mediaMessages } from "../../lib/media-messages";
import {
	FRAME_FRACTIONS,
	imageToWebp,
	videoFrames,
} from "../../lib/media-thumbnails";
import { unwrapMedia } from "../../lib/media-upload";
import type { Locale } from "../../lib/messages";
import { Chevron, fieldClass, labelClass, SettingsHeader } from "../settings";
import { Button } from "../ui/button";
import { TransferStatus } from "./transfer-status";
import { useIdentityGuard, useObjectUrl, useTransfer } from "./use-transfer";

export function PublishForm({
	viewerId,
	locale,
}: {
	viewerId: string;
	locale: Locale;
}) {
	const identity = useIdentityGuard(viewerId);
	return identity.active ? (
		<>
			{identity.error && (
				<p role="alert">{mediaError(locale, identity.error)}</p>
			)}
			<Publication key={viewerId} locale={locale} verify={identity.verify} />
		</>
	) : (
		<p role="alert">{mediaMessages[locale].identity}</p>
	);
}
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
		t = mediaMessages[locale];
	return (
		<label
			className={`block relative overflow-hidden rounded-sm border p-0.5 cursor-pointer transition-colors focus-within:border-primary ${checked ? "border-primary" : "border-hair hover:border-foreground/40"}`}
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
				className="object-contain aspect-video w-full rounded-[2px] bg-muted"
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
function Publication({
	locale,
	verify,
}: {
	locale: Locale;
	verify: () => Promise<boolean>;
}) {
	const t = mediaMessages[locale],
		router = useRouter(),
		queryClient = useQueryClient();
	const [video, setVideo] = useState<File | null>(null),
		[thumbnail, setThumbnail] = useState<File | null>(null);
	const [frames, setFrames] = useState<File[]>([]),
		[preparing, setPreparing] = useState(false),
		[error, setError] = useState("");
	const [changing, setChanging] = useState(false);
	const title = useRef<HTMLInputElement>(null),
		description = useRef<HTMLTextAreaElement>(null),
		match = useRef<HTMLFieldSetElement>(null);
	const request = useRef<{ signature: string; id: string } | null>(null);
	const videoUpload = useTransfer(video, "video"),
		coverUpload = useTransfer(thumbnail, "thumbnail");
	const videoUrl = useObjectUrl(video),
		coverUrl = useObjectUrl(thumbnail);
	const generation = useRef(0),
		mounted = useRef(true);
	useEffect(() => {
		mounted.current = true;
		return () => {
			mounted.current = false;
			generation.current++;
		};
	}, []);
	useEffect(() => {
		const controller = new AbortController();
		setFrames([]);
		setThumbnail(null);
		if (!video) return;
		setPreparing(true);
		videoFrames(video, controller.signal)
			.then((choices) => {
				if (!controller.signal.aborted) {
					setFrames(choices);
					setThumbnail(choices[0] ?? null);
				}
			})
			.catch(() => {
				if (!controller.signal.aborted) setError(t.errors.invalid);
			})
			.finally(() => {
				if (!controller.signal.aborted) setPreparing(false);
			});
		return () => controller.abort();
	}, [video, t.errors.invalid]);
	const publication = useMutation({
		mutationFn: async () => {
			if (!(await verify())) throw new Error("unavailable");
			if (
				videoUpload.snapshot.phase !== "ready" ||
				coverUpload.snapshot.phase !== "ready"
			)
				throw new Error("invalid");
			const fields = {
				title: title.current?.value.trim() ?? "",
				description: description.current?.value.trim() ?? "",
				videoId: videoUpload.snapshot.assetId,
				thumbnailId: coverUpload.snapshot.assetId,
				match: readMatch(match.current),
			};
			const signature = JSON.stringify(fields);
			if (request.current?.signature !== signature)
				request.current = { signature, id: crypto.randomUUID() };
			const parsed = PublishPostSchema.safeParse({
				...fields,
				requestId: request.current.id,
			});
			if (!parsed.success) throw new Error("invalid");
			return unwrapMedia(await publishPost({ data: parsed.data }));
		},
		onSuccess: async (post) => {
			if (!mounted.current || !(await verify())) return;
			await Promise.all([
				queryClient.invalidateQueries({ queryKey: ["feed"] }),
				queryClient.invalidateQueries({ queryKey: ["explore"] }),
				queryClient.invalidateQueries({ queryKey: ["profile"] }),
			]);
			await router.invalidate();
			await router.navigate({
				to: "/$locale/post/$id",
				params: { locale, id: post.id },
			});
		},
		onError: (error) => setError(mediaError(locale, error.message)),
	});
	const busy = publication.isPending || changing;
	async function changeCover(file: File) {
		const version = ++generation.current;
		setChanging(true);
		setError("");
		try {
			await coverUpload.cancel();
			if (mounted.current && version === generation.current) setThumbnail(file);
		} catch {
			if (mounted.current) setError(t.errors.unavailable);
		} finally {
			if (mounted.current) setChanging(false);
		}
	}
	async function cancel(kind: "video" | "thumbnail") {
		setChanging(true);
		setError("");
		try {
			if (!(await verify())) return;
			if (kind === "video") {
				await videoUpload.cancel();
				await coverUpload.cancel();
				setVideo(null);
				setThumbnail(null);
				setFrames([]);
			} else {
				await coverUpload.cancel();
				setThumbnail(null);
			}
		} catch {
			setError(t.errors.unavailable);
		} finally {
			setChanging(false);
		}
	}
	const fileClass =
		"block w-full text-[13px] text-muted-foreground file:mr-3 file:h-9 file:rounded-md file:border file:border-hair file:bg-transparent file:px-3 file:text-foreground file:transition-colors hover:file:border-primary disabled:opacity-60";
	return (
		<section className="max-w-3xl mx-auto">
			<SettingsHeader eyebrow={t.eyebrow} title={t.publish}>
				<p className="mt-3 text-[14.5px] text-muted-foreground">{t.intro}</p>
			</SettingsHeader>
			<form
				onSubmit={(event) => {
					event.preventDefault();
					setError("");
					publication.mutate();
				}}
			>
				<Step index="01" title={t.video} disabled={busy}>
					<label className="block space-y-2">
						<span className={labelClass}>{t.choose}</span>
						<input
							aria-describedby="media-format"
							type="file"
							accept="video/mp4,.mp4"
							disabled={Boolean(video)}
							className={fileClass}
							onChange={(event) => {
								const file = event.target.files?.[0];
								if (file) {
									setError("");
									setVideo(file);
									event.currentTarget.value = "";
								}
							}}
						/>
					</label>
					<p
						id="media-format"
						className="text-[13px] leading-relaxed text-muted-foreground"
					>
						{t.format}
					</p>
					{videoUrl && (
						<video
							controls
							playsInline
							preload="metadata"
							src={videoUrl}
							className="aspect-video w-full rounded-sm bg-muted"
							aria-label={t.video}
						>
							<track kind="captions" />
						</video>
					)}
					{video && (
						<>
							<p className="truncate text-[13px] text-muted-foreground">
								{video.name}
							</p>
							<TransferStatus
								locale={locale}
								snapshot={videoUpload.snapshot}
								onPause={videoUpload.pause}
								onResume={() => {
									void verify().then((ok) => {
										if (ok) void videoUpload.start();
									});
								}}
								onCancel={() => {
									void cancel("video");
								}}
							/>
						</>
					)}
				</Step>
				<Step index="02" title={t.thumbnail} disabled={busy || preparing}>
					{preparing && (
						<p role="status" className="text-muted-foreground">
							{t.preparing}
						</p>
					)}
					{frames.length > 0 && (
						<fieldset className="min-w-0">
							<legend className={`${labelClass} mb-3`}>{t.frames}</legend>
							<div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
								{frames.map((file, index) => (
									<FrameChoice
										key={file.name}
										file={file}
										index={index}
										checked={thumbnail === file}
										locale={locale}
										onChange={() => {
											void changeCover(file);
										}}
									/>
								))}
							</div>
						</fieldset>
					)}
					<label className="block space-y-2">
						<span className={labelClass}>{t.manual}</span>
						<input
							type="file"
							accept="image/*"
							className={fileClass}
							onChange={async (event) => {
								const file = event.target.files?.[0];
								if (!file) return;
								const version = ++generation.current;
								setChanging(true);
								try {
									const converted = await imageToWebp(file);
									if (mounted.current && generation.current === version)
										await changeCover(converted);
								} catch {
									if (mounted.current) setError(t.errors.invalid);
								} finally {
									if (mounted.current) setChanging(false);
								}
								event.target.value = "";
							}}
						/>
					</label>
					{coverUrl && (
						<img
							src={coverUrl}
							alt={t.thumbnail}
							className="object-contain max-h-56 w-full rounded-sm bg-muted"
						/>
					)}
					{thumbnail && (
						<TransferStatus
							locale={locale}
							snapshot={coverUpload.snapshot}
							onPause={coverUpload.pause}
							onResume={() => {
								void verify().then((ok) => {
									if (ok) void coverUpload.start();
								});
							}}
							onCancel={() => {
								void cancel("thumbnail");
							}}
						/>
					)}
				</Step>
				<Step index="03" title={t.description} disabled={busy}>
					<label className="block space-y-2">
						<span className={labelClass}>{t.type}</span>
						<input
							className={`${fieldClass} h-11 text-muted-foreground`}
							value={t.videoType}
							readOnly
						/>
					</label>
					<label className="block space-y-2">
						<span className={labelClass}>{t.title}</span>
						<input
							ref={title}
							className={`${fieldClass} h-11`}
							name="title"
							required
							maxLength={200}
						/>
					</label>
					<label className="block space-y-2">
						<span className={labelClass}>{t.description}</span>
						<textarea
							ref={description}
							className={`${fieldClass} min-h-40 py-2.5 leading-relaxed`}
							name="description"
							rows={6}
							maxLength={10_000}
						/>
					</label>
					<details className="group border-t border-hair pt-4">
						<summary className="flex items-center gap-2 list-none cursor-pointer [&::-webkit-details-marker]:hidden">
							<span className="font-label font-medium tracking-[0.16em] uppercase text-[11.5px]">
								{t.match}
							</span>
							<span className="text-[13px] text-muted-foreground">
								{t.optional}
							</span>
							<span className="ml-auto transition-transform group-open:rotate-90">
								<Chevron />
							</span>
						</summary>
						<fieldset ref={match} className="grid grid-cols-4 gap-3 mt-4">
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
					{error && (
						<p role="alert" className="text-red-500">
							{error}
						</p>
					)}
					<Button
						size="lg"
						type="submit"
						className="w-full sm:w-auto"
						disabled={
							busy ||
							videoUpload.snapshot.phase !== "ready" ||
							coverUpload.snapshot.phase !== "ready"
						}
					>
						{publication.isPending ? t.publishing : t.submit}
					</Button>
				</Step>
			</form>
		</section>
	);
}
function Step({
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
			className="grid gap-4 py-6 min-w-0 border-b border-hair sm:grid-cols-[180px_1fr] sm:gap-8"
		>
			<legend className="sr-only">{`${index} · ${title}`}</legend>
			<p
				aria-hidden="true"
				className="flex gap-2 font-display font-medium tracking-[0.14em] uppercase text-[13px] text-muted-foreground"
			>
				<span className="tabular-nums text-foreground">{index}</span>
				{title}
			</p>
			<div className="min-w-0 space-y-4 text-[14.5px]">{children}</div>
		</fieldset>
	);
}
// Incomplete match details are dropped: the broadcast bug needs opponent and score.
function readMatch(root: HTMLFieldSetElement | null) {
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
