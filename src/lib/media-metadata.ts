type ReadRange = (offset: number, length: number) => Promise<Uint8Array>;
type MetadataBox = {
	offset: number;
	type: string;
	size: number;
	header: number;
};

const METADATA_BOXES = new Set(["udta", "meta", "uuid"]);
const CONTAINER_BOXES = new Set(["moov", "trak", "mdia", "minf"]);
const MAX_MOOV_BYTES = 64 * 1024 ** 2;
const MAX_BOXES = 4096;
const FREE = new Uint8Array([0x66, 0x72, 0x65, 0x65]);

export class MediaMetadataError extends Error {}
const fail = (): never => {
	throw new MediaMetadataError("Invalid container");
};
const fourcc = (b: Uint8Array, at: number) =>
	String.fromCharCode(
		b[at] ?? 0,
		b[at + 1] ?? 0,
		b[at + 2] ?? 0,
		b[at + 3] ?? 0,
	);

function boxHeader(b: Uint8Array, at: number, end: number, topLevel: boolean) {
	if (end - at < 8) fail();
	const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
	const small = view.getUint32(at);
	let size = small,
		header = 8;
	if (small === 1) {
		if (end - at < 16) fail();
		size = Number(view.getBigUint64(at + 8));
		header = 16;
	} else if (small === 0) {
		if (!topLevel) fail();
		size = Number.POSITIVE_INFINITY;
	}
	return { type: fourcc(b, at + 4), size, header };
}

function walk(
	b: Uint8Array,
	base: number,
	found: MetadataBox[],
	depth: number,
) {
	let at = 0,
		count = 0;
	while (at < b.byteLength) {
		if (++count > MAX_BOXES || depth > 8) fail();
		const box = boxHeader(b, at, b.byteLength, false);
		if (
			!Number.isSafeInteger(box.size) ||
			box.size < box.header ||
			at + box.size > b.byteLength
		)
			fail();
		if (METADATA_BOXES.has(box.type))
			found.push({
				offset: base + at,
				type: box.type,
				size: box.size,
				header: box.header,
			});
		else if (CONTAINER_BOXES.has(box.type))
			walk(
				b.subarray(at + box.header, at + box.size),
				base + at + box.header,
				found,
				depth + 1,
			);
		at += box.size;
	}
}

function topLength(
	box: { size: number; header: number },
	at: number,
	size: number,
) {
	const length = box.size === Number.POSITIVE_INFINITY ? size - at : box.size;
	if (
		!Number.isSafeInteger(length) ||
		length < box.header ||
		at + length > size
	)
		fail();
	return length;
}
// Locates every metadata box (user data, iTunes/QuickTime meta, XMP uuid) at the top level
// and inside the movie/track hierarchy, reading only box headers and the bounded moov box.
export async function mp4MetadataBoxes(read: ReadRange, size: number) {
	const found: MetadataBox[] = [];
	let at = 0,
		count = 0,
		moov = false;
	while (at < size) {
		if (++count > MAX_BOXES) fail();
		const head = await read(at, Math.min(16, size - at));
		const box = boxHeader(head, 0, head.byteLength, true);
		const length = topLength(box, at, size);
		if (METADATA_BOXES.has(box.type))
			found.push({
				offset: at,
				type: box.type,
				size: length,
				header: box.header,
			});
		else if (box.type === "moov") {
			if (moov || length > MAX_MOOV_BYTES) fail();
			moov = true;
			const body = await read(at + box.header, length - box.header);
			if (body.byteLength !== length - box.header) fail();
			walk(body, at + box.header, found, 0);
		}
		at += length;
	}
	if (!moov) fail();
	return found;
}

export function webpMetadataChunks(b: Uint8Array) {
	if (b.byteLength < 12 || fourcc(b, 0) !== "RIFF" || fourcc(b, 8) !== "WEBP")
		fail();
	const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
	const end = Math.min(b.byteLength, 8 + view.getUint32(4, true));
	const found: MetadataBox[] = [];
	let at = 12;
	while (at < end) {
		if (end - at < 8) fail();
		const type = fourcc(b, at),
			length = view.getUint32(at + 4, true);
		if (at + 8 + length > end) fail();
		if (type === "EXIF" || type === "XMP ")
			found.push({ offset: at, type, size: 8 + length, header: 8 });
		at += 8 + length + (length % 2);
	}
	return found;
}

