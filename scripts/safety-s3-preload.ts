// Synthetic proof process only: replace the B2 object boundary with a local
// versioned store the spec can inspect. Appwrite guards run unchanged.
import { mock } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import * as real from "@aws-sdk/client-s3";

const store = process.env.NFE_SAFETY_S3_STORE;
if (process.env.NFE_SAFETY_SYNTHETIC !== "1" || !store)
	throw new Error("Dedicated synthetic S3 opt-in required");

export type StoredVersion = { key: string; versionId: string; body: string };
const load = (): StoredVersion[] =>
	existsSync(store) ? JSON.parse(readFileSync(store, "utf8")) : [];
const save = (versions: StoredVersion[]) =>
	writeFileSync(store, JSON.stringify(versions), { mode: 0o600 });

class SyntheticS3 {
	async send(command: unknown) {
		const versions = load();
		if (command instanceof real.PutObjectCommand) {
			const { Key, Body } = command.input;
			const versionId = crypto.randomUUID();
			versions.push({ key: String(Key), versionId, body: String(Body) });
			save(versions);
			return { VersionId: versionId };
		}
		if (command instanceof real.ListObjectVersionsCommand) {
			const prefix = command.input.Prefix ?? "";
			return {
				Versions: versions
					.filter((v) => v.key.startsWith(prefix))
					.map((v) => ({ Key: v.key, VersionId: v.versionId })),
				DeleteMarkers: [],
			};
		}
		if (command instanceof real.ListMultipartUploadsCommand)
			return { Uploads: [] };
		if (command instanceof real.DeleteObjectCommand) {
			const { Key, VersionId } = command.input;
			save(versions.filter((v) => v.key !== Key || v.versionId !== VersionId));
			return {};
		}
		throw new Error("Unsupported synthetic S3 command");
	}
	destroy() {}
}

mock.module("@aws-sdk/client-s3", () => ({ ...real, S3Client: SyntheticS3 }));
// Signed reads point nowhere: the spec checks the redirect, never follows it.
mock.module("@aws-sdk/s3-request-presigner", () => ({
	getSignedUrl: async (_: unknown, command: { input: { Key?: string } }) =>
		`https://objects.example.test/${command.input.Key}`,
}));
