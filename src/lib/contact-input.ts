import { z } from "zod/mini";

const singleLine = (min: number, max: number) =>
	z.string().check(
		z.trim(),
		z.minLength(min),
		z.maxLength(max),
		z.refine((value) => !/[\r\n]/.test(value)),
	);

export const contactLimits = {
	name: 100,
	subject: 150,
	message: 5000,
} as const;

export const contactSchema = z.strictObject({
	name: singleLine(2, contactLimits.name),
	email: z.email().check(z.maxLength(254)),
	subject: singleLine(3, contactLimits.subject),
	message: z
		.string()
		.check(z.trim(), z.minLength(10), z.maxLength(contactLimits.message)),
	website: z.string().check(z.maxLength(200)),
	token: z.string().check(z.maxLength(200)),
	challenge: z.string().check(z.maxLength(4096)),
	locale: z.enum(["fr", "en"]),
});

export type ContactInput = z.infer<typeof contactSchema>;
export type ContactError =
	| "invalid"
	| "expired"
	| "challenge"
	| "rate"
	| "unavailable";
export type ContactResult = { ok: true } | { ok: false; error: ContactError };

export function contactInput(
	value: unknown,
): { valid: true; data: ContactInput } | { valid: false } {
	const parsed = z.safeParse(contactSchema, value);
	return parsed.success ? { valid: true, data: parsed.data } : { valid: false };
}

export function looksLikeSpam(text: string) {
	return (text.match(/https?:\/\/|www\./gi)?.length ?? 0) > 3;
}
