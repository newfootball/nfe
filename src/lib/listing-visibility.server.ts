import "@tanstack/react-start/server-only";
import { Query } from "node-appwrite";
import {
	hiddenAccountsEnv,
	parseHiddenAccounts,
} from "../../server/hidden-accounts";

type Env = Record<string, string | undefined>;

// Malformed configuration fails the listing instead of showing the account;
// the production server already refuses to boot with it.
export function hiddenAccounts(env: Env = process.env): string[] {
	const ids = parseHiddenAccounts(env[hiddenAccountsEnv]);
	if (ids === null) throw new Error(`${hiddenAccountsEnv} is malformed`);
	return ids;
}

/** Appwrite filters that keep hidden accounts' rows out of a public listing. */
export function excludeHidden(field: string, ids = hiddenAccounts()) {
	return ids.map((id) => Query.notEqual(field, id));
}

export function listable<T>(
	rows: T[],
	owner: (row: T) => string,
	ids = hiddenAccounts(),
): T[] {
	if (!ids.length) return rows;
	const hidden = new Set(ids);
	return rows.filter((row) => !hidden.has(owner(row)));
}
