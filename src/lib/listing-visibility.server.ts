import "@tanstack/react-start/server-only";
import { getCookie, setResponseHeader } from "@tanstack/react-start/server";
import { Query } from "node-appwrite";
import {
	hiddenAccountsEnv,
	parseHiddenAccounts,
} from "../../server/hidden-accounts";
import { AuthFailure, configuration, identity } from "./auth-context.server";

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

async function viewerIsAdmin() {
	if (!getCookie(configuration().cookie.name)) return false;
	try {
		return (await identity()).viewer.role === "admin";
	} catch (e) {
		if (e instanceof AuthFailure && e.reason === "unauthorized") return false;
		throw e;
	}
}

export type OwnerVisibilityServices = {
	ids: string[];
	isAdmin: () => Promise<boolean>;
	noindex: () => void;
};

const ownerServices = (): OwnerVisibilityServices => ({
	ids: hiddenAccounts(),
	isAdmin: viewerIsAdmin,
	noindex: () => setResponseHeader("X-Robots-Tag", "noindex, nofollow"),
});

/**
 * Whether a page owned by `ownerId` must answer 404. A hidden account's pages
 * resolve only for admins, and never get indexed.
 */
export async function hiddenFromViewer(
	ownerId: string,
	services: OwnerVisibilityServices = ownerServices(),
): Promise<boolean> {
	if (!services.ids.includes(ownerId)) return false;
	services.noindex();
	return !(await services.isAdmin());
}
