import "@tanstack/react-start/server-only";
import { signedMedia, signedPostMedia } from "./media.server";
import {
	AssetIdSchema,
	type ImageWidth,
	ImageWidthSchema,
	PostMediaRequestSchema,
} from "./media-contract";
import { imageVariant } from "./media-variant.server";

const headers = {
	"Cache-Control": "private, no-store",
	Vary: "Cookie",
	"Referrer-Policy": "no-referrer",
	"X-Content-Type-Options": "nosniff",
};
const coverHeaders = {
	"Cache-Control": "private, max-age=600",
	"Referrer-Policy": "no-referrer",
	"X-Content-Type-Options": "nosniff",
};
function requestedWidth(request?: Request) {
	const value = request && new URL(request.url).searchParams.get("w");
	return value ? ImageWidthSchema.parse(Number(value)) : undefined;
}
export async function assetResponse(id: string, request?: Request) {
	try {
		const width = requestedWidth(request);
		const media = await signedMedia(AssetIdSchema.parse(id));
		// A private message image never enters a browser cache: no resized copy.
		if (
			width &&
			media.kind !== "message" &&
			media.mimetype.startsWith("image/")
		)
			return await coverResponse(media, request, width, { Vary: "Cookie" });
		return new Response(null, {
			status: 307,
			headers: { ...headers, Location: media.url },
		});
	} catch {
		return new Response(null, { status: 404, headers });
	}
}
async function coverResponse(
	media: { url: string; mimetype: string; version: string },
	request?: Request,
	width?: ImageWidth,
	extra?: Record<string, string>,
) {
	const etag = width ? `"${media.version}-${width}"` : `"${media.version}"`;
	const cached = { ...coverHeaders, ...extra, ETag: etag };
	if (request?.headers.get("if-none-match") === etag)
		return new Response(null, { status: 304, headers: cached });
	if (width) {
		const bytes = await imageVariant(media, width);
		return new Response(bytes, {
			headers: {
				...cached,
				"Content-Type": media.mimetype,
				"Content-Length": String(bytes.byteLength),
			},
		});
	}
	const upstream = await fetch(media.url, {
		signal: AbortSignal.timeout(15_000),
	});
	if (!upstream.ok || !upstream.body) throw new Error("unavailable");
	const length = upstream.headers.get("content-length");
	return new Response(upstream.body, {
		headers: {
			...cached,
			"Content-Type": media.mimetype,
			...(length ? { "Content-Length": length } : {}),
		},
	});
}
export async function postMediaResponse(
	id: string,
	kind: string,
	request?: Request,
) {
	try {
		const input = PostMediaRequestSchema.parse({ postId: id, kind });
		const width = kind === "thumbnail" ? requestedWidth(request) : undefined;
		const media = await signedPostMedia(input.postId, input.kind);
		if (input.kind === "thumbnail")
			return await coverResponse(media, request, width);
		return new Response(null, {
			status: 307,
			headers: { ...headers, Location: media.url },
		});
	} catch {
		return new Response(null, { status: 404, headers });
	}
}
