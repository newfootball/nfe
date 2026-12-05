export const FRAME_FRACTIONS = [0.1, 0.25, 0.5, 0.75, 0.9] as const;
function nativeWebp(canvas: HTMLCanvasElement): Promise<Blob | null> {
	return new Promise((resolve) =>
		canvas.toBlob(
			(blob) => resolve(blob?.type === "image/webp" ? blob : null),
			"image/webp",
			0.85,
		),
	);
}
async function encodedWebp(canvas: HTMLCanvasElement): Promise<Blob> {
	const context = canvas.getContext("2d");
	if (!context) throw new Error("unavailable");
	const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
	const { default: encode } = await import("@jsquash/webp/encode");
	return new Blob([await encode(pixels, { quality: 85 })], {
		type: "image/webp",
	});
}
async function canvasFile(
	canvas: HTMLCanvasElement,
	name: string,
): Promise<File> {
	const blob = (await nativeWebp(canvas)) ?? (await encodedWebp(canvas));
	return new File([blob], name, { type: "image/webp" });
}
function draw(source: CanvasImageSource, width: number, height: number) {
	if (!width || !height) throw new Error("invalid");
	const scale = Math.min(1, 1280 / Math.max(width, height));
	const canvas = document.createElement("canvas");
	canvas.width = Math.max(1, Math.round(width * scale));
	canvas.height = Math.max(1, Math.round(height * scale));
	const context = canvas.getContext("2d");
	if (!context) throw new Error("unavailable");
	context.drawImage(source, 0, 0, canvas.width, canvas.height);
	return canvas;
}
export async function imageToWebp(file: File): Promise<File> {
	const image = await createImageBitmap(file);
	try {
		return await canvasFile(
			draw(image, image.width, image.height),
			"image.webp",
		);
	} finally {
		image.close();
	}
}
function event(target: HTMLVideoElement, name: string, signal: AbortSignal) {
	return new Promise<void>((resolve, reject) => {
		const cleanup = () => {
			target.removeEventListener(name, ready);
			target.removeEventListener("error", failed);
			signal.removeEventListener("abort", aborted);
			clearTimeout(timer);
		};
		const ready = () => {
			cleanup();
			resolve();
		};
		const failed = () => {
			cleanup();
			reject(new Error("invalid"));
		};
		const aborted = () => {
			cleanup();
			reject(new DOMException("Aborted", "AbortError"));
		};
		const timer = setTimeout(failed, 15_000);
		target.addEventListener(name, ready, { once: true });
		target.addEventListener("error", failed, { once: true });
		signal.addEventListener("abort", aborted, { once: true });
		if (signal.aborted) aborted();
	});
}
function presented(video: HTMLVideoElement) {
	if (!("requestVideoFrameCallback" in video)) return Promise.resolve();
	return new Promise<void>((resolve) => {
		const timer = setTimeout(resolve, 1_000);
		video.requestVideoFrameCallback(() => {
			clearTimeout(timer);
			resolve();
		});
	});
}
function isBlank(canvas: HTMLCanvasElement) {
	const probe = document.createElement("canvas");
	probe.width = 16;
	probe.height = 16;
	const context = probe.getContext("2d", { willReadFrequently: true });
	if (!context) return false;
	context.drawImage(canvas, 0, 0, 16, 16);
	const { data } = context.getImageData(0, 0, 16, 16);
	let brightest = 0;
	for (let i = 0; i < data.length; i += 4) {
		const [r = 0, g = 0, b = 0, a = 0] = data.subarray(i, i + 4);
		if (a < 250) return true;
		brightest = Math.max(brightest, r, g, b);
	}
	return brightest < 12;
}
async function nudge(video: HTMLVideoElement) {
	await video.play().catch(() => {});
	video.pause();
}
async function frameAt(
	video: HTMLVideoElement,
	time: number,
	signal: AbortSignal,
) {
	for (let attempt = 0; attempt < 2; attempt++) {
		const seeked = event(video, "seeked", signal);
		video.currentTime = time;
		await seeked;
		if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA)
			await event(video, "canplay", signal);
		await presented(video);
		const canvas = draw(video, video.videoWidth, video.videoHeight);
		if (!isBlank(canvas)) return canvas;
		await nudge(video);
	}
	throw new Error("blank");
}
// iOS Safari ignores preload on a detached element: it needs playsinline and an explicit load().
export async function videoFrames(
	file: File,
	signal: AbortSignal,
): Promise<File[]> {
	const url = URL.createObjectURL(file),
		video = document.createElement("video");
	video.muted = true;
	video.playsInline = true;
	video.setAttribute("playsinline", "");
	video.setAttribute("muted", "");
	video.preload = "auto";
	try {
		const loaded = event(video, "loadedmetadata", signal);
		video.src = url;
		video.load();
		await loaded;
		if (!Number.isFinite(video.duration) || video.duration <= 0)
			throw new Error("invalid");
		await nudge(video);
		const frames: File[] = [];
		for (const fraction of FRAME_FRACTIONS) {
			signal.throwIfAborted();
			try {
				const canvas = await frameAt(video, video.duration * fraction, signal);
				frames.push(await canvasFile(canvas, `frame-${fraction}.webp`));
			} catch (error) {
				if (signal.aborted) throw error;
			}
		}
		if (frames.length === 0) throw new Error("invalid");
		return frames;
	} finally {
		video.removeAttribute("src");
		video.load();
		URL.revokeObjectURL(url);
	}
}
export async function defaultCover(): Promise<File> {
	const canvas = document.createElement("canvas");
	canvas.width = 720;
	canvas.height = 1280;
	const context = canvas.getContext("2d");
	if (!context) throw new Error("unavailable");
	context.fillStyle = "#1c1400";
	context.fillRect(0, 0, canvas.width, canvas.height);
	const x = canvas.width / 2,
		y = canvas.height / 2;
	context.fillStyle = "#f5c842";
	context.beginPath();
	context.arc(x, y, 72, 0, Math.PI * 2);
	context.fill();
	context.fillStyle = "#1c1400";
	context.beginPath();
	context.moveTo(x - 22, y - 34);
	context.lineTo(x + 36, y);
	context.lineTo(x - 22, y + 34);
	context.closePath();
	context.fill();
	return canvasFile(canvas, "default-cover.webp");
}
