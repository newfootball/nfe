const ascii = (v: string) => new TextEncoder().encode(v);
const concat = (parts: Uint8Array[]) => {
	const out = new Uint8Array(parts.reduce((n, p) => n + p.byteLength, 0));
	let at = 0;
	for (const p of parts) {
		out.set(p, at);
		at += p.byteLength;
	}
	return out;
};
const u32 = (v: number, little = false) => {
	const out = new Uint8Array(4);
	new DataView(out.buffer).setUint32(0, v, little);
	return out;
};
const box = (type: string, ...children: Uint8Array[]) => {
	const body = concat(children);
	return concat([u32(8 + body.byteLength), ascii(type), body]);
};
const full = (type: string, ...children: Uint8Array[]) =>
	box(type, new Uint8Array(4), ...children);

export const PHONE_LOCATION = "+48.8566+002.3522+035.000/";
export const PHONE_SAMPLES = new Uint8Array(64).map((_, i) => (i * 7) & 0xff);

const track = (handler: string) =>
	box(
		"trak",
		full("tkhd", new Uint8Array(80)),
		box(
			"mdia",
			full("mdhd", new Uint8Array(20)),
			full("hdlr", new Uint8Array(4), ascii(handler), new Uint8Array(13)),
			box("minf", full("stbl")),
		),
	);

// iPhone layout: QuickTime `mdta` keys and an item list under moov/meta, plus a `udta` with ©xyz.
export function iphoneMp4() {
	const key = ascii("com.apple.quicktime.location.ISO6709");
	const keys = full(
		"keys",
		u32(1),
		u32(8 + key.byteLength),
		ascii("mdta"),
		key,
	);
	const value = concat([u32(1), u32(0), ascii(PHONE_LOCATION)]);
	const ilst = box("ilst", box("\u0000\u0000\u0000\u0001", box("data", value)));
	return new File(
		[
			box("ftyp", ascii("qt  "), u32(0), ascii("qt  ")),
			box("wide"),
			box("mdat", PHONE_SAMPLES),
			box(
				"moov",
				full("mvhd", new Uint8Array(96)),
				track("vide"),
				track("soun"),
				box(
					"meta",
					full("hdlr", ascii("mhlrmdta"), new Uint8Array(13)),
					keys,
					ilst,
				),
				box(
					"udta",
					box("©xyz", u32(PHONE_LOCATION.length << 16), ascii(PHONE_LOCATION)),
				),
			),
		] as BlobPart[],
		"IMG_0001.mp4",
		{ type: "video/mp4" },
	);
}

// Android (MediaRecorder) layout: ©xyz in moov/udta, written next to the track metadata.
export function androidMp4() {
	return new File(
		[
			box("ftyp", ascii("mp42"), u32(0), ascii("isommp42")),
			box(
				"moov",
				full("mvhd", new Uint8Array(96)),
				box(
					"udta",
					box("©xyz", u32(PHONE_LOCATION.length << 16), ascii(PHONE_LOCATION)),
				),
				track("vide"),
			),
			box("mdat", PHONE_SAMPLES),
		] as BlobPart[],
		"VID_20261116.mp4",
		{ type: "video/mp4" },
	);
}

const chunk = (type: string, body: Uint8Array) =>
	concat([
		ascii(type),
		u32(body.byteLength, true),
		body,
		new Uint8Array(body.byteLength % 2),
	]);

// Exif APP1 payload with a GPS IFD pointer (tag 0x8825) and GPS latitude/longitude refs.
const exifGps = concat([
	ascii("Exif\u0000\u0000MM\u0000*"),
	u32(8),
	new Uint8Array([0, 1, 0x88, 0x25, 0, 4, 0, 0, 0, 1]),
	u32(26),
	u32(0),
	new Uint8Array([0, 2, 0, 1, 0, 2, 0, 0, 0, 2]),
	ascii("N\u0000\u0000\u0000"),
	new Uint8Array([0, 3, 0, 2, 0, 0, 0, 2]),
	ascii("E\u0000\u0000\u0000"),
	u32(0),
	ascii("GPS 48.8566 2.3522"),
]);
export const WEBP_IMAGE = chunk(
	"VP8 ",
	new Uint8Array(31).map((_, i) => i),
);

// Extended WebP as exported by phone galleries: VP8X with the EXIF and XMP flags set.
export function phoneWebp() {
	const vp8x = new Uint8Array(10);
	vp8x[0] = 0x08 | 0x04;
	const body = concat([
		ascii("WEBP"),
		chunk("VP8X", vp8x),
		WEBP_IMAGE,
		chunk("EXIF", exifGps),
		chunk("XMP ", ascii("<x:xmpmeta>exif:GPSLatitude 48.8566</x:xmpmeta>")),
	]);
	return new File(
		[concat([ascii("RIFF"), u32(body.byteLength, true), body])] as BlobPart[],
		"PXL_20261116.webp",
		{ type: "image/webp" },
	);
}
