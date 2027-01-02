import { z } from "zod/mini";
import type { MessageImage } from "./message-image-policy";
import { MessagingIdSchema } from "./messaging-input";

const date = z.pipe(
	z.string().check(z.refine((v) => Number.isFinite(Date.parse(v)))),
	z.transform((v: string) => new Date(v).toISOString()),
);
const MessageRowSchema = z.object({
	$id: MessagingIdSchema,
	fromUserId: MessagingIdSchema,
	toUserId: MessagingIdSchema,
	content: z.string(),
	createdAt: date,
	updatedAt: date,
	readAt: z.nullable(date),
});
export function messageDTO(
	row: unknown,
	viewerId: string,
	image: MessageImage | null = null,
) {
	const { $id, ...message } = MessageRowSchema.parse(row);
	if (message.fromUserId !== viewerId && message.toUserId !== viewerId)
		throw new Error("Not a participant");
	return { id: $id, ...message, image };
}
export type PrivateMessage = ReturnType<typeof messageDTO>;
export type MessagePeer = {
	id: string;
	name: string | null;
	image: string | null;
};
export type Conversation = {
	id: string;
	peer: MessagePeer;
	latest: PrivateMessage;
	unread: number;
};
export type MessagePage = {
	ownerId: string;
	messages: PrivateMessage[];
	// Whether the viewer may attach an image in this conversation.
	images: boolean;
	nextCursor: string | null;
};
export type ConversationPage = {
	ownerId: string;
	conversations: Conversation[];
	nextCursor: string | null;
};
// Contract seam only: #58 must persist/deduplicate and localize delivery. No text or locale here.
export type MessageEvent = {
	version: 1;
	type: "MESSAGE";
	eventId: string;
	actorId: string;
	recipientId: string;
	messageId: string;
	occurredAt: string;
};
export function messageEvent(message: PrivateMessage): MessageEvent {
	return {
		version: 1,
		type: "MESSAGE",
		eventId: `message:${message.id}`,
		actorId: message.fromUserId,
		recipientId: message.toUserId,
		messageId: message.id,
		occurredAt: message.createdAt,
	};
}
export type MessagingError =
	| "unauthorized"
	| "forbidden"
	| "origin"
	| "invalid"
	| "unavailable"
	| "conflict"
	| "rateLimited";
export type MessagingResult<T> =
	{ ok: true; value: T } | { ok: false; error: MessagingError };
export const messagingLivePolling = {
	refetchInterval: 10_000,
	refetchIntervalInBackground: false,
} as const;
