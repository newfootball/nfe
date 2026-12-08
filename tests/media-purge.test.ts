import { beforeAll, expect, mock, test } from "bun:test";
import type { S3Client } from "@aws-sdk/client-s3";
import { Store } from "./transaction-store";

mock.module("@tanstack/react-start/server-only", () => ({}));
const { AuthFailure } = await import("../src/lib/auth-context.server");
const { deleteListed, listKey, purgeDiscardedWith, purgeQueries } =
	await import("../src/lib/media-purge.server");
type PurgeIO = import("../src/lib/media-purge.server").PurgeIO;

beforeAll(() => {
	process.env.START_APPWRITE_DATABASE ??= "db";
});

const ref = { Bucket: "bucket", Key: "prefix/asset" };
type Sent = { name: string; input: Record<string, unknown> };

// Answers each command by its name and records what was sent.
function fakeS3(reply: (sent: Sent) => unknown = () => ({})) {
	const sent: Sent[] = [];
	const s3 = {
		send: async (command: { constructor: { name: string }; input: object }) => {
			const call = {
				name: command.constructor.name,
				input: command.input as Record<string, unknown>,
			};
			sent.push(call);
			return reply(call);
		},
	} as unknown as S3Client;
	return { s3, sent };
}

test("a key listing keeps only that key's uploads, versions and delete markers", async () => {
	const { s3, sent } = fakeS3(({ name }) =>
		name === "ListMultipartUploadsCommand"
			? {
					Uploads: [
						{ Key: ref.Key, UploadId: "u1" },
						{ Key: `${ref.Key}-sibling`, UploadId: "other" },
						{ Key: ref.Key },
					],
				}
			: {
					Versions: [
						{ Key: ref.Key, VersionId: "v1" },
						{ Key: `${ref.Key}/child`, VersionId: "other" },
					],
					DeleteMarkers: [{ Key: ref.Key, VersionId: "m1" }],
				},
	);
	expect(await listKey(s3, ref)).toEqual({
		uploads: ["u1"],
		versions: ["v1", "m1"],
	});
	expect(sent.map((call) => call.input)).toEqual([
		{ Bucket: "bucket", Prefix: "prefix/asset", MaxUploads: 100 },
		{ Bucket: "bucket", Prefix: "prefix/asset", MaxKeys: 100 },
	]);
	expect(await listKey(fakeS3().s3, ref)).toEqual({
		uploads: [],
		versions: [],
	});
});

test("a truncated listing is refused before anything is deleted", async () => {
	for (const truncated of [
		"ListMultipartUploadsCommand",
		"ListObjectVersionsCommand",
	]) {
		const { s3, sent } = fakeS3(({ name }) => ({
			IsTruncated: name === truncated,
		}));
		await expect(listKey(s3, ref)).rejects.toThrow();
		expect(sent.every((call) => call.name.startsWith("List"))).toBe(true);
	}
});

test("listed uploads are aborted, then every version is deleted", async () => {
	const { s3, sent } = fakeS3();
	await deleteListed(s3, ref, {
		uploads: ["u1", "u2"],
		versions: ["v1", "m1"],
	});
	expect(sent).toEqual([
		{ name: "AbortMultipartUploadCommand", input: { ...ref, UploadId: "u1" } },
		{ name: "AbortMultipartUploadCommand", input: { ...ref, UploadId: "u2" } },
		{ name: "DeleteObjectCommand", input: { ...ref, VersionId: "v1" } },
		{ name: "DeleteObjectCommand", input: { ...ref, VersionId: "m1" } },
	]);
});

test("an upload that is already gone does not stop the cleanup, any other failure does", async () => {
	const failing = (errorName: string) =>
		fakeS3(({ name, input }) => {
			if (name === "AbortMultipartUploadCommand" && input.UploadId === "u1")
				throw Object.assign(new Error("storage"), { name: errorName });
			return {};
		});
	const gone = failing("NoSuchUpload");
	await deleteListed(gone.s3, ref, { uploads: ["u1", "u2"], versions: ["v1"] });
	expect(gone.sent.map((call) => call.name)).toEqual([
		"AbortMultipartUploadCommand",
		"AbortMultipartUploadCommand",
		"DeleteObjectCommand",
	]);
	const denied = failing("AccessDenied");
	await expect(
		deleteListed(denied.s3, ref, { uploads: ["u1", "u2"], versions: ["v1"] }),
	).rejects.toThrow("storage");
	expect(denied.sent).toHaveLength(1);
});

const assets = "media_assets";
const original = {
	ownerId: "alice",
	kind: "original-video",
	state: "REJECTED",
	postId: "post",
	provider: "B2",
	bucket: "bucket",
	objectKey: "prefix/asset",
	uploadId: null,
	versionId: "v1",
};
// The store stands for Appwrite; no media or profile row references the asset. Storage
// is reduced to the keys it was asked to empty.
function purgeScene(row: Record<string, unknown>) {
	const store = new Store();
	store.seed(assets, "asset", row);
	const emptied: string[] = [];
	const io: PurgeIO = {
		db: Object.assign(store.db(), { listRows: async () => ({ rows: [] }) }),
		pause: async () => {},
		objectRef: (a) => ({ Bucket: String(a.bucket), Key: String(a.objectKey) }),
		purgeKey: async ({ Key }) => {
			emptied.push(Key);
		},
	};
	return { store, io, emptied };
}

test("a discarded asset no post names is emptied and its upload and version are cleared", async () => {
	const { store, io, emptied } = purgeScene({ ...original, postId: null });
	await purgeDiscardedWith(io, "asset");
	expect(emptied).toEqual(["prefix/asset"]);
	expect(store.value(assets, "asset")).toMatchObject({
		state: "REJECTED",
		uploadId: null,
		versionId: null,
	});
});

test("media a post names is never purged, whatever its discarded state", async () => {
	for (const state of ["REJECTED", "CANCELLED"]) {
		const { store, io, emptied } = purgeScene({ ...original, state });
		const error = await purgeDiscardedWith(io, "asset").then(
			() => undefined,
			(e: unknown) => e,
		);
		expect(error).toBeInstanceOf(AuthFailure);
		expect((error as InstanceType<typeof AuthFailure>).reason).toBe(
			"forbidden",
		);
		expect(emptied).toEqual([]);
		expect(store.value(assets, "asset")).toEqual({ ...original, state });
	}
});

test("the purge queue leaves out rows that carry a post", () => {
	const now = Date.parse("2026-12-07T12:00:00.000Z");
	const queries = purgeQueries(10, now).map((q) => JSON.parse(q));
	expect(queries).toContainEqual({
		method: "isNull",
		attribute: "postId",
	});
	expect(queries).toContainEqual({
		method: "equal",
		attribute: "state",
		values: ["CANCELLED", "REJECTED"],
	});
	expect(queries).toContainEqual({
		method: "lessThan",
		attribute: "updatedAt",
		values: ["2026-12-07T11:59:00.000Z"],
	});
	expect(queries).toContainEqual({ method: "limit", values: [10] });
});
