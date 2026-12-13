import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { replaceAvatar } from "../../lib/media";
import { canonicalImage } from "../../lib/media-contract";
import { mediaError, mediaMessages } from "../../lib/media-messages";
import { imageToWebp } from "../../lib/media-thumbnails";
import { unwrapMedia } from "../../lib/media-upload";
import type { Locale } from "../../lib/messages";
import { Avatar } from "../profile/avatar";
import { Button } from "../ui/button";
import { TransferStatus } from "./transfer-status";
import { useIdentityGuard, useObjectUrl, useTransfer } from "./use-transfer";
export function AvatarEditor({
	viewerId,
	locale,
	image,
	name,
}: {
	viewerId: string;
	locale: Locale;
	image: string | null;
	name: string | null;
}) {
	const identity = useIdentityGuard(viewerId);
	return identity.active ? (
		<>
			{identity.error && (
				<p role="alert">{mediaError(locale, identity.error)}</p>
			)}
			<Editor
				key={viewerId}
				locale={locale}
				image={image}
				name={name}
				verify={identity.verify}
			/>
		</>
	) : (
		<p role="alert">{mediaMessages[locale].identity}</p>
	);
}
function Editor({
	locale,
	verify,
	image,
	name,
}: {
	locale: Locale;
	image: string | null;
	name: string | null;
	verify: () => Promise<boolean>;
}) {
	const t = mediaMessages[locale],
		queryClient = useQueryClient(),
		router = useRouter();
	const [file, setFile] = useState<File | null>(null),
		[currentImage, setCurrentImage] = useState(image),
		[error, setError] = useState(""),
		[preparing, setPreparing] = useState(false),
		[saved, setSaved] = useState(false);
	const alive = useRef(true),
		transfer = useTransfer(file, "avatar"),
		url = useObjectUrl(file);
	useEffect(() => {
		setCurrentImage(image);
	}, [image]);
	useEffect(() => {
		alive.current = true;
		return () => {
			alive.current = false;
		};
	}, []);
	const autoStarted = useRef<File | null>(null),
		startTransfer = useRef(transfer.start);
	startTransfer.current = transfer.start;
	useEffect(() => {
		if (!file || autoStarted.current === file) return;
		autoStarted.current = file;
		void verify().then((ok) => {
			if (ok && alive.current) void startTransfer.current();
		});
	}, [file, verify]);
	const replacement = useMutation({
		mutationFn: async () => {
			if (!(await verify())) throw new Error("unavailable");
			const assetId = transfer.snapshot.assetId;
			if (!assetId || transfer.snapshot.phase !== "ready")
				throw new Error("invalid");
			return unwrapMedia(await replaceAvatar({ data: { assetId } }));
		},
		onSuccess: async ({ image: committedImage }) => {
			if (!(await verify())) return;
			await Promise.all([
				queryClient.invalidateQueries({ queryKey: ["profile"] }),
				queryClient.invalidateQueries({ queryKey: ["feed"] }),
				queryClient.invalidateQueries({ queryKey: ["explore"] }),
			]);
			await router.invalidate();
			if (alive.current) {
				// Loader invalidation can commit its new props after this callback.
				// Show the exact canonical descriptor acknowledged by the mutation.
				setCurrentImage(committedImage);
				setFile(null);
				setSaved(true);
			}
		},
		onError: (cause) => {
			if (alive.current) setError(mediaError(locale, cause.message));
		},
	});
	return (
		<section
			className="flex flex-col gap-4 rounded-2xl border p-5 bg-card"
			aria-label={t.avatar}
		>
			<h2 className="text-lg font-bold">{t.avatar}</h2>
			<label className="self-start inline-flex items-center rounded-lg border px-4 py-3 text-sm font-medium bg-background cursor-pointer transition-colors hover:bg-muted has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-50 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ring">
				{t.choose}
				<input
					type="file"
					accept="image/*"
					disabled={preparing || replacement.isPending || Boolean(file)}
					className="sr-only"
					onChange={async (event) => {
						const input = event.currentTarget,
							selected = input.files?.[0];
						if (!selected) return;
						setPreparing(true);
						setError("");
						setSaved(false);
						try {
							const converted = await imageToWebp(selected);
							if (alive.current) setFile(converted);
						} catch {
							if (alive.current) setError(t.errors.invalid);
						} finally {
							if (alive.current) setPreparing(false);
							input.value = "";
						}
					}}
				/>
			</label>
			{preparing && <p role="status">{t.preparing}</p>}
			<Avatar
				name={name}
				image={url || canonicalImage(currentImage)}
				alt={t.avatar}
				size={96}
				className="size-24"
			/>
			{file && (
				<TransferStatus
					locale={locale}
					snapshot={transfer.snapshot}
					disabled={replacement.isPending || preparing}
					onPause={transfer.pause}
					onResume={() => {
						void verify().then((ok) => {
							if (ok) void transfer.start();
						});
					}}
					onCancel={() => {
						setPreparing(true);
						void verify()
							.then(async (ok) => {
								if (ok) {
									await transfer.cancel();
									if (alive.current) setFile(null);
								}
							})
							.catch(() => {
								if (alive.current) setError(t.errors.unavailable);
							})
							.finally(() => {
								if (alive.current) setPreparing(false);
							});
					}}
				/>
			)}
			{file && (
				<Button
					type="button"
					disabled={
						transfer.snapshot.phase !== "ready" ||
						replacement.isPending ||
						preparing
					}
					onClick={() => {
						setError("");
						replacement.mutate();
					}}
				>
					{t.saveAvatar}
				</Button>
			)}
			{error && (
				<p role="alert" className="text-sm text-destructive">
					{error}
				</p>
			)}
			{saved && <p role="status">{t.saved}</p>}
		</section>
	);
}
