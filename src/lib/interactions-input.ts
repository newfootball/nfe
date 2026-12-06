import { z } from "zod/mini";
import { makeCursor, validate } from "./input";
import { ProfileIdSchema } from "./profile-input";

const id = ProfileIdSchema.shape.id;
const cursor = z._default(
	z.nullable(z.string().check(z.maxLength(1500))),
	null,
);
const InteractionTargetSchema = z.strictObject({ id });
const InteractionPairSchema = z.strictObject({
	id,
	kind: z.enum(["like", "favorite"]),
	active: z.boolean(),
});
const CommentCreateSchema = z.strictObject({
	id,
	requestId: z.uuid(),
	content: z.string().check(z.trim(), z.minLength(1), z.maxLength(1000)),
});
const CommentDeleteSchema = z.strictObject({ id, commentId: id });
const InteractionPageSchema = z.strictObject({
	id,
	cursor,
});
export const savedKinds = ["likes", "favorites"] as const;
const SavedPageSchema = z.strictObject({ kind: z.enum(savedKinds), cursor });
export const validateInteractionTarget = (v: unknown) =>
	validate(InteractionTargetSchema, v);
export const validateInteractionPair = (v: unknown) =>
	validate(InteractionPairSchema, v);
export const validateCommentCreate = (v: unknown) =>
	validate(CommentCreateSchema, v);
export const validateCommentDelete = (v: unknown) =>
	validate(CommentDeleteSchema, v);
export const validateInteractionPage = (v: unknown) =>
	validate(InteractionPageSchema, v);
export const validateSavedPage = (v: unknown) => validate(SavedPageSchema, v);
export type PairInput = z.infer<typeof InteractionPairSchema>;
export type CommentInput = z.infer<typeof CommentCreateSchema>;
export type DeleteInput = z.infer<typeof CommentDeleteSchema>;
export type PageInput = z.infer<typeof InteractionPageSchema>;
export type SavedInput = z.infer<typeof SavedPageSchema>;
export type SavedKind = SavedInput["kind"];

const CursorSchema = z.strictObject({
	version: z.literal(1),
	scope: z.string().check(z.maxLength(100)),
	time: z.iso.datetime({ precision: 3 }),
	id: ProfileIdSchema.shape.id,
});
const scoped = makeCursor(
	CursorSchema,
	(cursor, scope: string) => cursor.scope === scope,
);
export const interactionCursor = (scope: string, time: string, id: string) =>
	scoped.encode({
		version: 1,
		scope,
		time: new Date(time).toISOString(),
		id,
	});
export const parseInteractionCursor = (scope: string, value: string | null) =>
	scoped.decode(value, scope);
