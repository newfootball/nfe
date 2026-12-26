import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { replaceAvatar } from "../../lib/media";
import { canonicalImage } from "../../lib/media-contract";
import { mediaError, mediaMessages } from "../../lib/media-messages";
import { imageToWebp } from "../../lib/media-thumbnails";
import { unwrapMedia } from "../../lib/media-upload";
import { type Locale, messages } from "../../lib/messages";
import { cn } from "../../lib/utils";
import { Avatar } from "../profile/avatar";
import { Button } from "../ui/button";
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
		startTransfer = useRef(async () => {});
	startTransfer.current = async () => {
		const ok = await verify();
		if (!alive.current) return;
		if (ok) void transfer.start();
		else setError(t.errors.unavailable);
	};
	useEffect(() => {
		if (!file || autoStarted.current === file) return;
		autoStarted.current = file;
		void startTransfer.current();
	}, [file]);
	const replacement = useMutation({
		mutationFn: async (assetId: string) => {
			if (!(await verify())) throw new Error("unavailable");
			return unwrapMedia(await replaceAvatar({ data: { assetId } }));
		},
		onSuccess: async ({ image: committedImage }) => {
			if (!(await verify())) throw new Error("unavailable");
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
	const { phase, assetId, error: transferError } = transfer.snapshot,
		readyAsset = phase === "ready" ? assetId : undefined,
		submitted = useRef<string | undefined>(undefined),
		save = replacement.mutate;
	useEffect(() => {
		if (!readyAsset || submitted.current === readyAsset) return;
		submitted.current = readyAsset;
		save(readyAsset);
	}, [readyAsset, save]);
	const failure =
			error ||
			(phase === "error"
				? mediaError(locale, transferError ?? "unavailable")
				: ""),
		busy = preparing || (Boolean(file) && !failure);
	function retry() {
		setError("");
		if (readyAsset) save(readyAsset);
		else void startTransfer.current();
	}
	async function cancel() {
		setPreparing(true);
		try {
			if (!(await verify())) throw new Error("unavailable");
			await transfer.cancel();
			if (!alive.current) return;
			setError("");
			setFile(null);
		} catch {
			if (alive.current) setError(t.errors.unavailable);
		} finally {
			if (alive.current) setPreparing(false);
		}
	}
	return (
		<section
			className="flex flex-col gap-4 rounded-2xl border p-5 bg-card"
			aria-label={t.avatar}
		>
			<h2 className="text-lg font-bold">{t.avatar}</h2>
			<label className="inline-flex self-start items-center rounded-lg border px-4 py-3 text-sm font-medium bg-background transition-colors cursor-pointer has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ring hover:bg-muted has-[:disabled]:opacity-50 has-[:disabled]:cursor-not-allowed">
				{t.choose}
				<input
					type="file"
					accept="image/*"
					disabled={preparing || Boolean(file)}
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
			<Avatar
				name={name}
				image={url || canonicalImage(currentImage)}
				alt={t.avatar}
				size={96}
				className={cn("size-24", busy && "opacity-60")}
			/>
			{busy && <p role="status">{messages[locale].loading}</p>}
			{failure && (
				<p role="alert" className="text-sm text-destructive">
					{failure}
				</p>
			)}
			{file && failure && (
				<div className="flex flex-wrap gap-2">
					<Button
						type="button"
						variant="outline"
						disabled={preparing}
						onClick={retry}
					>
						{messages[locale].retry}
					</Button>
					<Button
						type="button"
						variant="ghost"
						disabled={preparing}
						onClick={() => void cancel()}
					>
						{t.cancel}
					</Button>
				</div>
			)}
			{saved && <p role="status">{t.saved}</p>}
		</section>
	);
}
