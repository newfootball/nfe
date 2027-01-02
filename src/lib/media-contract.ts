import { z } from "zod/mini";
import { FeedIdSchema } from "./input";

export const AssetIdSchema = FeedIdSchema;
export const RequestIdSchema = z.uuid();
const AssetKindSchema = z.enum(["video", "thumbnail", "avatar", "message"]);
const AssetStateSchema = z.enum([
	"ALLOCATED",
	"UPLOADING",
	"FINALIZING",
	"READY",
	"ATTACHED",
	"CANCELLED",
	"REJECTED",
]);
export const AllocateAssetSchema = z.strictObject({
	// Stable across retries. A different file must use a new requestId.
	requestId: RequestIdSchema,
	kind: AssetKindSchema,
	byteSize: z.int().check(z.positive(), z.lte(512 * 1024 * 1024)),
	sha256: z.string().check(z.regex(/^[a-f0-9]{64}$/)),
	mimetype: z.enum(["video/mp4", "image/webp"]),
});
export const AssetRequestSchema = z.strictObject({ assetId: AssetIdSchema });
export const PartRequestSchema = z.extend(AssetRequestSchema, {
	partNumber: z.int().check(z.gte(1), z.lte(103)),
});
export const PostMediaRequestSchema = z.strictObject({
	postId: FeedIdSchema,
	kind: z.enum(["video", "thumbnail"]),
});
export const PublishPostSchema = z.strictObject({
	requestId: RequestIdSchema,
	title: z.string().check(z.trim(), z.minLength(1), z.maxLength(200)),
	description: z.string().check(z.trim(), z.maxLength(10_000)),
	videoId: AssetIdSchema,
	thumbnailId: AssetIdSchema,
	match: z.optional(
		z.nullable(
			z.strictObject({
				opponent: z.string().check(z.trim(), z.minLength(1), z.maxLength(64)),
				scoreFor: z.int().check(z.gte(0), z.lte(99)),
				scoreAgainst: z.int().check(z.gte(0), z.lte(99)),
				minute: z.nullable(z.int().check(z.gte(0), z.lte(130))),
			}),
		),
	),
});
export const MEDIA_PART_BYTES = 5 * 1024 * 1024;
export type AssetKind = z.infer<typeof AssetKindSchema>;
type AssetState = z.infer<typeof AssetStateSchema>;
export type AllocateAsset = z.infer<typeof AllocateAssetSchema>;
export type PublishPost = z.infer<typeof PublishPostSchema>;
export type AssetRequest = z.infer<typeof AssetRequestSchema>;
export type PartRequest = z.infer<typeof PartRequestSchema>;
export type UploadAsset = {
	id: string;
	kind: AssetKind;
	state: AssetState;
	byteSize: number;
	sha256: string;
	partBytes: number;
	parts: { number: number; bytes: number; etag: string }[];
};
export type MediaResult<T> =
	| { ok: true; value: T }
	| {
			ok: false;
			error:
				| "unauthorized"
				| "forbidden"
				| "invalid"
				| "origin"
				| "unavailable"
				| "conflict"
				| "busy"
				| "limit";
	  };
// Public descriptors contain no storage location and never expire.
export const mediaPath = (assetId: string) =>
	`/media/${AssetIdSchema.parse(assetId)}`;
export function canonicalImage(value: string | null) {
	return value === "/logo.svg" ||
		(value !== null &&
			value.startsWith("/media/") &&
			AssetIdSchema.safeParse(value.slice(7)).success)
		? value
		: null;
}
export const postMediaPath = (postId: string, kind: "video" | "thumbnail") =>
	`/post-media/${encodeURIComponent(postId)}/${kind}`;

// Fixed widths keep the number of server-side variants per object bounded.
export const ImageWidthSchema = z.literal([96, 240, 360, 640, 1080]);
export type ImageWidth = z.infer<typeof ImageWidthSchema>;
const resizable = /^\/(?:media\/[\w-]+|post-media\/[\w%-]+\/thumbnail)$/;
// Display only: stored images and shared previews keep the canonical path.
export const sizedImage = (src: string, width: ImageWidth) =>
	resizable.test(src) ? `${src}?w=${width}` : src;
export const posterPath = (postId: string) =>
	sizedImage(postMediaPath(postId, "thumbnail"), 1080);
