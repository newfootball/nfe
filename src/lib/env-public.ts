import { z } from "zod/mini";

// Only explicitly selected public variables may enter isomorphic code.
export const publicEnv = z
	.object({
		VITE_APP_NAME: z._default(
			z.string().check(z.trim(), z.minLength(1)),
			"Next Football Experience",
		),
	})
	.parse({ VITE_APP_NAME: import.meta.env.VITE_APP_NAME });
