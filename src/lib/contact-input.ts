import { z } from "zod";

const singleLine = (min: number, max: number) =>
	z
		.string()
		.trim()
		.min(min)
		.max(max)
		.refine((value) => !/[\r\n]/.test(value));

export const contactLimits = {
	name: 100,
	subject: 150,
	message: 5000,
} as const;

export const contactSchema = z.strictObject({
	name: singleLine(2, contactLimits.name),
	email: z.email().max(254),
	subject: singleLine(3, contactLimits.subject),
	message: z.string().trim().min(10).max(contactLimits.message),
	website: z.string().max(200),
	token: z.string().max(200),
	challenge: z.string().max(4096),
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
	const parsed = contactSchema.safeParse(value);
	return parsed.success ? { valid: true, data: parsed.data } : { valid: false };
}

export function looksLikeSpam(text: string) {
	return (text.match(/https?:\/\/|www\./gi)?.length ?? 0) > 3;
}
