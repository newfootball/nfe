import { z } from "zod/mini";
import { PlaceIdSchema } from "./geo-contract";
import { FeedIdSchema, makeCursor } from "./input";
import { USER_TYPES } from "./profile-contract";

export const foldSearch = (value: string) =>
	value.normalize("NFC").toLocaleLowerCase("fr");
/** Accent-insensitive form used for club names. */
export const foldPlain = (value: string) =>
	foldSearch(value.normalize("NFD").replace(/\p{M}/gu, "")).slice(0, 128);
export const SearchTextSchema = z.pipe(
	z.string().check(z.maxLength(128)),
	z.transform((v: string) => foldSearch(v.trim())),
);
export const FeedRequestSchema = z.strictObject({
	authorId: z.optional(FeedIdSchema),
	authorType: z.optional(z.enum(USER_TYPES)),
	q: z._default(SearchTextSchema, ""),
	limit: z._default(z.int().check(z.gte(1), z.lte(20)), 10),
	cursor: z._default(z.nullable(z.string().check(z.maxLength(2500))), null),
});
export const ExploreRequestSchema = z.strictObject({
	q: z._default(SearchTextSchema, ""),
	tab: z._default(z.enum(["top", "users", "posts"]), "top"),
	city: z.optional(PlaceIdSchema),
	type: z.optional(z.enum(USER_TYPES)),
	cursor: z._default(z.nullable(z.string().check(z.maxLength(2500))), null),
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
function filterIdentity(input: FeedRequest) {
	return JSON.stringify([
		"PUBLISHED",
		input.authorId ?? null,
		input.q,
		input.q ? "publishedAt" : "createdAt",
		input.limit,
		...(input.authorType ? [input.authorType] : []),
	]);
}
const feedCursor = makeCursor(
	CursorSchema,
	(cursor, input: FeedRequest) =>
		cursor.filter === filterIdentity(input) &&
		(Boolean(input.q) || cursor.time !== null),
);
export function encodeCursor(
	input: FeedRequest,
	time: string | null,
	id: string,
) {
	return feedCursor.encode({ v: 1, filter: filterIdentity(input), time, id });
}
export const decodeCursor = (input: FeedRequest) =>
	feedCursor.decode(input.cursor, input);
// People pages seek on (createdAt, $id) and stay bound to the search they came from.
const PeopleCursorSchema = z.strictObject({
	v: z.literal(1),
	filter: z.string().check(z.maxLength(1000)),
	time: z.iso.datetime({ precision: 3 }),
	id: FeedIdSchema,
});
const peopleFilter = (input: ExploreRequest) =>
	JSON.stringify([
		"people",
		input.q,
		input.city ?? null,
		...(input.type ? [input.type] : []),
	]);
const peopleCursor = makeCursor(
	PeopleCursorSchema,
	(cursor, input: ExploreRequest) => cursor.filter === peopleFilter(input),
);
export const encodePeopleCursor = (
	input: ExploreRequest,
	time: string,
	id: string,
) => peopleCursor.encode({ v: 1, filter: peopleFilter(input), time, id });
export const decodePeopleCursor = (input: ExploreRequest) =>
	peopleCursor.decode(input.cursor, input);
