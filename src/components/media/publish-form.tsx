import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { publishPost } from "../../lib/media";
import { PublishPostSchema } from "../../lib/media-contract";
import { mediaError, mediaMessages } from "../../lib/media-messages";
import { isHevcVideo } from "../../lib/media-metadata";
import {
	defaultCover,
	imageToWebp,
	videoFrames,
} from "../../lib/media-thumbnails";
import { isVideoFile, unwrapMedia, VIDEO_ACCEPT } from "../../lib/media-upload";
import type { Locale } from "../../lib/messages";
import { fieldClass, labelClass, SettingsHeader } from "../settings";
import { Button } from "../ui/button";
import {
	CoverField,
	type CoverSource,
	FilePicker,
	MatchFields,
	readMatch,
	Step,
} from "./publish-steps";
import { TransferStatus } from "./transfer-status";
import { useIdentityGuard, useObjectUrl, useTransfer } from "./use-transfer";
import { VideoCard } from "./video-card";

// The server refuses a second upload while the video is still being checked.
const BUSY_RETRIES = [2_000, 4_000, 8_000, 16_000];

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
	const [changing, setChanging] = useState(false),
		[coverSource, setCoverSource] = useState<CoverSource>("frame");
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
		const aborted = () => controller.signal.aborted;
		videoFrames(video, controller.signal)
			.then((choices) => {
				if (aborted()) return;
				setFrames(choices);
				setThumbnail(choices[0] ?? null);
				setCoverSource("frame");
			})
			.catch(async () => {
				if (aborted()) return;
				try {
					const fallback = await defaultCover();
					if (aborted()) return;
					setThumbnail(fallback);
					setCoverSource("default");
				} catch {
					if (!aborted()) setError(t.errors.invalid);
				}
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
	const videoReady = videoUpload.snapshot.phase === "ready";
	useEffect(() => {
		if (thumbnail && videoReady) autoStartCover();
	}, [thumbnail, videoReady]);
	const [busyRetry, setBusyRetry] = useState<{
		file: File | null;
		count: number;
	}>({ file: null, count: 0 });
	const retries = busyRetry.file === thumbnail ? busyRetry.count : 0;
	const coverBusy =
		coverUpload.snapshot.phase === "error" &&
		coverUpload.snapshot.error === "busy";
	const retryDelay = coverBusy ? BUSY_RETRIES[retries] : undefined;
	useEffect(() => {
		if (retryDelay === undefined) return;
		const timer = setTimeout(() => {
			setBusyRetry({ file: thumbnail, count: retries + 1 });
			autoStartCover();
		}, retryDelay);
		return () => clearTimeout(timer);
	}, [retryDelay, retries, thumbnail]);
	const coverSilent = coverBusy && retryDelay !== undefined;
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
	async function changeCover(file: File, source: "frame" | "custom") {
		const version = ++generation.current;
		setChanging(true);
		setError("");
		try {
			await coverUpload.cancel();
			if (mounted.current && version === generation.current) {
				setThumbnail(file);
				setCoverSource(source);
			}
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
	const coverStatus = (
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
	);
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
					{video ? (
						<VideoCard
							src={videoUrl}
							locale={locale}
							snapshot={videoUpload.snapshot}
							onPause={videoUpload.pause}
							onResume={() => {
								void verify().then((ok) => {
									if (ok) void videoUpload.start();
								});
							}}
							onRemove={() => {
								void cancel("video");
							}}
						/>
					) : (
						<>
							<FilePicker
								label={t.video}
								action={t.chooseVideo}
								empty={t.noFile}
								accept={VIDEO_ACCEPT}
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
						</>
					)}
					{video && (
						<CoverField
							locale={locale}
							frames={frames}
							selected={thumbnail}
							phase={coverUpload.snapshot.phase}
							coverUrl={coverUrl}
							preparing={preparing}
							source={coverSource}
							stalled={
								!coverSilent &&
								["error", "paused"].includes(coverUpload.snapshot.phase)
							}
							status={coverStatus}
							onFrame={(file) => {
								void changeCover(file, "frame");
							}}
							onImport={async (file) => {
								const version = ++generation.current;
								setChanging(true);
								try {
									const converted = await imageToWebp(file);
									if (mounted.current && generation.current === version)
										await changeCover(converted, "custom");
								} catch {
									if (mounted.current) setError(t.errors.invalid);
								} finally {
									if (mounted.current) setChanging(false);
								}
							}}
						/>
					)}
				</Step>
				<Step index="02" title={t.description} disabled={busy}>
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
