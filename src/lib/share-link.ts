export type ShareOutcome = "shared" | "copied" | "failed";
type ShareNavigator = {
	share?: (data: { title?: string; url: string }) => Promise<void>;
	clipboard?: { writeText: (text: string) => Promise<void> };
};

export async function shareLink(
	url: string,
	title: string | undefined,
	nav: ShareNavigator,
): Promise<ShareOutcome> {
	if (nav.share)
		try {
			await nav.share(title ? { title, url } : { url });
			return "shared";
		} catch (e) {
			if ((e as { name?: unknown } | null)?.name === "AbortError")
				return "failed";
		}
	if (!nav.clipboard) return "failed";
	try {
		await nav.clipboard.writeText(url);
		return "copied";
	} catch {
		return "failed";
	}
}
