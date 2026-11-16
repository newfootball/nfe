import { z } from "zod/mini";
import { MUTABLE_NOTIFICATION_TYPES } from "./notification-contract";
import type { Validated } from "./profile-input";

const id = z
	.string()
	.check(
		z.minLength(1),
		z.maxLength(36),
		z.regex(/^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/),
	);
const PageSchema = z.strictObject({
	viewerId: id,
	cursor: z.optional(z.nullable(z.string().check(z.maxLength(1024)))),
});
const MarkSchema = z.discriminatedUnion("mode", [
	z.strictObject({ viewerId: id, mode: z.literal("one"), id }),
	z.strictObject({ viewerId: id, mode: z.literal("all") }),
]);
const DeleteSchema = z.discriminatedUnion("mode", [
	z.strictObject({ viewerId: id, mode: z.literal("one"), id }),
	z.strictObject({ viewerId: id, mode: z.literal("read") }),
]);
const ViewerSchema = z.strictObject({ viewerId: id });
const PreferencesSchema = z.strictObject({
	viewerId: id,
	muted: z.array(z.enum(MUTABLE_NOTIFICATION_TYPES)).check(
		z.maxLength(MUTABLE_NOTIFICATION_TYPES.length),
		z.refine((v) => new Set(v).size === v.length),
	),
});
function validate<T>(schema: z.core.$ZodType<T>, input: unknown): Validated<T> {
	const r = z.safeParse(schema, input);
	return r.success ? { valid: true, data: r.data } : { valid: false };
}
export const validateNotificationPage = (input: unknown) =>
	validate(PageSchema, input);
export const validateNotificationMark = (input: unknown) =>
	validate(MarkSchema, input);
export const validateNotificationDelete = (input: unknown) =>
	validate(DeleteSchema, input);
export const validateNotificationViewer = (input: unknown) =>
	validate(ViewerSchema, input);
export const validateNotificationPreferences = (input: unknown) =>
	validate(PreferencesSchema, input);
export type NotificationDeleteInput = z.infer<typeof DeleteSchema>;
export type NotificationViewerInput = z.infer<typeof ViewerSchema>;
export type NotificationPreferencesInput = z.infer<typeof PreferencesSchema>;
export type NotificationPageInput = z.infer<typeof PageSchema>;
export type NotificationMarkInput = z.infer<typeof MarkSchema>;
