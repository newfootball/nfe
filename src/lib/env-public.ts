import { z } from "zod/mini";

const optional = (value: string | undefined) => value?.trim() || undefined;
const label = z.optional(
	z.string().check(z.regex(/^[A-Za-z0-9._@+-]{1,128}$/)),
);

// Only explicitly selected public variables may enter isomorphic code. The
// GlitchTip browser DSN is public by design: it only allows sending events.
export const publicEnv = z
	.object({
		VITE_APP_NAME: z._default(
			z.string().check(z.trim(), z.minLength(1)),
			"Next Football Experience",
		),
		VITE_GLITCHTIP_DSN: z.catch(
			z.optional(z.url({ protocol: /^https?$/ })),
			undefined,
		),
		VITE_GLITCHTIP_ENVIRONMENT: z.catch(
			z._default(label, "production"),
			"production",
		),
		VITE_RELEASE: z.catch(label, undefined),
	})
	.parse({
		VITE_APP_NAME: import.meta.env.VITE_APP_NAME,
		VITE_GLITCHTIP_DSN: optional(import.meta.env.VITE_GLITCHTIP_DSN),
		VITE_GLITCHTIP_ENVIRONMENT: optional(
			import.meta.env.VITE_GLITCHTIP_ENVIRONMENT,
		),
		VITE_RELEASE: optional(import.meta.env.VITE_RELEASE),
	});
