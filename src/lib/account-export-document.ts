import { canonicalImage, mediaPath } from "./media-contract";

type Row = Record<string, unknown> & { $id: string };
type ExportSources = {
	account: Record<string, unknown>;
	profile: Row | null;
	privateProfile: Row | null;
	posts: Row[];
	media: Row[];
	comments: Row[];
	likes: Row[];
	favorites: Row[];
	following: Row[];
	followers: Row[];
	messages: Row[];
	messageImages: Row[];
	shortlist: Row[];
	savedSearches: Row[];
	blocks: Row[];
	reports: Row[];
	truncated: string[];
};

// Allowlists: internal columns (folded search copies, storage locations,
// checksums, moderation scores, leases) never leave the server.
function pick(row: Row, keys: readonly string[]): Record<string, unknown>;
function pick(
	row: Row | null,
	keys: readonly string[],
): Record<string, unknown> | null;
function pick(row: Row | null, keys: readonly string[]) {
	if (!row) return null;
	const out: Record<string, unknown> = { id: row.$id };
	for (const key of keys) out[key] = row[key] ?? null;
	return out;
}
function parseQuery(value: unknown) {
	if (typeof value !== "string") return null;
	try {
		return JSON.parse(value) as unknown;
	} catch {
		return value;
	}
}
const byCreated = (a: Row, b: Row) =>
	String(a.createdAt ?? "").localeCompare(String(b.createdAt ?? ""));

export function buildExportDocument(
	sources: ExportSources,
	origin: string,
	generatedAt: string,
) {
	const link = (path: string) => new URL(path, origin).toString();
	const images = new Map(
		sources.messageImages.map((row) => [row.$id, String(row.assetId)]),
	);
	const profile = pick(sources.profile, [
		"name",
		"biography",
		"position",
		"foot",
		"localisation",
		"cityId",
		"cityCountry",
		"birthYear",
		"jerseyNumber",
		"clubName",
		"userType",
		"isOnboarded",
		"createdAt",
		"updatedAt",
	]);
	if (profile && sources.profile) {
		const image = canonicalImage(
			typeof sources.profile.image === "string" ? sources.profile.image : null,
		);
		profile.image = image ? link(image) : null;
	}
	return {
		format: "nfe-personal-data-export",
		version: 1,
		generatedAt,
		notice:
			"Media links require you to be signed in to NFE as this account and stop working once the media is deleted.",
		truncated: sources.truncated,
		account: sources.account,
		profile,
		privateProfile: pick(sources.privateProfile, [
			"fullName",
			"birthday",
			"gender",
			"license",
			"contract",
			"size",
			"weight",
			"publicFields",
			"jerseyNumber",
			"clubName",
		]),
		posts: [...sources.posts]
			.sort(byCreated)
			.map((post) =>
				pick(post, [
					"slug",
					"title",
					"description",
					"type",
					"status",
					"createdAt",
					"updatedAt",
					"publishedAt",
					"expiresAt",
				]),
			),
		media: [...sources.media]
			.filter((m) => m.state === "READY" || m.state === "ATTACHED")
			.sort(byCreated)
			.map((m) =>
				Object.assign(
					pick(m, ["kind", "postId", "mimetype", "byteSize", "createdAt"]),
					{ link: link(mediaPath(m.$id)) },
				),
			),
		comments: [...sources.comments]
			.sort(byCreated)
			.map((c) => pick(c, ["postId", "content", "createdAt", "updatedAt"])),
		likes: [...sources.likes]
			.sort(byCreated)
			.map((l) => pick(l, ["postId", "createdAt"])),
		favorites: [...sources.favorites]
			.sort(byCreated)
			.map((f) => pick(f, ["postId", "createdAt"])),
		follows: {
			following: [...sources.following]
				.sort(byCreated)
				.map((f) => pick(f, ["followingId", "createdAt"])),
			followers: [...sources.followers]
				.sort(byCreated)
				.map((f) => pick(f, ["followerId", "createdAt"])),
		},
		messages: [...sources.messages].sort(byCreated).map((m) => {
			const assetId = images.get(m.$id);
			return Object.assign(
				pick(m, ["fromUserId", "toUserId", "content", "readAt", "createdAt"]),
				assetId ? { image: link(mediaPath(assetId)) } : {},
			);
		}),
		scouting: {
			shortlist: [...sources.shortlist]
				.sort(byCreated)
				.map((r) => pick(r, ["playerId", "createdAt"])),
			savedSearches: [...sources.savedSearches].sort(byCreated).map((r) =>
				Object.assign(pick(r, ["name", "createdAt"]), {
					query: parseQuery(r.query),
				}),
			),
		},
		blocks: [...sources.blocks]
			.sort(byCreated)
			.map((b) => pick(b, ["blockedId", "createdAt"])),
		// The excerpt quotes the reported person: only what the account wrote leaves.
		reports: [...sources.reports]
			.sort(byCreated)
			.map((r) =>
				pick(r, [
					"targetType",
					"targetId",
					"reason",
					"details",
					"status",
					"createdAt",
				]),
			),
	};
}
