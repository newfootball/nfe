import { z } from "zod/mini";
import {
	DIRECTORY_CITIES,
	DIRECTORY_POSITIONS,
	DIRECTORY_TYPES,
} from "./directory-catalog";

export {
	DIRECTORY_CITIES,
	DIRECTORY_POSITIONS,
	DIRECTORY_TYPES,
	directoryLabels,
	directoryTitle,
} from "./directory-catalog";
export const DirectorySchema = z
	.strictObject({
		type: z.enum(DIRECTORY_TYPES),
		position: z.optional(z.enum(DIRECTORY_POSITIONS)),
		city: z.optional(z.enum(DIRECTORY_CITIES)),
		page: z._default(z.int().check(z.gte(1), z.lte(50)), 1),
	})
	.check(z.refine((v) => v.type === "players" || (!v.city && !v.position)));
export type DirectoryInput = z.infer<typeof DirectorySchema>;
