import "@tanstack/react-start/server-only";
import { createHash } from "node:crypto";
import {
	AppwriteException,
	ID,
	type Models,
	Query,
	TablesDB,
	Users,
} from "node-appwrite";
import { AuthFailure, client, configuration } from "./auth-context.server";
import {
	GOOGLE_PROVIDER,
	type LinkedIdentity,
	provisionerIsolated,
	singleIdentity,
} from "./oauth-identity-policy";
import { GOOGLE_ISSUER } from "./oauth-registry";

export const identitiesTable = "oauth_identities";
export const identityEventsTable = "oauth_identity_events";
export type IdentityEvent = "signup" | "link" | "unlink" | "import";

/**
 * Dedicated authority (users.write, rows.read, rows.write). It creates Google
 * accounts and owns the identity tables. It never issues a session.
 */
export function identityAuthority() {
	const config = configuration();
	const databaseId = process.env.START_APPWRITE_DATABASE;
	const key = process.env.START_OAUTH_PROVISIONER_KEY;
	if (!databaseId || !key || !provisionerIsolated(process.env))
		throw new AuthFailure("unavailable");
	return {
		databaseId,
		db: new TablesDB(client(config).setKey(key)),
		users: new Users(client(config).setKey(key)),
	};
}
export async function identityRows(
	db: TablesDB,
	databaseId: string,
	subject: string,
) {
	const page = await db.listRows<Models.DefaultRow>({
		databaseId,
		tableId: identitiesTable,
		queries: [Query.equal("subject", subject), Query.limit(2)],
		total: false,
	});
	return page.rows;
}
export async function identityByUser(
	db: TablesDB,
	databaseId: string,
	userId: string,
): Promise<LinkedIdentity | null> {
	try {
		const row = await db.getRow<Models.DefaultRow>({
			databaseId,
			tableId: identitiesTable,
			rowId: userId,
		});
		return singleIdentity([row], { userId });
	} catch (error) {
		// A missing table or any other failure is not "unlinked".
		if (
			error instanceof AppwriteException &&
			error.code === 404 &&
			error.type === "row_not_found"
		)
			return null;
		throw error;
	}
}
/** The audit trail keeps a digest: no raw subject, email or token. */
export const subjectDigest = (subject: string) =>
	createHash("sha256").update(`${GOOGLE_ISSUER}|${subject}`).digest("hex");

async function recorded(
	db: TablesDB,
	databaseId: string,
	input: LinkedIdentity & { event: IdentityEvent; actor: string },
	change: (transactionId: string, at: string) => Promise<unknown>,
) {
	const tx = await db.createTransaction({ ttl: 60 });
	try {
		const at = new Date().toISOString();
		await change(tx.$id, at);
		await db.createRow({
			databaseId,
			tableId: identityEventsTable,
			rowId: ID.unique(),
			transactionId: tx.$id,
			data: {
				event: input.event,
				actor: input.actor,
				userId: input.userId,
				provider: GOOGLE_PROVIDER,
				subjectDigest: subjectDigest(input.subject),
				at,
			},
			permissions: [],
		});
		await db.updateTransaction({ transactionId: tx.$id, commit: true });
	} catch (error) {
		try {
			await db.updateTransaction({ transactionId: tx.$id, rollback: true });
		} catch {}
		throw error;
	}
}
/**
 * Stores the identity and its audit event atomically. The row id is the user
 * id and the subject is unique, so neither side can be attached twice.
 */
export function attachIdentity(
	db: TablesDB,
	databaseId: string,
	input: LinkedIdentity & {
		event: "signup" | "link" | "import";
		actor: string;
	},
	fence?: (transactionId: string) => Promise<unknown>,
) {
	return recorded(db, databaseId, input, async (transactionId, at) => {
		await fence?.(transactionId);
		await db.createRow({
			databaseId,
			tableId: identitiesTable,
			rowId: input.userId,
			transactionId,
			data: {
				issuer: GOOGLE_ISSUER,
				provider: GOOGLE_PROVIDER,
				subject: input.subject,
				userId: input.userId,
				linkedAt: at,
			},
			permissions: [],
		});
	});
}
export function detachIdentity(
	db: TablesDB,
	databaseId: string,
	input: LinkedIdentity & { actor: string },
) {
	return recorded(
		db,
		databaseId,
		{ ...input, event: "unlink" },
		(transactionId) =>
			db.deleteRow({
				databaseId,
				tableId: identitiesTable,
				rowId: input.userId,
				transactionId,
			}),
	);
}