const blobReader =
	(file: Blob): ReadRange =>
	async (offset, length) =>
		new Uint8Array(await file.slice(offset, offset + length).arrayBuffer());

const SAMPLE_PATH = ["trak", "mdia", "minf", "stbl", "stsd"];
const HEVC_ENTRIES = new Set(["hvc1", "hev1", "dvh1", "dvhe"]);
function sampleEntries(b: Uint8Array, depth: number, found: string[]) {
	let at = 0,
		count = 0;
	while (at < b.byteLength) {
		if (++count > MAX_BOXES) fail();
		const box = boxHeader(b, at, b.byteLength, false);
		if (box.size < box.header || at + box.size > b.byteLength) fail();
		const body = b.subarray(at + box.header, at + box.size);
		if (box.type === SAMPLE_PATH[depth]) {
			if (depth < SAMPLE_PATH.length - 1) sampleEntries(body, depth + 1, found);
			else if (body.byteLength >= 16) found.push(fourcc(body, 12));
		}
		at += box.size;
	}
}
// Reads the sample entry of every track (`stsd`) to tell HEVC apart before any upload.
export async function isHevcVideo(file: Blob) {
	const read = blobReader(file),
		size = file.size;
	let at = 0,
		count = 0;
	while (at < size) {
		if (++count > MAX_BOXES) fail();
		const head = await read(at, Math.min(16, size - at));
		const box = boxHeader(head, 0, head.byteLength, true);
		const length = topLength(box, at, size);
		if (box.type === "moov") {
			if (length > MAX_MOOV_BYTES) fail();
			const found: string[] = [];
			sampleEntries(await read(at + box.header, length - box.header), 0, found);
			return found.some((entry) => HEVC_ENTRIES.has(entry));
		}
		at += length;
	}
	return fail();
}

// Turns metadata boxes into zero-filled `free` boxes: offsets, sizes and media samples are unchanged.
export async function stripMp4Metadata(file: File): Promise<File> {
	const boxes = await mp4MetadataBoxes(blobReader(file), file.size);
	if (!boxes.length) return file;
	const parts: BlobPart[] = [];
	let cursor = 0;
	for (const box of boxes.sort((a, b) => a.offset - b.offset)) {
		parts.push(
			file.slice(cursor, box.offset + 4),
			FREE,
			file.slice(box.offset + 8, box.offset + box.header),
			new Uint8Array(box.size - box.header),
		);
		cursor = box.offset + box.size;
	}
	parts.push(file.slice(cursor));
	return new File(parts, file.name, {
		type: file.type,
		lastModified: file.lastModified,
	});
}

// Drops EXIF/XMP chunks and their VP8X flags; image data chunks are copied byte for byte.
export async function stripWebpMetadata(file: File): Promise<File> {
	const bytes = new Uint8Array(await file.arrayBuffer());
	const chunks = webpMetadataChunks(bytes);
	if (!chunks.length) return file;
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const end = Math.min(bytes.byteLength, 8 + view.getUint32(4, true));
	const drop = new Set(chunks.map((c) => c.offset));
	const parts: Uint8Array[] = [bytes.slice(0, 12)];
	let at = 12;
	while (at < end) {
		const length = view.getUint32(at + 4, true),
			next = Math.min(end, at + 8 + length + (length % 2));
		if (!drop.has(at)) {
			const chunk = bytes.slice(at, next);
			if (fourcc(chunk, 0) === "VP8X" && chunk.byteLength > 8)
				chunk[8] = (chunk[8] ?? 0) & ~0x0c;
			parts.push(chunk);
		}
		at = next;
	}
	const total = parts.reduce((n, p) => n + p.byteLength, 0);
	const head = parts[0] as Uint8Array;
	new DataView(head.buffer).setUint32(4, total - 8, true);
	return new File(parts as BlobPart[], file.name, {
		type: file.type,
		lastModified: file.lastModified,
	});
}
