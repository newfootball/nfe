import { MEDIA_PART_BYTES } from "./media-contract";

export function isOwnerOnlyBucketAcl(value: unknown) {
	const acl = value as {
		Owner?: { ID?: string };
		Grants?: {
			Permission?: string;
			Grantee?: { Type?: string; ID?: string; URI?: string };
		}[];
	} | null;
	if (
		typeof acl?.Owner?.ID !== "string" ||
		!acl.Owner.ID ||
		!Array.isArray(acl.Grants) ||
		acl.Grants.length !== 1
	)
		return false;
	const grant = acl.Grants[0];
	return (
		grant?.Permission === "FULL_CONTROL" &&
		grant.Grantee?.Type === "CanonicalUser" &&
		grant.Grantee.ID === acl.Owner.ID &&
		grant.Grantee.URI === undefined
	);
}

export function acceptsOperationResult(
	asset: {
		state: string;
		leaseUntil: string | null;
		metadataJson: string | null;
	},
	expectedState: string,
	token: string,
	now: number,
) {
	if (
		asset.state !== expectedState ||
		!asset.leaseUntil ||
		Date.parse(asset.leaseUntil) <= now
	)
		return false;
	try {
		return JSON.parse(asset.metadataJson ?? "null")?.operationToken === token;
	} catch {
		return false;
	}
}

export function expectedPartBytes(size: number, number: number) {
	if (
		!Number.isSafeInteger(size) ||
		size < 1 ||
		!Number.isInteger(number) ||
		number < 1 ||
		number > Math.ceil(size / MEDIA_PART_BYTES)
	)
		throw new Error("Invalid part");
	return Math.min(MEDIA_PART_BYTES, size - (number - 1) * MEDIA_PART_BYTES);
}
export function inspectParts(
	size: number,
	parts: { PartNumber?: number; Size?: number; ETag?: string }[],
	complete = false,
) {
	const seen = new Set<number>();
	const result = parts
		.map((p) => {
			if (
				!p.PartNumber ||
				seen.has(p.PartNumber) ||
				!p.ETag ||
				p.Size !== expectedPartBytes(size, p.PartNumber)
			)
				throw new Error("Invalid part");
			seen.add(p.PartNumber);
			return { number: p.PartNumber, bytes: p.Size, etag: p.ETag };
		})
		.sort((a, b) => a.number - b.number);
	if (complete && result.length !== Math.ceil(size / MEDIA_PART_BYTES))
		throw new Error("Incomplete upload");
	return result;
}
export function inspectContent(
	kind: string,
	value: unknown,
	maxDuration: number,
) {
	const p = value as {
		streams?: {
			codec_type?: string;
			codec_name?: string;
			pix_fmt?: string;
			width?: number;
			height?: number;
		}[];
		format?: { format_name?: string; duration?: string };
	};
	if (!Array.isArray(p.streams) || p.streams.length < 1 || p.streams.length > 2)
		throw new Error("Invalid streams");
	const videos = p.streams.filter((s) => s.codec_type === "video"),
		v = videos[0];
	if (
		videos.length !== 1 ||
		!v?.width ||
		!v.height ||
		Math.max(v.width, v.height) > (kind === "video" ? 3840 : 2048) ||
		Math.min(v.width, v.height) > (kind === "video" ? 2160 : 2048)
	)
		throw new Error("Invalid dimensions");
	if (kind === "video") {
		const duration = Number(p.format?.duration);
		if (
			v.codec_name !== "h264" ||
			v.pix_fmt !== "yuv420p" ||
			!p.format?.format_name?.split(",").includes("mp4") ||
			!Number.isFinite(duration) ||
			duration <= 0 ||
			duration > maxDuration ||
			p.streams.some(
				(s) =>
					s.codec_type !== "video" &&
					!(s.codec_type === "audio" && s.codec_name === "aac"),
			)
		)
			throw new Error("Unsupported video");
		return {
			width: v.width,
			height: v.height,
			duration,
			codec: "h264",
			audio: p.streams.some((s) => s.codec_type === "audio"),
		};
	}
	if (
		p.streams.length !== 1 ||
		v.codec_name !== "webp" ||
		p.format?.format_name !== "webp_pipe"
	)
		throw new Error("Unsupported image");
	return { width: v.width, height: v.height, codec: "webp" };
}

