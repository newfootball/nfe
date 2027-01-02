import "@tanstack/react-start/server-only";
import { Query } from "node-appwrite";
import {
	ResumeAccountDeletionSchema,
	type StartAccountDeletion,
} from "./account-deletion-contract";
import {
	AccountLeaseContention,
	anchors,
	assertLease,
	checkpoint,
	claim,
	dto,
	eraseBatch,
	erasePosts,
	failAt,
	missing,
	operations,
	optional,
	type Progress,
	ref,
	revoke,
	rows,
	staleUploadMs,
	users,
} from "./account-deletion-steps.server";
import {
	type AccountAssetInventory,
	inventoryAccountAsset,
	purgeAccountAsset,
} from "./account-deletion-storage.server";
import {
	accountLifecycleConnection,
	beginAccountDeletion,
} from "./account-lifecycle-anchor.server";
import {
	AuthFailure,
	boundary,
	identity,
	isAppwrite,
	mutation,
} from "./auth-context.server";
import type { Validated } from "./profile-input";

export async function resumeAccountDeletionOperation(
	operationId: string,
): Promise<Progress> {
	const parsed = ResumeAccountDeletionSchema.parse({ operationId });
	const { db, databaseId } = accountLifecycleConnection(),
		token = crypto.randomUUID();
	const op = await claim(db, databaseId, parsed.operationId, token);
	if (op.phase === "DONE") return dto(op);
	const ownerId = String(op.ownerId);
	try {
		if (op.phase === "PREPARING") {
			await revoke(ownerId);
			return dto(
				await checkpoint(db, databaseId, op, token, {
					phase: "DELETING",
					step: 0,
				}),
			);
		}
		if (op.phase === "DELETING")
			return dto(await eraseBatch(db, databaseId, op, token, ownerId));
		if (op.phase === "POSTS")
			return dto(await erasePosts(db, databaseId, op, token, ownerId));
		if (op.phase === "ASSETS") {
			const asset = op.inventoryJson
				? typeof op.currentId === "string" && op.currentId
					? await optional(db, databaseId, "media_assets", op.currentId)
					: null
				: (await rows(db, databaseId, "media_assets", "ownerId", ownerId))[0];
			if (op.inventoryJson && (!asset || asset.ownerId !== ownerId))
				return dto(
					await checkpoint(db, databaseId, op, token, {
						phase: "BLOCKED",
						blockedPhase: "ASSETS",
					}),
				);
			if (
				!asset &&
				(await rows(db, databaseId, "media", "ownerId", ownerId)).length
			)
				return dto(
					await checkpoint(db, databaseId, op, token, {
						phase: "BLOCKED",
						blockedPhase: String(op.phase),
					}),
				);
			if (!asset)
				return dto(
					await checkpoint(db, databaseId, op, token, { phase: "FINALIZE" }),
				);
			if (["INITIALIZING", "FINALIZING"].includes(String(asset.state))) {
				const settledAt = Math.max(
					Date.parse(String(asset.leaseUntil ?? "")) || 0,
					Date.parse(String(asset.$updatedAt ?? "")) || 0,
				);
				if (Date.now() - settledAt < staleUploadMs)
					return dto(await checkpoint(db, databaseId, op, token, {}));
			}
			if (!op.inventoryJson) {
				const inventory = await inventoryAccountAsset(db, asset, ownerId);
				return dto(
					await checkpoint(db, databaseId, op, token, {
						currentId: asset.$id,
						inventoryJson: JSON.stringify(inventory),
					}),
				);
			}
			const inventory = JSON.parse(
				String(op.inventoryJson),
			) as AccountAssetInventory;
			if (
				inventory.id !== asset.$id ||
				inventory.ownerId !== ownerId ||
				op.currentId !== asset.$id
			)
				throw new AuthFailure("forbidden");
			await purgeAccountAsset(db, inventory, () =>
				assertLease(db, databaseId, op.$id, token),
			);
			failAt("after-version-delete");
			return dto(
				await checkpoint(
					db,
					databaseId,
					op,
					token,
					{ inventoryJson: null, currentId: null },
					async (tx) => {
						await db.deleteRow(ref(databaseId, "media_assets", asset.$id, tx));
					},
				),
			);
		}
		if (op.phase === "BLOCKED") {
			if (
				!["DELETING", "POSTS", "ASSETS", "FINALIZE"].includes(
					String(op.blockedPhase),
				)
			)
				throw new AuthFailure("forbidden");
			return dto(
				await checkpoint(db, databaseId, op, token, {
					phase: op.blockedPhase,
					blockedPhase: null,
				}),
			);
		}
		if (op.phase === "FINALIZE") {
			const journals = await rows(
				db,
				databaseId,
				"post_lifecycle_operations",
				"ownerId",
				ownerId,
			);
			if (journals.length)
				return dto(
					await checkpoint(db, databaseId, op, token, {}, async (tx) => {
						for (const j of journals) {
							const lock = await optional(
								db,
								databaseId,
								"post_lifecycle_locks",
								String(j.postId),
							);
							if (
								lock &&
								(lock.ownerId !== ownerId || lock.operationId !== j.$id)
							)
								throw new AuthFailure("forbidden");
							if (!lock && j.phase !== "DONE")
								throw new AuthFailure("forbidden");
							if (lock)
								await db.deleteRow(
									ref(databaseId, "post_lifecycle_locks", String(j.postId), tx),
								);
							await db.deleteRow(
								ref(databaseId, "post_lifecycle_operations", j.$id, tx),
							);
						}
					}),
				);
			await assertLease(db, databaseId, op.$id, token);
			try {
				await users().delete({ userId: ownerId });
				failAt("after-auth-delete");
			} catch (e) {
				if (!missing(e)) throw e;
			}
			return dto(
				await checkpoint(
					db,
					databaseId,
					op,
					token,
					{
						phase: "DONE",
						ownerId: null,
						inventoryJson: null,
						currentId: null,
					},
					async (tx) => {
						for (const table of [
							"profile_locations",
							"private_profiles",
							"profiles",
						])
							if (await optional(db, databaseId, table, ownerId))
								await db.deleteRow(ref(databaseId, table, ownerId, tx));
						await db.updateRow({
							...ref(databaseId, anchors, ownerId, tx),
							data: {
								state: "DONE",
								operationId: null,
								updatedAt: new Date().toISOString(),
							},
						});
					},
				),
			);
		}
		throw new AuthFailure("unavailable");
	} catch (e) {
		if (
			op.phase === "ASSETS" &&
			e instanceof AuthFailure &&
			e.reason === "forbidden"
		)
			return dto(
				await checkpoint(db, databaseId, op, token, {
					phase: "BLOCKED",
					blockedPhase: String(op.phase),
				}),
			);
		try {
			await checkpoint(db, databaseId, op, token, {});
		} catch {}
		throw e;
	}
}
export function startOwnAccountDeletion(
	input: Validated<StartAccountDeletion>,
) {
	return boundary(async () => {
		const op = await beginAccountDeletion(input);
		try {
			return await resumeAccountDeletionOperation(op.operationId);
		} catch {
			return {
				operationId: op.operationId,
				phase: op.phase,
				done: op.phase === "DONE",
			};
		}
	});
}
export function resumeAccountDeletionAsAdmin(
	input: Validated<{ operationId: string }>,
) {
	return boundary(async () => {
		mutation();
		const { viewer } = await identity();
		if (viewer.role !== "admin") throw new AuthFailure("forbidden");
		if (!input.valid) throw new AuthFailure("invalid");
		return resumeAccountDeletionOperation(
			ResumeAccountDeletionSchema.parse(input.data).operationId,
		);
	});
}
export async function consumeAccountDeletions(limit = 20) {
	if (!Number.isInteger(limit) || limit < 1 || limit > 20)
		throw new AuthFailure("invalid");
	const { db, databaseId } = accountLifecycleConnection();
	const result = await db.listRows({
		databaseId,
		tableId: operations,
		queries: [
			Query.equal("phase", [
				"PREPARING",
				"DELETING",
				"POSTS",
				"ASSETS",
				"FINALIZE",
			]),
			Query.or([
				Query.isNull("leaseUntil"),
				Query.lessThanEqual("leaseUntil", new Date().toISOString()),
			]),
			Query.limit(limit),
		],
		total: false,
	});
	const progress = await Promise.all(
		result.rows.map(async (row) => {
			try {
				return await resumeAccountDeletionOperation(row.$id);
			} catch (error) {
				if (
					error instanceof AccountLeaseContention ||
					(isAppwrite(error, 409) && error.type === "transaction_conflict")
				)
					return null;
				throw error;
			}
		}),
	);
	return progress.filter((value): value is Progress => value !== null);
}
