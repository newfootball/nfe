import "@tanstack/react-start/server-only";
import {
	AbortMultipartUploadCommand,
	DeleteObjectCommand,
	ListMultipartUploadsCommand,
	ListObjectVersionsCommand,
	type S3Client,
} from "@aws-sdk/client-s3";
import { type Models, Query, type TablesDB } from "node-appwrite";
import { AuthFailure } from "./auth-context.server";
import { mediaPath } from "./media-contract";
import {
	assetTable,
	databaseId,
	type MediaIO,
	mediaDB,
	patch,
	row,
	transactionWith,
} from "./media-db.server";
import { namedByPost } from "./media-policy";
import { objectRef, storage } from "./media-storage.server";

const discarded = ["CANCELLED", "REJECTED"];
async function referenced(db: TablesDB, a: Models.DefaultRow) {
	const media = await db.listRows({
		databaseId: databaseId(),
		tableId: "media",
		queries: [
			Query.equal("bucket", String(a.bucket)),
			Query.equal("objectKey", String(a.objectKey)),
			Query.limit(1),
		],
		total: false,
	});
	const profiles = await db.listRows({
		databaseId: databaseId(),
		tableId: "profiles",
		queries: [Query.equal("image", mediaPath(a.$id)), Query.limit(1)],
		total: false,
	});
	return media.rows.length > 0 || profiles.rows.length > 0;
}
type ObjectRef = { Bucket: string; Key: string };
// Every pending multipart upload, version and delete marker stored under exactly this key.
export async function listKey(s3: S3Client, ref: ObjectRef) {
	const uploads = await s3.send(
		new ListMultipartUploadsCommand({
			Bucket: ref.Bucket,
			Prefix: ref.Key,
			MaxUploads: 100,
		}),
	);
	const versions = await s3.send(
		new ListObjectVersionsCommand({
			Bucket: ref.Bucket,
			Prefix: ref.Key,
			MaxKeys: 100,
		}),
	);
	if (uploads.IsTruncated || versions.IsTruncated)
		throw new AuthFailure("invalid");
	const ids = (values: (string | undefined)[]) =>
		values.filter((value): value is string => Boolean(value));
	return {
		uploads: ids(
			(uploads.Uploads ?? [])
				.filter((u) => u.Key === ref.Key)
				.map((u) => u.UploadId),
		),
		versions: ids(
			[...(versions.Versions ?? []), ...(versions.DeleteMarkers ?? [])]
				.filter((v) => v.Key === ref.Key)
				.map((v) => v.VersionId),
		),
	};
}
export async function deleteListed(
	s3: S3Client,
	ref: ObjectRef,
	listed: Awaited<ReturnType<typeof listKey>>,
) {
	for (const UploadId of listed.uploads)
		try {
			await s3.send(new AbortMultipartUploadCommand({ ...ref, UploadId }));
		} catch (e) {
			if ((e as { name?: string }).name !== "NoSuchUpload") throw e;
		}
	for (const VersionId of listed.versions)
		await s3.send(new DeleteObjectCommand({ ...ref, VersionId }));
}
async function purgeKey(ref: ObjectRef) {
	const { s3 } = storage();
	try {
		await deleteListed(s3, ref, await listKey(s3, ref));
	} finally {
		s3.destroy();
	}
}
// The database and storage a purge runs against; tests inject both.
export type PurgeIO = Pick<MediaIO, "db" | "pause"> & {
	objectRef: (a: Models.DefaultRow) => ObjectRef;
	purgeKey: (ref: ObjectRef) => Promise<void>;
};
const liveIO = (): PurgeIO => ({
	db: mediaDB(true),
	pause: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
	objectRef,
	purgeKey,
});
// Deletes every version, delete marker and pending multipart upload of a discarded asset
// key. Media a post names is refused before storage is touched, like the reclaimer holds it.
export async function purgeDiscardedWith(io: PurgeIO, id: string) {
	const a = await row(io.db, assetTable, id);
	if (
		!discarded.includes(a.state) ||
		namedByPost({ kind: a.kind, postId: a.postId })
	)
		throw new AuthFailure("forbidden");
	const ref = io.objectRef(a);
	if (await referenced(io.db, a)) throw new AuthFailure("forbidden");
	await io.purgeKey(ref);
	await transactionWith(io, async (db, tx) => {
		const current = await row(db, assetTable, id, tx);
		if (!discarded.includes(current.state)) throw new AuthFailure("forbidden");
		await patch(db, id, { uploadId: null, versionId: null }, tx);
	});
}
export async function purgeQuietly(id: string) {
	try {
		await purgeDiscardedWith(liveIO(), id);
		return true;
	} catch {
		return false;
	}
}
// The purge queue: discarded rows that still name an upload or a version, oldest first.
// A row that carries a post is never queued: the purge would refuse it on every run.
export function purgeQueries(limit: number, now: number) {
	return [
		Query.equal("state", discarded),
		Query.isNull("postId"),
		Query.or([Query.isNotNull("versionId"), Query.isNotNull("uploadId")]),
		Query.lessThan("updatedAt", new Date(now - 60_000).toISOString()),
		Query.orderAsc("updatedAt"),
		Query.limit(limit),
	];
}
export async function consumeMediaPurges(limit: number) {
	const db = mediaDB(true);
	const pending = await db.listRows({
		databaseId: databaseId(),
		tableId: assetTable,
		queries: purgeQueries(limit, Date.now()),
		total: false,
	});
	let purged = 0,
		failed = 0;
	for (const a of pending.rows) {
		if (await purgeQuietly(a.$id)) purged++;
		else {
			failed++;
			// Rotate a failing row behind the rest of the queue.
			await patch(db, a.$id, {}).catch(() => {});
		}
	}
	return { examined: pending.rows.length, purged, failed };
}
