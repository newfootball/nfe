import { createFileRoute } from "@tanstack/react-router";
import { DirectoryPage } from "../components/public-pages/directory";
import {
	directoryHead,
	directorySearch,
	loadDirectoryPage,
} from "../lib/directory-page";
export const Route = createFileRoute("/$locale_/recruiters")({
	validateSearch: directorySearch,
	loaderDeps: ({ search }) => ({ page: search.page ?? 1 }),
	loader: ({ params, deps }) =>
		loadDirectoryPage(params.locale, { type: "recruiters" }, deps.page),
	head: ({ loaderData }) => directoryHead(loaderData),
	component: Page,
});
function Page() {
	const data = Route.useLoaderData();
	return <DirectoryPage data={data} />;
}
