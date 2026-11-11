import type { Table } from "./schema.mts";

const text = (size: number) => ({
	type: "string" as const,
	size,
	required: true,
});
const date = { type: "datetime" as const, required: true };

// Additive. The identity row id is the Appwrite user id, so one account holds
// at most one Google identity; the unique indexes refuse a shared subject too.
// The audit table stores a subject digest only: no raw subject, email or token.
export const oauthIdentityVersion = "oauth-identity-v1";
export const oauthIdentityTables: Record<string, Table> = {
	oauth_identities: {
		columns: {
			issuer: text(64),
			provider: text(16),
			subject: text(255),
			userId: text(36),
			linkedAt: date,
		},
		indexes: [
			{ key: "subject_unique", columns: ["subject"], type: "unique" },
			{ key: "user_unique", columns: ["userId"], type: "unique" },
		],
	},
	oauth_identity_events: {
		columns: {
			event: text(16),
			actor: text(36),
			userId: text(36),
			provider: text(16),
			subjectDigest: text(64),
			at: date,
		},
		indexes: [{ key: "user", columns: ["userId"], type: "key" }],
	},
};
export const oauthIdentityEvents = [
	"signup",
	"link",
	"unlink",
	"import",
] as const;

export const oauthIdentityDigest = new Bun.CryptoHasher("sha256")
	.update(JSON.stringify({ tables: oauthIdentityTables }))
	.digest("hex");
