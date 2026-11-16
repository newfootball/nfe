import { z } from "zod/mini";

const locale = z.enum(["fr", "en"]);
const password = z.string().check(z.minLength(8), z.maxLength(256));
export const requestSchema = z.strictObject({
	email: z.email().check(z.maxLength(254)),
	locale,
});
export const resetSchema = z.strictObject({ password, locale });
export const changeSchema = z.strictObject({
	oldPassword: password,
	password,
	locale,
});
export const localeSchema = z.strictObject({ locale });
export function recoveryInput<T>(
	schema: z.core.$ZodType<T>,
	value: unknown,
): { valid: true; data: T } | { valid: false } {
	const parsed = z.safeParse(schema, value);
	return parsed.success ? { valid: true, data: parsed.data } : { valid: false };
}
export const challengeSchema = z.strictObject({
	userId: z.string().check(z.regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,35}$/)),
	secret: z.string().check(z.minLength(1), z.maxLength(512)),
	kind: z.enum(["reset", "verify"]),
	locale,
});
