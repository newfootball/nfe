import "@tanstack/react-start/server-only";
import { signedMedia, signedPostMedia } from "./media.server";
import { AssetIdSchema, PostMediaRequestSchema } from "./media-contract";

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
export async function assetResponse(id: string) {
	try {
		const media = await signedMedia(AssetIdSchema.parse(id));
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
) {
	const etag = `"${media.version}"`;
	const cached = { ...coverHeaders, ETag: etag };
	if (request?.headers.get("if-none-match") === etag)
		return new Response(null, { status: 304, headers: cached });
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
		const media = await signedPostMedia(input.postId, input.kind);
		if (input.kind === "thumbnail") return await coverResponse(media, request);
		return new Response(null, {
			status: 307,
			headers: { ...headers, Location: media.url },
		});
	} catch {
		return new Response(null, { status: 404, headers });
	}
}
