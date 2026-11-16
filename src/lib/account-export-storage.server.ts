import "@tanstack/react-start/server-only";
import {
	DeleteObjectCommand,
	GetObjectCommand,
	ListObjectVersionsCommand,
	PutObjectCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import {
	EXPORT_DOWNLOAD_TTL_SECONDS,
	EXPORT_ID_PATTERN,
} from "./account-export-contract";
import { storage } from "./media-storage.server";

// One deterministic key per export row: every version ever written under it
// can be found and erased again, even after an interrupted run.
export function exportObjectKey(prefix: string, id: string) {
	if (!EXPORT_ID_PATTERN.test(id)) throw new Error("Invalid export id");
	return `${prefix}exports/${id}.json`;
}

export async function putExportObject(id: string, body: string) {
	const { s3, config } = storage();
	try {
		const key = exportObjectKey(config.START_MEDIA_PREFIX, id);
		const result = await s3.send(
			new PutObjectCommand({
				Bucket: config.B2_BUCKET_NAME,
				Key: key,
				Body: body,
				ContentType: "application/json",
				CacheControl: "private, no-store",
			}),
		);
		if (!result.VersionId) throw new Error("Unversioned export object");
		return { objectKey: key, versionId: result.VersionId };
	} finally {
		s3.destroy();
	}
}

export async function deleteExportObjects(id: string) {
	const { s3, config } = storage();
	try {
		const key = exportObjectKey(config.START_MEDIA_PREFIX, id);
		for (let round = 0; round < 10; round++) {
			const found = await s3.send(
				new ListObjectVersionsCommand({
					Bucket: config.B2_BUCKET_NAME,
					Prefix: key,
					MaxKeys: 100,
				}),
			);
			const versions = [
				...(found.Versions ?? []),
				...(found.DeleteMarkers ?? []),
			].filter((v) => v.Key === key && v.VersionId);
			if (versions.length === 0) return;
			for (const version of versions)
				await s3.send(
					new DeleteObjectCommand({
						Bucket: config.B2_BUCKET_NAME,
						Key: key,
						VersionId: version.VersionId,
					}),
				);
		}
		throw new Error("Export object versions remain");
	} finally {
		s3.destroy();
	}
}

export async function signExportDownload(
	id: string,
	versionId: string,
	filename: string,
) {
	const { s3, config } = storage();
	try {
		return await getSignedUrl(
			s3,
			new GetObjectCommand({
				Bucket: config.B2_BUCKET_NAME,
				Key: exportObjectKey(config.START_MEDIA_PREFIX, id),
				VersionId: versionId,
				ResponseCacheControl: "private, no-store",
				ResponseContentType: "application/json",
				ResponseContentDisposition: `attachment; filename="${filename}"`,
			}),
			{ expiresIn: EXPORT_DOWNLOAD_TTL_SECONDS },
		);
	} finally {
		s3.destroy();
	}
}
