import {
	fenceAccounts,
	requireActiveAccount,
} from "./account-lifecycle-anchor.server";
import "@tanstack/react-start/server-only";
import {
	CompleteMultipartUploadCommand,
	CreateMultipartUploadCommand,
	HeadObjectCommand,
	ListMultipartUploadsCommand,
	ListObjectVersionsCommand,
	ListPartsCommand,
	UploadPartCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { type Models, Query } from "node-appwrite";
import { AuthFailure, isAppwrite } from "./auth-context.server";
import {
	type AllocateAsset,
	AllocateAssetSchema,
	type AssetRequest,
	type PartRequest,
} from "./media-contract";
import {
	activeAssetQueries,
	assertOwner,
	assetTable,
	claim,
	databaseId,
	fencedPatch,
	leased,
	maybeRow,
	mediaDB,
	mediaSelf,
	ownAsset,
	patch,
	privateACL,
	row,
	transaction,
	uploadDTO,
} from "./media-db.server";
import {
	expectedPartBytes,
	inspectParts,
	MediaRetryError,
	readyPatch,
	uploadIdentity,
	ValidationSlots,
	withinDailyQuota,
} from "./media-policy";
import { purgeQuietly } from "./media-purge.server";
import {
	discardSupersededVersions,
	MediaContentError,
	objectRef,
	storage,
	storageConfig,
	validateVersion,
} from "./media-storage.server";

async function parts(a: Models.DefaultRow) {
	const { s3 } = storage();
	try {
		const r = await s3.send(
			new ListPartsCommand({
				...objectRef(a),
				UploadId: a.uploadId,
				MaxParts: 104,
			}),
		);
		if (r.IsTruncated) throw new AuthFailure("invalid");
		return inspectParts(a.byteSize, r.Parts ?? []);
	} finally {
		s3.destroy();
	}
}
function initialize(a: Models.DefaultRow, ownerId: string) {
	return leased(
		a.$id,
		ownerId,
		"INITIALIZING",
		["ALLOCATED", "INITIALIZING"],
		({ token }) => initiate(a, ownerId, token),
	);
}
async function initiate(a: Models.DefaultRow, ownerId: string, token: string) {
	const { s3 } = storage();
	try {
		// Recover an initiation whose response/DB write was lost, by this random key only.
		const previous = await s3.send(
			new ListMultipartUploadsCommand({
				Bucket: a.bucket,
				Prefix: a.objectKey,
				MaxUploads: 10,
			}),
		);
		await requireActiveAccount(ownerId);
		if (previous.IsTruncated) throw new AuthFailure("invalid");
		const found = (previous.Uploads ?? []).filter((u) => u.Key === a.objectKey);
		if (found.length > 1) throw new AuthFailure("invalid");
		const uploadId =
			found[0]?.UploadId ??
			(
				await s3.send(
					new CreateMultipartUploadCommand({
						...objectRef(a),
						ContentType: a.mimetype,
						CacheControl: "private, no-store",
					}),
				)
			).UploadId;
		await requireActiveAccount(ownerId);
		if (!uploadId) throw new AuthFailure("unavailable");
		return await fencedPatch(a.$id, ownerId, "INITIALIZING", token, {
			metadataJson: null,
			uploadId,
			state: "UPLOADING",
			leaseUntil: null,
		});
	} finally {
		s3.destroy();
	}
}
export async function allocate(input: AllocateAsset) {
	const v = AllocateAssetSchema.parse(input),
		{ ownerId } = await mediaSelf(),
		config = storageConfig();
	if (
		v.mimetype !== (v.kind === "video" ? "video/mp4" : "image/webp") ||
		v.byteSize >
			(v.kind === "video"
				? config.START_MEDIA_MAX_VIDEO_BYTES
				: config.START_MEDIA_MAX_IMAGE_BYTES)
	)
		throw new AuthFailure("invalid");
	const db = mediaDB(true);
	let a = await maybeRow(db, assetTable, v.requestId);
	if (!a) {
		const active = await db.listRows({
			databaseId: databaseId(),
			tableId: assetTable,
			queries: activeAssetQueries(ownerId),
			total: false,
		});
		if (active.rows.length >= 20) throw new MediaRetryError("limit");
		// Rolling 24h window over every allocation, cancelled and rejected included.
		const recent = await db.listRows({
			databaseId: databaseId(),
			tableId: assetTable,
			queries: [
				Query.equal("ownerId", ownerId),
				Query.greaterThan(
					"createdAt",
					new Date(Date.now() - 86_400_000).toISOString(),
				),
				Query.select(["$id", "byteSize"]),
				Query.limit(config.START_MEDIA_DAILY_UPLOADS),
			],
			total: false,
		});
		if (
			!withinDailyQuota(
				recent.rows.map((r) => ({ byteSize: r.byteSize })),
				v.byteSize,
				{
					uploads: config.START_MEDIA_DAILY_UPLOADS,
					bytes: config.START_MEDIA_DAILY_BYTES,
				},
			)
		)
			throw new MediaRetryError("limit");
		const now = new Date().toISOString();
		try {
			a = await transaction(async (_db, tx) => {
				await fenceAccounts(tx, [ownerId]);
				return db.createRow<Models.DefaultRow>({
					databaseId: databaseId(),
					tableId: assetTable,
					rowId: v.requestId,
					permissions: privateACL(ownerId),
					transactionId: tx,
					data: {
						ownerId,
						kind: v.kind,
						state: "ALLOCATED",
						provider: "B2",
						bucket: config.B2_BUCKET_NAME,
						objectKey: `${config.START_MEDIA_PREFIX}${crypto.randomUUID()}/${v.requestId}`,
						byteSize: v.byteSize,
						sha256: v.sha256,
						mimetype: v.mimetype,
						createdAt: now,
						updatedAt: now,
					},
				});
			});
		} catch (e) {
			// A replayed request may find its allocation already committed.
			if (!isAppwrite(e, 409) && !(e instanceof MediaRetryError)) throw e;
			a = await maybeRow(db, assetTable, v.requestId);
			if (!a) throw e;
		}
	}
	if (!a) throw new AuthFailure("unavailable");
	assertOwner(a, ownerId);
	const upload = uploadIdentity(a);
	if (
		upload.sha256 !== v.sha256 ||
		upload.byteSize !== v.byteSize ||
		a.kind !== v.kind ||
		a.mimetype !== v.mimetype
	)
		throw new AuthFailure("invalid");
	if (["ALLOCATED", "INITIALIZING"].includes(a.state))
		a = await initialize(a, ownerId);
	return uploadDTO(a, a.state === "UPLOADING" ? await parts(a) : []);
}
export async function resume(input: AssetRequest) {
	const { ownerId } = await mediaSelf();
	let a = await ownAsset(input.assetId, ownerId);
	if (["ALLOCATED", "INITIALIZING"].includes(a.state))
		a = await initialize(a, ownerId);
	return uploadDTO(a, a.state === "UPLOADING" ? await parts(a) : []);
}
export async function signPart(input: PartRequest) {
	const { ownerId } = await mediaSelf(),
		a = await ownAsset(input.assetId, ownerId);
	if (a.state !== "UPLOADING" || !a.uploadId)
		throw new AuthFailure("forbidden");
	expectedPartBytes(a.byteSize, input.partNumber);
	const { s3 } = storage();
	try {
		const url = await getSignedUrl(
			s3,
			new UploadPartCommand({
				...objectRef(a),
				UploadId: a.uploadId,
				PartNumber: input.partNumber,
				ContentLength: expectedPartBytes(a.byteSize, input.partNumber),
			}),
			{ expiresIn: 120, signableHeaders: new Set(["content-length"]) },
		);
		await requireActiveAccount(ownerId);
		return { url };
	} finally {
		s3.destroy();
	}
}
const validationSlots = new ValidationSlots();
export async function finalize(input: AssetRequest) {
	const { ownerId } = await mediaSelf();
	const a = await ownAsset(input.assetId, ownerId);
	if (["READY", "ATTACHED"].includes(a.state)) return uploadDTO(a);
	const release = validationSlots.acquire(
		ownerId,
		storageConfig().START_MEDIA_VALIDATION_CONCURRENCY,
	);
	if (!release) throw new MediaRetryError("busy");
	try {
		return await finalizeClaimed(a, ownerId);
	} finally {
		release();
	}
}
async function finalizeClaimed(asset: Models.DefaultRow, ownerId: string) {
	let a = asset;
	const claimed = await claim(a.$id, ownerId, "FINALIZING", [
		"UPLOADING",
		"FINALIZING",
	]);
	a = claimed.asset;
	const { token } = claimed;
	const { s3 } = storage();
	let versionId: string | undefined = a.versionId ?? undefined;
	try {
		if (!versionId) {
			const versions = await s3.send(
				new ListObjectVersionsCommand({
					...{ Bucket: a.bucket, Prefix: a.objectKey },
					MaxKeys: 10,
				}),
			);
			await requireActiveAccount(ownerId);
			const existing = (versions.Versions ?? []).filter(
				(v) => v.Key === a.objectKey,
			);
			if (versions.IsTruncated || existing.length > 1)
				throw new AuthFailure("invalid");
			versionId = existing[0]?.VersionId;
			if (!versionId) {
				const uploaded = inspectParts(
					a.byteSize,
					(await parts(a)).map((p) => ({
						PartNumber: p.number,
						Size: p.bytes,
						ETag: p.etag,
					})),
					true,
				);
				await requireActiveAccount(ownerId);
				const completed = await s3.send(
					new CompleteMultipartUploadCommand({
						...objectRef(a),
						UploadId: a.uploadId,
						MultipartUpload: {
							Parts: uploaded.map((p) => ({
								PartNumber: p.number,
								ETag: p.etag,
							})),
						},
					}),
				);
				await requireActiveAccount(ownerId);
				versionId = completed.VersionId;
			}
			if (!versionId) throw new AuthFailure("invalid");
			a = await fencedPatch(a.$id, ownerId, "FINALIZING", token, { versionId });
		}
		const head = await s3.send(
			new HeadObjectCommand({ ...objectRef(a), VersionId: versionId }),
		);
		if (
			head.VersionId !== versionId ||
			head.ContentLength !== a.byteSize ||
			head.ContentType !== a.mimetype
		)
			throw new AuthFailure("invalid");
		const validated = await validateVersion({
			bucket: a.bucket,
			objectKey: a.objectKey,
			versionId,
			byteSize: a.byteSize,
			sha256: a.sha256,
			kind: a.kind,
			mimetype: a.mimetype,
		});
		const ready = await fencedPatch(
			a.$id,
			ownerId,
			"FINALIZING",
			token,
			readyPatch({ byteSize: a.byteSize, sha256: a.sha256 }, validated),
		);
		if (validated.versionId !== versionId)
			// The unsanitized upload is never signed; dropping it now is best effort.
			await discardSupersededVersions(
				objectRef(ready),
				validated.versionId,
			).catch(() => {});
		return uploadDTO(ready);
	} catch (e) {
		// A transient failure is replayable; rejected content is purged from storage.
		const rejected =
			(e instanceof AuthFailure && e.reason === "invalid") ||
			e instanceof MediaContentError;
		let released: Models.DefaultRow | undefined;
		try {
			released = await fencedPatch(a.$id, ownerId, "FINALIZING", token, {
				leaseUntil: null,
				...(rejected ? { state: "REJECTED" } : {}),
			});
		} catch {} // A superseding claim/recovery owns the row; stale workers cannot clear its lease.
		if (released?.state === "REJECTED") await purgeQuietly(released.$id);
		throw e;
	} finally {
		s3.destroy();
	}
}
export async function cancel(input: AssetRequest) {
	const { ownerId } = await mediaSelf();
	const a = await transaction(async (db, tx) => {
		const current = await row(db, assetTable, input.assetId, tx);
		assertOwner(current, ownerId);
		if (
			!["ALLOCATED", "UPLOADING", "READY", "REJECTED", "CANCELLED"].includes(
				current.state,
			)
		)
			throw new AuthFailure("forbidden");
		await patch(
			db,
			current.$id,
			{ state: "CANCELLED", leaseUntil: null, metadataJson: null },
			tx,
		);
		return current;
	});
	// Storage is freed now; the background consumer retries a failed purge.
	await purgeQuietly(a.$id);
	return { cancelled: true as const };
}