// An unattached asset untouched for this long is abandoned: it stops counting toward its
// owner's active assets and the background consumer reclaims it (media-reclaim.server.ts).
export const ABANDONED_AFTER_MS = 24 * 3600_000;

// Media a post names is neither reclaimed nor purged, whatever its state: an imported
// original stays REJECTED beside its delivery and the post lifecycle needs both. An avatar
// never carries a post.
export function namedByPost(asset: { kind: string; postId?: string | null }) {
	return asset.kind !== "avatar" && Boolean(asset.postId);
}

// Whether an asset may be reclaimed. Media a post names never is. An attached avatar only
// once it is no longer its owner's profile image, which the caller looks up.
export function reclaimVerdict(
	asset: {
		state: string;
		kind: string;
		postId: string | null | undefined;
		leaseUntil?: string | null;
		updatedAt: string;
	},
	now: number,
): "free" | "superseded-avatar-only" | "held" {
	if (namedByPost(asset)) return "held";
	if (asset.leaseUntil && Date.parse(asset.leaseUntil) > now) return "held";
	if (
		asset.state !== "CANCELLED" &&
		Date.parse(asset.updatedAt) > now - ABANDONED_AFTER_MS
	)
		return "held";
	if (asset.state !== "ATTACHED") return "free";
	return asset.kind === "avatar" ? "superseded-avatar-only" : "held";
}

// The purge consumer retries a discarded row while it names an upload or a version. An
// interrupted initialization may hold an upload the row never recorded: mark it pending.
const UNRECORDED_UPLOAD = "unrecorded";
export function discardPatch(asset: {
	uploadId?: string | null;
	versionId?: string | null;
}) {
	return {
		state: "CANCELLED",
		leaseUntil: null,
		metadataJson: null,
		...(asset.uploadId || asset.versionId
			? {}
			: { uploadId: UNRECORDED_UPLOAD }),
	};
}

export class MediaRetryError extends Error {
	constructor(readonly reason: "busy" | "limit") {
		super(`Media ${reason}`);
	}
}

// One validation per owner, bounded process-wide, so one account cannot starve others.
export class ValidationSlots {
	private owners = new Set<string>();
	acquire(ownerId: string, limit: number) {
		if (this.owners.has(ownerId) || this.owners.size >= limit) return null;
		this.owners.add(ownerId);
		let held = true;
		return () => {
			if (held) this.owners.delete(ownerId);
			held = false;
		};
	}
	get active() {
		return this.owners.size;
	}
}

export function withinDailyQuota(
	recent: { byteSize?: unknown }[],
	nextBytes: number,
	limits: { uploads: number; bytes: number },
) {
	if (recent.length + 1 > limits.uploads) return false;
	let bytes = nextBytes;
	for (const row of recent) {
		const size = row.byteSize;
		if (typeof size !== "number" || !Number.isSafeInteger(size) || size < 0)
			return false;
		bytes += size;
	}
	return bytes <= limits.bytes;
}

type UploadIdentity = { byteSize: number; sha256: string };
// A sanitized video is stored under its own size and hash; the client upload keeps its identity.
export function readyPatch(
	upload: UploadIdentity,
	stored: UploadIdentity & { versionId: string; metadata: object },
) {
	const replaced =
		stored.byteSize !== upload.byteSize || stored.sha256 !== upload.sha256;
	return {
		state: "READY",
		versionId: stored.versionId,
		byteSize: stored.byteSize,
		sha256: stored.sha256,
		metadataJson: JSON.stringify(
			replaced
				? {
						...stored.metadata,
						upload: { byteSize: upload.byteSize, sha256: upload.sha256 },
					}
				: stored.metadata,
		),
		leaseUntil: null,
	};
}
export function uploadIdentity(a: Record<string, unknown>): UploadIdentity {
	try {
		const upload = JSON.parse(String(a.metadataJson ?? "null"))?.upload;
		if (
			Number.isSafeInteger(upload?.byteSize) &&
			/^[a-f0-9]{64}$/.test(upload?.sha256)
		)
			return { byteSize: upload.byteSize, sha256: upload.sha256 };
	} catch {}
	return { byteSize: a.byteSize as number, sha256: a.sha256 as string };
}
