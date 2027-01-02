import { useEffect, useRef, useState } from "react";
import { mediaPath } from "../../lib/media-contract";
import { mediaError, mediaMessages } from "../../lib/media-messages";
import { imageToWebp } from "../../lib/media-thumbnails";
import type { MessageImage } from "../../lib/message-image-policy";
import type { Locale } from "../../lib/messages";
import { messagingMessages } from "../../lib/messaging-messages";
import { cn } from "../../lib/utils";
import { useObjectUrl, useTransfer } from "../media/use-transfer";

const MAX_WIDTH = 260,
	MAX_HEIGHT = 320;
// Access can end at any time (block, moderation, age): the server then answers
// 404 and the message keeps a plain "unavailable" line.
export function MessagePicture({
	image,
	alt,
	locale,
	className,
}: {
	image: MessageImage;
	alt: string;
	locale: Locale;
	className?: string;
}) {
	const [failed, setFailed] = useState(false),
		ref = useRef<HTMLImageElement>(null),
		src = mediaPath(image.id);
	useEffect(() => {
		// The error may fire before hydration attaches onError.
		if (ref.current?.complete && !ref.current.naturalWidth) setFailed(true);
	}, []);
	if (failed) return <ImageUnavailable locale={locale} className={className} />;
	const scale = Math.min(1, MAX_WIDTH / image.width, MAX_HEIGHT / image.height);
	return (
		<a href={src} target="_blank" rel="noreferrer" className={className}>
			<img
				ref={ref}
				src={src}
				alt={alt}
				width={image.width}
				height={image.height}
				style={{ width: Math.round(image.width * scale) }}
				decoding="async"
				onError={() => setFailed(true)}
				className="max-w-full h-auto rounded-2xl border border-hair bg-muted"
			/>
		</a>
	);
}
export function ImageUnavailable({
	locale,
	className,
}: {
	locale: Locale;
	className?: string;
}) {
	return (
		<p
			className={cn(
				"rounded-2xl border border-dashed border-hair px-3.5 py-2 text-sm text-muted-foreground",
				className,
			)}
		>
			{messagingMessages[locale].imageUnavailable}
		</p>
	);
}

export function useImageAttachment(locale: Locale) {
	const [file, setFile] = useState<File | null>(null),
		[preparing, setPreparing] = useState(false),
		[error, setError] = useState(""),
		[size, setSize] = useState({ width: 0, height: 0 }),
		alive = useRef(true),
		started = useRef<File | null>(null),
		transfer = useTransfer(file, "message"),
		url = useObjectUrl(file);
	useEffect(() => {
		alive.current = true;
		return () => {
			alive.current = false;
		};
	}, []);
	const start = useRef(transfer.start);
	start.current = transfer.start;
	useEffect(() => {
		if (!file || started.current === file) return;
		started.current = file;
		void start.current();
	}, [file]);
	const { phase, assetId, error: transferError } = transfer.snapshot,
		failure =
			error ||
			(file && phase === "error"
				? mediaError(locale, transferError ?? "unavailable")
				: "");
	return {
		url,
		failure,
		attached: Boolean(file),
		image:
			file && phase === "ready" && assetId && size.width
				? { id: assetId, ...size }
				: null,
		busy: preparing || (Boolean(file) && phase !== "ready" && !failure),
		async pick(selected: File) {
			setPreparing(true);
			setError("");
			try {
				const converted = await imageToWebp(selected),
					bitmap = await createImageBitmap(converted);
				if (!alive.current) return;
				setSize({ width: bitmap.width, height: bitmap.height });
				bitmap.close();
				setFile(converted);
			} catch {
				if (alive.current) setError(mediaMessages[locale].errors.invalid);
			} finally {
				if (alive.current) setPreparing(false);
			}
		},
		retry: () => void transfer.start(),
		// An upload left behind is private and reclaimed within a day.
		remove() {
			void Promise.resolve(transfer.cancel()).catch(() => {});
			setError("");
			setFile(null);
		},
		sent() {
			setError("");
			setFile(null);
		},
	};
}
