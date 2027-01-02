import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import type { Locale } from "../../lib/messages";
import {
	removeSavedSearch,
	savedSearchesOptions,
	saveSearch,
	setSavedSearchAlerts,
	setShortlisted,
	shortlistOptions,
} from "../../lib/scout-lists";
import type { SavedSearchQuery } from "../../lib/scouting-input";
import { scoutingMessages } from "../../lib/scouting-messages";
import { ExploreUserRow } from "../feed/explore-results";
import { Icon } from "../home/icon";
import { Button } from "../ui/button";

type Outcome = { ok: true } | { ok: false; error: string };
function useAction(locale: Locale) {
	const queryClient = useQueryClient();
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	const t = scoutingMessages[locale];
	async function run(action: () => Promise<Outcome>) {
		setBusy(true);
		setError("");
		try {
			const r = await action();
			if (!r.ok) setError(r.error === "full" ? t.full : t.actionError);
			await queryClient.invalidateQueries({
				queryKey: ["scouting", "lists"],
			});
			return r.ok;
		} catch {
			setError(t.actionError);
			return false;
		} finally {
			setBusy(false);
		}
	}
	return { busy, error, run };
}
export function ShortlistToggle({
	playerId,
	locale,
}: {
	playerId: string;
	locale: Locale;
}) {
	const t = scoutingMessages[locale];
	const list = useQuery(shortlistOptions());
	const { busy, error, run } = useAction(locale);
	const saved = list.data?.ids.includes(playerId) ?? false;
	const label = saved ? t.shortlistRemove : t.shortlistAdd;
	return (
		<button
			type="button"
			aria-pressed={saved}
			aria-label={label}
			title={error || label}
			disabled={busy || !list.data}
			onClick={() =>
				run(() => setShortlisted({ data: { playerId, saved: !saved } }))
			}
			className="grid shrink-0 place-items-center size-9 rounded-full border border-hair mr-4 text-muted-foreground transition-colors cursor-pointer sm:mr-0 aria-pressed:border-primary aria-pressed:text-primary disabled:opacity-50"
		>
			<Icon name="save" className="size-4" />
		</button>
	);
}
export function ScoutLists({
	locale,
	current,
}: {
	locale: Locale;
	current: SavedSearchQuery | null;
}) {
	const t = scoutingMessages[locale];
	const shortlist = useQuery(shortlistOptions());
	const searches = useQuery(savedSearchesOptions());
	const { busy, error, run } = useAction(locale);
	const [name, setName] = useState("");
	return (
		<section className="space-y-6 mt-8 px-4 sm:px-0">
			<div className="space-y-3">
				<h2 className="font-oswald text-lg font-bold tracking-wide uppercase">
					{t.searches}
				</h2>
				{current && (
					<form
						className="flex gap-2"
						onSubmit={async (event) => {
							event.preventDefault();
							const ok = await run(() =>
								saveSearch({ data: { name, search: current } }),
							);
							if (ok) setName("");
						}}
					>
						<label className="sr-only" htmlFor="saved-search-name">
							{t.searchName}
						</label>
						<input
							id="saved-search-name"
							className="w-full h-10 rounded-md border border-hair outline-none px-3 bg-transparent text-[14px] focus:border-primary"
							placeholder={t.searchName}
							value={name}
							maxLength={64}
							required
							onChange={(e) => setName(e.target.value)}
						/>
						<Button type="submit" disabled={busy || !name.trim()}>
							{t.saveSearch}
						</Button>
					</form>
				)}
				{error && (
					<p role="alert" className="text-sm text-destructive">
						{error}
					</p>
				)}
				{searches.data && !searches.data.length && (
					<p className="text-sm text-muted-foreground">{t.searchesEmpty}</p>
				)}
				{searches.data && searches.data.length > 0 && (
					<ul className="divide-y divide-hair border-y border-hair">
						{searches.data.map((saved) => (
							<li key={saved.id} className="flex items-center gap-2 py-2">
								<Link
									to="/$locale/scouting"
									params={{ locale }}
									search={saved.search}
									className="flex-1 min-w-0 truncate font-medium text-[14px] hover:underline"
								>
									{saved.name}
								</Link>
								{saved.alerts !== null && (
									<Button
										variant={saved.alerts ? "default" : "outline"}
										size="sm"
										aria-pressed={saved.alerts}
										aria-label={t.alertsFor(saved.name)}
										disabled={busy}
										onClick={() =>
											run(() =>
												setSavedSearchAlerts({
													data: { id: saved.id, enabled: !saved.alerts },
												}),
											)
										}
									>
										{t.alerts}
									</Button>
								)}
								<Button
									variant="outline"
									size="sm"
									disabled={busy}
									onClick={() =>
										run(() => removeSavedSearch({ data: { id: saved.id } }))
									}
								>
									{t.deleteSearch}
								</Button>
							</li>
						))}
					</ul>
				)}
				{searches.data?.some((saved) => saved.alerts !== null) && (
					<p className="text-sm text-muted-foreground">{t.alertsHint}</p>
				)}
			</div>
			<div className="space-y-3">
				<h2 className="font-oswald text-lg font-bold tracking-wide uppercase">
					{t.shortlist}
				</h2>
				{shortlist.data && !shortlist.data.users.length && (
					<p className="text-sm text-muted-foreground">{t.shortlistEmpty}</p>
				)}
				{shortlist.data && shortlist.data.users.length > 0 && (
					<div className="divide-y divide-hair border-y border-hair -mx-4 sm:mx-0">
						{shortlist.data.users.map((user) => (
							<ExploreUserRow
								key={user.id}
								user={user}
								locale={locale}
								action={<ShortlistToggle playerId={user.id} locale={locale} />}
							/>
						))}
					</div>
				)}
			</div>
		</section>
	);
}
