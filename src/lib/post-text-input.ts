import { z } from "zod/mini";
import { FeedIdSchema } from "./feed-input";
import { makeCursor, validate } from "./input";

const limit = z.int().check(z.gte(1), z.lte(20));
export const PostStatusSchema = z.nullable(
	z.enum(["DRAFT", "PUBLISHED", "PENDING", "REJECTED", "ARCHIVED"]),
);
export const OwnPostsSchema = z.strictObject({
	limit: z._default(limit, 10),
	cursor: z._default(z.nullable(z.string().check(z.maxLength(2000))), null),
});
const OwnPostSchema = z.strictObject({ id: FeedIdSchema });
export const EditPostTextSchema = z.strictObject({
	id: FeedIdSchema,
	expectedRevision: z.string().check(z.regex(/^[a-f0-9]{64}$/)),
	title: z.string().check(z.trim(), z.minLength(1), z.maxLength(200)),
	description: z.string().check(z.trim(), z.maxLength(10000)),
});
const OwnCursorSchema = z.strictObject({
	v: z.literal(1),
	owner: FeedIdSchema,
	limit,
	time: z.iso.datetime({ precision: 3 }),
	id: FeedIdSchema,
});
export const ownPostsSearch = (
	search: Record<string, unknown>,
): { cursor?: string } => {
	const result = OwnPostsSchema.safeParse({
		limit: 10,
		cursor: typeof search.cursor === "string" ? search.cursor : null,
	});
	return result.success && result.data.cursor
		? { cursor: result.data.cursor }
		: {};
};
export type OwnPostsInput = z.infer<typeof OwnPostsSchema>;
export type EditPostTextInput = z.infer<typeof EditPostTextSchema>;
export const validateOwnPosts = (v: unknown) => validate(OwnPostsSchema, v);
export const validateOwnPost = (v: unknown) => validate(OwnPostSchema, v);
export const validatePostText = (v: unknown) => validate(EditPostTextSchema, v);
const cursor = makeCursor(
	OwnCursorSchema,
	(c, { input, owner }: { input: OwnPostsInput; owner: string }) =>
		c.owner === owner && c.limit === input.limit,
);
export const ownCursor = (
	owner: string,
	limit: number,
	time: string,
	id: string,
) => cursor.encode({ v: 1, owner, limit, time, id });
export const parseOwnCursor = (input: OwnPostsInput, owner: string) =>
	cursor.decode(input.cursor, { input, owner });
