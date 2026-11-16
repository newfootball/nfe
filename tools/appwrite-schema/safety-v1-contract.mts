import type { Table } from "./schema.mts";

const text = (size: number, required = true) => ({
	type: "string" as const,
	size,
	required,
});
const date = (required = true) => ({ type: "datetime" as const, required });

// Additive. A block is one directed edge (row id derived from the pair); content
// reports cover users, comments and messages. Both tables are server-only rows:
// block rows carry no permissions, report rows are readable by admins only.
export const safetyVersion = "safety-v1";
export const contentReportTargets = ["USER", "COMMENT", "MESSAGE"] as const;
export const safetyTables: Record<string, Table> = {
	blocks: {
		columns: {
			blockerId: text(36),
			blockedId: text(36),
			createdAt: date(),
		},
		indexes: [
			{
				key: "block_pair",
				columns: ["blockerId", "blockedId"],
				type: "unique",
			},
			{
				key: "blocker_created",
				columns: ["blockerId", "createdAt"],
				type: "key",
			},
			{ key: "blocked", columns: ["blockedId"], type: "key" },
		],
	},
	content_reports: {
		columns: {
			targetType: text(16),
			targetId: text(36),
			targetUserId: text(36),
			// Null once the reporter deleted their account: the report stays for moderation.
			userId: text(36, false),
			reason: text(16),
			details: text(2000, false),
			excerpt: text(500, false),
			status: text(16),
			createdAt: date(),
			updatedAt: date(),
		},
		indexes: [
			{
				key: "report_pair",
				columns: ["targetType", "targetId", "userId"],
				type: "unique",
			},
			{
				key: "status_created",
				columns: ["status", "createdAt"],
				type: "key",
			},
			{ key: "user_created", columns: ["userId", "createdAt"], type: "key" },
			{ key: "target_user", columns: ["targetUserId"], type: "key" },
		],
	},
};

export const safetyDigest = new Bun.CryptoHasher("sha256")
	.update(JSON.stringify({ tables: safetyTables }))
	.digest("hex");
