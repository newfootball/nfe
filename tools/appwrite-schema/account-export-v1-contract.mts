import type { Table } from "./schema.mts";

const text = (size: number, required = true) => ({
	type: "string" as const,
	size,
	required,
});
const date = (required = true) => ({ type: "datetime" as const, required });

// Additive. One row per export request; the row id is derived from the owner and
// the request window, so a second request in the same window conflicts. Rows and
// their stored file are purged once the download expires or the account closes.
export const accountExportVersion = "account-export-v1";
export const accountExportTables: Record<string, Table> = {
	account_data_exports: {
		columns: {
			ownerId: text(36),
			state: text(16),
			accountJson: text(4096),
			objectKey: text(1024, false),
			versionId: text(1024, false),
			token: text(36, false),
			leaseUntil: date(false),
			attempts: { type: "integer" as const, required: true },
			requestedAt: date(),
			readyAt: date(false),
			expiresAt: date(false),
			updatedAt: date(),
		},
		indexes: [
			{
				key: "owner_requested",
				columns: ["ownerId", "requestedAt"],
				type: "key",
			},
			{ key: "state", columns: ["state"], type: "key" },
		],
	},
};

export const accountExportDigest = new Bun.CryptoHasher("sha256")
	.update(JSON.stringify({ tables: accountExportTables }))
	.digest("hex");
