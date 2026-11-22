import type { PublicPost } from "./feed-contract";
export type InteractionState = {
	postId: string;
	viewerId: string | null;
	liked: boolean;
	favorited: boolean;
	likes: number;
	comments: number;
};
// Return-only integration contract for #58. No outbox or durable delivery is claimed.
export type InteractionEvent = {
	version: 1;
	type:
		| "LIKE_CREATED"
		| "LIKE_REMOVED"
		| "COMMENT_CREATED"
		| "COMMENT_REMOVED"
		| "FAVORITE_CREATED"
		| "FAVORITE_REMOVED";
	eventId: string;
	actorId: string;
	recipientId: string;
	postId: string;
	entityId: string;
	occurredAt: string;
};
export type InteractionChange = {
	state: InteractionState;
	event: InteractionEvent | null;
};
type PublicComment = {
	id: string;
	content: string;
	createdAt: string;
	author: { id: string; name: string | null; image: string | null };
	canDelete: boolean;
};
export type CommentPage = {
	viewerId: string | null;
	comments: PublicComment[];
	nextCursor: string | null;
};
export type FavoritePage = {
	viewerId: string;
	posts: PublicPost[];
	nextCursor: string | null;
};
export function optimisticInteraction(
	state: InteractionState,
	kind: "like" | "favorite",
	active: boolean,
): InteractionState {
	if (kind === "favorite") return { ...state, favorited: active };
	return {
		...state,
		liked: active,
		likes: Math.max(0, state.likes + Number(active) - Number(state.liked)),
	};
}
const RELATIVE_UNITS = [
	["day", 86_400_000],
	["hour", 3_600_000],
	["minute", 60_000],
] as const;
export function commentAge(iso: string, locale: string, now = Date.now()) {
	const elapsed = Math.max(0, now - Date.parse(iso)),
		at = new Date(iso);
	if (elapsed >= 7 * 86_400_000)
		return new Intl.DateTimeFormat(locale, {
			day: "numeric",
			month: "short",
			...(at.getFullYear() === new Date(now).getFullYear()
				? {}
				: { year: "numeric" }),
		}).format(at);
	const format = new Intl.RelativeTimeFormat(locale, {
		numeric: "auto",
		style: "short",
	});
	if (elapsed < 60_000) return format.format(0, "second");
	const [unit, size] =
		RELATIVE_UNITS.find(([, ms]) => elapsed >= ms) ?? RELATIVE_UNITS[2];
	return format.format(-Math.floor(elapsed / size), unit);
}
export function commentFullDate(iso: string, locale: string) {
	return new Intl.DateTimeFormat(locale, {
		dateStyle: "long",
		timeStyle: "short",
	}).format(new Date(iso));
}
