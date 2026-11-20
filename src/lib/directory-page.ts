import { notFound } from "@tanstack/react-router";
import { getDirectory } from "./directory";
import {
	type DirectoryEntry,
	directoryPath,
	directoryTitle,
} from "./directory-catalog";
import { DirectorySchema } from "./directory-input";
import { routeLocale } from "./public-locale";
import { publicHead } from "./seo";

export function directorySearch(search: Record<string, unknown>): {
	page?: number;
} {
	if (search.page === undefined) return {};
	const page = Number(search.page);
	if (!Number.isInteger(page) || page < 1 || page > 50) throw notFound();
	return { page };
}

export async function loadDirectoryPage(
	locale: string,
	entry: Omit<DirectoryEntry, "page">,
	page: number,
) {
	const input = DirectorySchema.safeParse({ ...entry, page });
	if (!input.success) throw notFound();
	const result = await getDirectory({
		data: { locale: routeLocale(locale), query: input.data },
	});
	if (page > 1 && !result.users.length && !result.unavailable) throw notFound();
	return {
		...result,
		title: directoryTitle(result.locale, input.data),
		path: directoryPath(input.data),
		page,
	};
}

export type DirectoryPageData = Awaited<ReturnType<typeof loadDirectoryPage>>;

/** An empty listing is thin content: keep it reachable but out of the index. */
export function directoryHead(data: DirectoryPageData | undefined) {
	if (!data) return {};
	const query = data.page > 1 ? `?page=${data.page}` : "";
	return publicHead(
		data.origin,
		`/${data.locale}${data.path}${query}`,
		data.locale,
		data.title,
		`${data.title} — Next Football Experience`,
		{ index: data.users.length > 0 },
	);
}
