import { createServerFn } from "@tanstack/react-start";
import { z } from "zod/mini";
import { readDirectory } from "./directory.server";
import { DirectorySchema } from "./directory-input";
import { publicPageContext } from "./public-pages.server";
export const DirectoryRequestSchema = z.strictObject({
	locale: z.enum(["fr", "en"]),
	query: DirectorySchema,
});
export const getDirectory = createServerFn({ method: "GET" })
	.validator((v: unknown) => DirectoryRequestSchema.parse(v))
	.handler(async ({ data }) => ({
		...(await publicPageContext(data.locale)),
		...(await readDirectory(data.query)),
	}));
