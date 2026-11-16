import { z } from "zod/mini";
// Legacy registry file format, kept only for the one-time import into Appwrite.
export const GOOGLE_ISSUER = "https://accounts.google.com";
/** A Google subject is stored and compared only as visible ASCII. */
export const subjectPattern = /^[\x21-\x7e]{1,255}$/;
export const registrySchema = z
	.strictObject({
		version: z.literal(1),
		sourceDigest: z.string().check(z.regex(/^[a-f0-9]{64}$/)),
		coverageComplete: z.boolean(),
		identities: z.array(
			z.strictObject({
				issuer: z.literal(GOOGLE_ISSUER),
				provider: z.literal("google"),
				subject: z.string().check(z.regex(subjectPattern)),
				userId: z.string().check(z.regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,35}$/)),
			}),
		),
	})
	.check(
		z.superRefine((registry, context) => {
			const subjects = new Set<string>();
			const users = new Set<string>();
			for (const item of registry.identities) {
				if (subjects.has(item.subject) || users.has(item.userId))
					context.addIssue({ code: "custom", message: "Ambiguous registry" });
				subjects.add(item.subject);
				users.add(item.userId);
			}
		}),
	);
