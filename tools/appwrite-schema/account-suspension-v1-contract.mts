import type { Table } from "./schema.mts";

const text = (size: number, required = true) => ({
	type: "string" as const,
	size,
	required,
});
const date = (required = true) => ({ type: "datetime" as const, required });

// Additive. A suspension sets the account lifecycle anchor to SUSPENDED; the
// current terms live in account_suspensions (row id = user id) and every
// suspend/reinstate decision is appended to account_suspension_events.
export const accountSuspensionVersion = "account-suspension-v1";
export const accountSuspensionActions = ["SUSPEND", "REINSTATE"] as const;
export const accountSuspensionTables: Record<string, Table> = {
	account_suspensions: {
		columns: {
			reason: text(500),
			endsAt: date(false),
			actorId: text(36),
			eventId: text(36),
			suspendedAt: date(),
		},
		indexes: [],
	},
	account_suspension_events: {
		columns: {
			userId: text(36),
			actorId: text(36),
			action: text(16),
			reason: text(500, false),
			endsAt: date(false),
			occurredAt: date(),
		},
		indexes: [
			{
				key: "user_occurred",
				columns: ["userId", "occurredAt"],
				type: "key",
			},
			{ key: "actor", columns: ["actorId"], type: "key" },
		],
	},
};

export const accountSuspensionDigest = new Bun.CryptoHasher("sha256")
	.update(JSON.stringify({ tables: accountSuspensionTables }))
	.digest("hex");
