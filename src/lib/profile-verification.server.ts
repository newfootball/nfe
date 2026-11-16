import { fenceAccounts } from "./account-lifecycle-anchor.server";
import "@tanstack/react-start/server-only";
import { Query } from "node-appwrite";
import { AuthFailure, mutation, withTransaction } from "./auth-context.server";
import {
	boundary,
	database,
	maybe,
	recordVerification,
	self,
	writer,
} from "./profile-db.server";
import type { Validated, VerificationDecision } from "./profile-input";
import { isScoutingRole } from "./scouting-input";

export type PendingVerification = {
	id: string;
	name: string | null;
	userType: string;
	createdAt: string;
};
// Admin queue of recruiter and club accounts waiting for a decision.
export function listVerifications() {
	return boundary(async (): Promise<PendingVerification[]> => {
		const { viewer, db } = await self();
		if (viewer.role !== "admin") throw new AuthFailure("forbidden");
		const pending = await db.listRows({
			databaseId: database(),
			tableId: "private_profiles",
			queries: [
				Query.equal("scoutVerification", "PENDING"),
				Query.select(["$id"]),
				Query.orderAsc("$createdAt"),
				Query.limit(50),
			],
			total: false,
		});
		const ids = pending.rows.map((r) => r.$id);
		if (!ids.length) return [];
		const profiles = await db.listRows({
			databaseId: database(),
			tableId: "profiles",
			queries: [
				Query.equal("$id", ids),
				Query.select(["$id", "name", "userType", "createdAt"]),
				Query.limit(ids.length),
			],
			total: false,
		});
		const byId = new Map(profiles.rows.map((r) => [r.$id, r]));
		return ids.flatMap((id) => {
			const p = byId.get(id);
			return p && isScoutingRole(p.userType)
				? [
						{
							id,
							name: (p.name as string | null) ?? null,
							userType: String(p.userType),
							createdAt: String(p.createdAt),
						},
					]
				: [];
		});
	});
}
// Approval opens scouting and shows the public badge; both decisions are audited.
export function decideVerification(input: Validated<VerificationDecision>) {
	return boundary(async () => {
		mutation();
		const { viewer, db: read } = await self();
		if (viewer.role !== "admin") throw new AuthFailure("forbidden");
		if (!input.valid) throw new AuthFailure("invalid");
		const { id, decision } = input.data;
		const [p, d] = await Promise.all([
			maybe(read, "profiles", id),
			maybe(read, "private_profiles", id),
		]);
		if (!p?.isOnboarded || !d || !isScoutingRole(p.userType))
			throw new AuthFailure("forbidden");
		const status = decision === "APPROVED" ? "VERIFIED" : "REJECTED";
		if (d.scoutVerification === status) return { status };
		const db = writer();
		await withTransaction(db, async (transactionId) => {
			await fenceAccounts(transactionId, [viewer.id, id]);
			const ref = { databaseId: database(), rowId: id, transactionId };
			await db.updateRow({
				...ref,
				tableId: "private_profiles",
				data: { scoutVerification: status },
			});
			await db.updateRow({
				...ref,
				tableId: "profiles",
				data: {
					verifiedAt: status === "VERIFIED" ? new Date().toISOString() : null,
				},
			});
			await recordVerification(db, transactionId, id, viewer.id, decision);
		});
		return { status };
	});
}
