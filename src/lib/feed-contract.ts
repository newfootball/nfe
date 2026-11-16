import { z } from "zod/mini";
import { canonicalImage, postMediaPath } from "./media-contract";

const isoDate = z.pipe(
	z.string(),
	z.transform((v: string) => new Date(v).toISOString()),
);
const nullableText = z.nullable(z.string());
export const PostRowSchema = z.object({
	$id: z.string(),
	userId: z.string(),
	slug: z.string(),
	title: z.string(),
	description: z.string(),
	type: nullableText,
	status: z.literal("PUBLISHED"),
	createdAt: isoDate,
	updatedAt: isoDate,
	publishedAt: z.nullable(isoDate),
	expiresAt: z.nullable(isoDate),
	matchOpponent: z.nullish(z.string().check(z.minLength(1), z.maxLength(64))),
	matchScoreFor: z.nullish(z.int().check(z.gte(0), z.lte(99))),
	matchScoreAgainst: z.nullish(z.int().check(z.gte(0), z.lte(99))),
	matchMinute: z.nullish(z.int().check(z.gte(0), z.lte(130))),
});
const CountsSchema = z.strictObject({
	likes: z.int().check(z.nonnegative()),
	comments: z.int().check(z.nonnegative()),
});
const AuthorRowSchema = z.object({
	$id: z.string(),
	name: nullableText,
	image: nullableText,
	localisation: nullableText,
	userType: z.string(),
	position: z.array(z.string()),
	isOnboarded: z.literal(true),
	createdAt: z.string(),
	jerseyNumber: z.nullish(z.int().check(z.gte(0), z.lte(99))),
	clubId: z.nullish(z.string().check(z.minLength(1), z.maxLength(36))),
	clubName: z.nullish(z.string().check(z.minLength(1), z.maxLength(128))),
});
export function authorDTO(value: unknown) {
	const r = AuthorRowSchema.parse(value);
	return {
		id: r.$id,
		name: r.name,
		image: safeImage(r.image),
		localisation: r.localisation,
		userType: r.userType,
		position: r.position,
		jerseyNumber: r.jerseyNumber ?? null,
		club:
			r.clubId || r.clubName
				? { id: r.clubId ?? null, name: r.clubName ?? null }
				: null,
	};
}
export function safeImage(value: string | null) {
	return canonicalImage(value);
}
function matchDTO(p: z.infer<typeof PostRowSchema>) {
	if (
		!p.matchOpponent ||
		p.matchScoreFor == null ||
		p.matchScoreAgainst == null
	)
		return null;
	return {
		opponent: p.matchOpponent,
		scoreFor: p.matchScoreFor,
		scoreAgainst: p.matchScoreAgainst,
		minute: p.matchMinute ?? null,
	};
}
export function postDTO(
	value: unknown,
	author: ReturnType<typeof authorDTO>,
	stats: unknown,
) {
	const p = PostRowSchema.parse(value),
		s = CountsSchema.parse(stats);
	if (author.id !== p.userId) throw new Error("Inconsistent post snapshot");
	return {
		id: p.$id,
		userId: p.userId,
		slug: p.slug,
		title: p.title,
		description: p.description,
		type: p.type,
		status: p.status,
		createdAt: p.createdAt,
		updatedAt: p.updatedAt,
		publishedAt: p.publishedAt,
		expiresAt: p.expiresAt,
		author,
		match: matchDTO(p),
		mediaPreview: postMediaPath(p.$id, "thumbnail"),
		_count: { likes: s.likes, comments: s.comments },
	};
}
export type PublicPost = ReturnType<typeof postDTO>;
export type FeedPage = { posts: PublicPost[]; nextCursor: string | null };
export type ExploreUser = ReturnType<typeof authorDTO> & {
	_count: { posts: number; followeds: number };
};
export type ExploreResult = {
	users: ExploreUser[];
	posts: PublicPost[];
	nextCursor: string | null;
};
export type FeedResult<T> =
	| { ok: true; value: T }
	| { ok: false; error: "invalid" | "unavailable" };
