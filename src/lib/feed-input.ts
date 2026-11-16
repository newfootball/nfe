import { z } from "zod/mini";
import { PlaceIdSchema } from "./geo-contract";

export const FeedIdSchema = z
	.string()
	.check(z.regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,35}$/));
export const foldSearch = (value: string) =>
	value.normalize("NFC").toLocaleLowerCase("fr");
export const SearchTextSchema = z.pipe(
	z.string().check(z.maxLength(128)),
	z.transform((v: string) => foldSearch(v.trim())),
);
export const FeedRequestSchema = z.strictObject({
	authorId: z.optional(FeedIdSchema),
	q: z._default(SearchTextSchema, ""),
	limit: z._default(z.int().check(z.gte(1), z.lte(20)), 10),
	cursor: z._default(z.nullable(z.string().check(z.maxLength(2500))), null),
});
export const ExploreRequestSchema = z.strictObject({
	q: z._default(SearchTextSchema, ""),
	tab: z._default(z.enum(["top", "users", "posts"]), "top"),
	city: z.optional(PlaceIdSchema),
});
export const DetailRequestSchema = z.strictObject({ id: FeedIdSchema });
export type FeedRequest = z.infer<typeof FeedRequestSchema>;
export type ExploreRequest = z.infer<typeof ExploreRequestSchema>;
const CursorSchema = z.strictObject({
	v: z.literal(1),
	filter: z.string().check(z.maxLength(1000)),
	time: z.nullable(z.iso.datetime({ precision: 3 })),
	id: FeedIdSchema,
});
export type FeedCursor = z.infer<typeof CursorSchema>;
export function filterIdentity(input: FeedRequest) {
	return JSON.stringify([
		"PUBLISHED",
		input.authorId ?? null,
		input.q,
		input.q ? "publishedAt" : "createdAt",
		input.limit,
	]);
}
export function encodeCursor(
	input: FeedRequest,
	time: string | null,
	id: string,
) {
	return encodeURIComponent(
		JSON.stringify({ v: 1, filter: filterIdentity(input), time, id }),
	);
}
export function decodeCursor(input: FeedRequest): FeedCursor | null {
	if (!input.cursor) return null;
	const cursor = CursorSchema.parse(
		JSON.parse(decodeURIComponent(input.cursor)),
	);
	if (
		cursor.filter !== filterIdentity(input) ||
		(!input.q && cursor.time === null)
	)
		throw new Error("Invalid cursor filter");
	return cursor;
}
