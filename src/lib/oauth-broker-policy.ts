import { resolveCallback, singleIdentity } from "./oauth-identity-policy";

/** Only one exact stored subject selects an account; a session mismatch never does. */
export function mappedUser(
	rows: readonly unknown[],
	subject: string,
	currentId: string | null,
) {
	const decision = resolveCallback({
		intent: "signin",
		currentId,
		found: singleIdentity(rows, { subject }),
	});
	if (decision.action !== "session") throw new Error("Identity unavailable");
	return decision.userId;
}
export async function mappedSession<T>(
	rows: readonly unknown[],
	subject: string,
	currentId: string | null,
	dependencies: {
		target: (id: string) => Promise<{ status: boolean; mfa: boolean }>;
		issue: (id: string) => Promise<T>;
	},
) {
	const userId = mappedUser(rows, subject, currentId);
	const target = await dependencies.target(userId);
	if (!target.status || target.mfa) throw new Error("Identity unavailable");
	return dependencies.issue(userId);
}
