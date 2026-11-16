import { z } from "zod/mini";
import { validate } from "./profile-input";

export const MessagingIdSchema = z
	.string()
	.check(z.regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,35}$/));
export const MessagePageSchema = z.strictObject({
	peerId: z._default(z.nullable(MessagingIdSchema), null),
	q: z._default(z.string().check(z.trim(), z.maxLength(80)), ""),
	cursor: z._default(z.nullable(z.string().check(z.maxLength(2000))), null),
	limit: z._default(z.int().check(z.gte(1), z.lte(30)), 20),
});
export const SendMessageSchema = z.strictObject({
	toUserId: MessagingIdSchema,
	content: z.string().check(z.trim(), z.minLength(1), z.maxLength(2000)),
	requestId: z.uuid(),
});
export const MarkReadSchema = z.strictObject({
	ids: z.array(MessagingIdSchema).check(z.minLength(1), z.maxLength(30)),
});
export const MessageSearchSchema = z.strictObject({
	q: z.string().check(z.trim(), z.minLength(2), z.maxLength(80)),
});
const CursorSchema = z.strictObject({
	v: z.literal(1),
	owner: MessagingIdSchema,
	peerId: z.nullable(MessagingIdSchema),
	q: z.string().check(z.maxLength(80)),
	limit: z.int().check(z.gte(1), z.lte(30)),
	time: z.iso.datetime({ offset: true }),
	id: MessagingIdSchema,
});
export type MessagePageInput = z.infer<typeof MessagePageSchema>;
export type SendMessageInput = z.infer<typeof SendMessageSchema>;
export const validateMessagePage = (v: unknown) =>
	validate(MessagePageSchema, v);
export const validateSendMessage = (v: unknown) =>
	validate(SendMessageSchema, v);
export const validateMarkRead = (v: unknown) => validate(MarkReadSchema, v);
export const validateMessageSearch = (v: unknown) =>
	validate(MessageSearchSchema, v);
export function messageCursor(
	input: MessagePageInput,
	owner: string,
	time: string,
	id: string,
) {
	return encodeURIComponent(
		JSON.stringify({
			v: 1,
			owner,
			peerId: input.peerId,
			q: input.q,
			limit: input.limit,
			time,
			id,
		}),
	);
}
export function parseMessageCursor(input: MessagePageInput, owner: string) {
	if (!input.cursor) return null;
	const c = CursorSchema.parse(JSON.parse(decodeURIComponent(input.cursor)));
	if (
		c.owner !== owner ||
		c.peerId !== input.peerId ||
		c.q !== input.q ||
		c.limit !== input.limit
	)
		throw new Error("Invalid cursor");
	return c;
}
