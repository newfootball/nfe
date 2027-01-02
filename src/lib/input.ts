import { z } from "zod/mini";

export const FeedIdSchema = z
	.string()
	.check(z.regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,35}$/));

export type Validated<T> = { valid: true; data: T } | { valid: false };
// Never return Zod issues: they can echo submitted values such as credentials.
export function validate<T>(
	schema: z.core.$ZodType<T>,
	value: unknown,
): Validated<T> {
	const parsed = z.safeParse(schema, value);
	return parsed.success ? { valid: true, data: parsed.data } : { valid: false };
}
// Opaque pagination cursor: a schema-checked JSON payload that is only accepted
// for the request it was issued for (bind decides).
export function makeCursor<S extends z.core.$ZodType, B>(
	schema: S,
	bind: (cursor: z.output<S>, binding: B) => boolean,
) {
	return {
		encode: (value: z.input<S>) => encodeURIComponent(JSON.stringify(value)),
		decode(raw: string | null, binding: B): z.output<S> | null {
			if (!raw) return null;
			const cursor = z.parse(schema, JSON.parse(decodeURIComponent(raw)));
			if (!bind(cursor, binding)) throw new Error("Invalid cursor");
			return cursor;
		},
	};
}
