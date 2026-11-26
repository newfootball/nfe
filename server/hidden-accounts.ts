// Accounts kept out of every public listing (feed, explore, home, directories,
// sitemap) whose own post and profile pages answer 404 to everyone but admins:
// the production smoke account and its test media. Comma-separated Appwrite user ids.
export const hiddenAccountsEnv = "START_HIDDEN_ACCOUNT_IDS";
const accountId = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,35}$/;
const maxHidden = 20;

/** `null` when the value is malformed: callers must fail closed, never show the account. */
export function parseHiddenAccounts(value: string | undefined) {
	if (value === undefined || value.trim() === "") return [];
	const ids = value.split(",").map((id) => id.trim());
	if (ids.length > maxHidden || ids.some((id) => !accountId.test(id)))
		return null;
	return [...new Set(ids)];
}
