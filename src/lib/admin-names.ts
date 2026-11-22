export type AdminAccountRef = {
	id: string;
	name: string | null;
	found: boolean;
};

export function accountIds(ids: readonly (string | null | undefined)[]) {
	return [...new Set(ids.filter((id): id is string => !!id))];
}

export function accountNames(
	rows: readonly { $id: string; name?: unknown }[],
): Map<string, string | null> {
	return new Map(
		rows.map((r) => [
			r.$id,
			typeof r.name === "string" && r.name.trim() ? r.name : null,
		]),
	);
}

export function accountRef(
	names: ReadonlyMap<string, string | null>,
	id: string,
): AdminAccountRef {
	return names.has(id)
		? { id, name: names.get(id) ?? null, found: true }
		: { id, name: null, found: false };
}

export function accountLabel(ref: AdminAccountRef, incomplete: string) {
	if (!ref.found) return ref.id;
	return ref.name ?? incomplete;
}
