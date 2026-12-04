import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { publishPost } from "../../lib/media";
import { PublishPostSchema } from "../../lib/media-contract";
import { mediaError, mediaMessages } from "../../lib/media-messages";
import { isHevcVideo } from "../../lib/media-metadata";
import { imageToWebp, videoFrames } from "../../lib/media-thumbnails";
import { isVideoFile, unwrapMedia, VIDEO_ACCEPT } from "../../lib/media-upload";
import type { Locale } from "../../lib/messages";
import { fieldClass, labelClass, SettingsHeader } from "../settings";
import { Button } from "../ui/button";
import {
	FilePicker,
	FrameChoice,
	MatchFields,
	readMatch,
	Step,
} from "./publish-steps";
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
	const autoStartVideo = useEffectEvent(() => {
		void verify().then((ok) => {
			if (ok) void videoUpload.start();
		});
	});
	const autoStartCover = useEffectEvent(() => {
		void verify().then((ok) => {
			if (ok) void coverUpload.start();
		});
	});
	useEffect(() => {
		if (video) autoStartVideo();
	}, [video]);
	useEffect(() => {
		if (thumbnail) autoStartCover();
	}, [thumbnail]);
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
	async function selectVideo(file: File) {
		setError("");
		if (!isVideoFile(file)) return setError(t.errors.format);
		const hevc = await isHevcVideo(file).catch(() => false);
		if (!mounted.current) return;
		if (hevc) return setError(t.errors.hevc);
		setVideo(file);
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
	return (
		<section>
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
					<FilePicker
						label={t.video}
						action={t.chooseVideo}
						empty={t.noFile}
						selected={video?.name}
						accept={VIDEO_ACCEPT}
						disabled={Boolean(video)}
						describedBy="media-format"
						onChange={(event) => {
							const input = event.currentTarget,
								file = input.files?.[0];
							input.value = "";
							if (file) void selectVideo(file);
						}}
					/>
					<p
						id="media-format"
						className="leading-relaxed text-[13px] text-muted-foreground"
					>
						{t.format}
					</p>
					{videoUrl && (
						<video
							controls
							playsInline
							preload="metadata"
							src={videoUrl}
							className="mx-auto block h-auto max-h-[70vh] w-auto max-w-full rounded-sm bg-muted"
							aria-label={t.video}
						>
							<track kind="captions" />
						</video>
					)}
					{video && (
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
					{frames.length > 0 ? (
						<p
							aria-hidden="true"
							className="flex items-center gap-3 font-label tracking-[0.16em] uppercase text-[11.5px] text-muted-foreground before:flex-1 after:flex-1 before:h-px after:h-px before:bg-hair after:bg-hair"
						>
							{t.or}
						</p>
					) : (
						!video && (
							<p className="text-[13px] text-muted-foreground">{t.coverHint}</p>
						)
					)}
					{frames.length === 0 && (
						<FilePicker
							label={t.manual}
							action={t.chooseImage}
							empty={t.noFile}
							accept="image/*"
							onChange={async (event) => {
								const input = event.currentTarget,
									file = input.files?.[0];
								input.value = "";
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
							}}
						/>
					)}
					{coverUrl && (
						<img
							src={coverUrl}
							alt={t.thumbnail}
							className="mx-auto block h-auto max-h-[60vh] w-auto max-w-full rounded-sm bg-muted"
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
					<MatchFields locale={locale} fieldset={match} />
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
