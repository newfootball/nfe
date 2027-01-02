import { queryOptions } from "@tanstack/react-query";
import { createServerFn } from "@tanstack/react-start";
import { validate } from "./input";
import {
	changeSavedSearchAlerts,
	changeShortlist,
	createSavedSearch,
	deleteSavedSearch,
	readSavedSearches,
	readShortlist,
} from "./scout-lists.server";
import {
	SavedSearchAlertsSchema,
	SavedSearchSchema,
	ScoutRowIdSchema,
	ShortlistChangeSchema,
} from "./scouting-input";

const getShortlist = createServerFn({ method: "GET" }).handler(() =>
	readShortlist(),
);
export const setShortlisted = createServerFn({ method: "POST" })
	.validator((v: unknown) => validate(ShortlistChangeSchema, v))
	.handler(({ data }) => changeShortlist(data));
const getSavedSearches = createServerFn({ method: "GET" }).handler(() =>
	readSavedSearches(),
);
export const saveSearch = createServerFn({ method: "POST" })
	.validator((v: unknown) => validate(SavedSearchSchema, v))
	.handler(({ data }) => createSavedSearch(data));
export const removeSavedSearch = createServerFn({ method: "POST" })
	.validator((v: unknown) => validate(ScoutRowIdSchema, v))
	.handler(({ data }) => deleteSavedSearch(data));
export const setSavedSearchAlerts = createServerFn({ method: "POST" })
	.validator((v: unknown) => validate(SavedSearchAlertsSchema, v))
	.handler(({ data }) => changeSavedSearchAlerts(data));
const unwrap = async <T>(
	r: Promise<{ ok: true; value: T } | { ok: false; error: string }>,
) => {
	const result = await r;
	if (!result.ok) throw new Error(result.error);
	return result.value;
};
export const shortlistOptions = () =>
	queryOptions({
		queryKey: ["scouting", "lists", "shortlist"],
		queryFn: () => unwrap(getShortlist()),
		staleTime: 0,
		retry: false,
	});
export const savedSearchesOptions = () =>
	queryOptions({
		queryKey: ["scouting", "lists", "searches"],
		queryFn: () => unwrap(getSavedSearches()),
		staleTime: 0,
		retry: false,
	});
