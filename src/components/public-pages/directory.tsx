import { directoryLabels } from "../../lib/directory-catalog";
import type { DirectoryPageData } from "../../lib/directory-page";
import { messages } from "../../lib/messages";
import { localePath } from "../../lib/public-locale";
import { PublicPageLayout } from "./layout";
export function DirectoryPage({ data }: { data: DirectoryPageData }) {
	const { locale, page } = data;
	const t = directoryLabels[locale];
	return (
		<main>
			<PublicPageLayout locale={locale} title={data.title}>
				{data.unavailable ? (
					<p role="alert">{t.unavailable}</p>
				) : data.users.length ? (
					<ul className="grid gap-6 sm:grid-cols-2">
						{data.users.map((user) => (
							<li key={user.id}>
								<a
									className="underline"
									href={localePath(
										locale,
										`/user/${encodeURIComponent(user.id)}`,
									)}
								>
									<h2>{user.name ?? messages[locale].profile}</h2>
								</a>
								<p>{user.localisation}</p>
							</li>
						))}
					</ul>
				) : (
					<p>{t.empty}</p>
				)}
				<nav aria-label={messages[locale].pagination} className="flex gap-6">
					{page > 1 && <a href={`?page=${page - 1}`}>{t.previous}</a>}
					{data.hasNext && page < 50 && (
						<a href={`?page=${page + 1}`}>{t.next}</a>
					)}
				</nav>
			</PublicPageLayout>
		</main>
	);
}
