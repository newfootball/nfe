import { createServerFn } from "@tanstack/react-start";
import {
	BlogArticleSchema,
	BlogPageSchema,
	BlogTermSchema,
} from "./blog-contract";
import { blogArticle, blogForTerm, blogPage } from "./blog-read.server";

export const getBlogPage = createServerFn({ method: "GET" })
	.validator((value: unknown) => BlogPageSchema.parse(value))
	.handler(({ data }) => blogPage(data.locale, data.page));
export const getBlogArticle = createServerFn({ method: "GET" })
	.validator((value: unknown) => BlogArticleSchema.parse(value))
	.handler(({ data }) => blogArticle(data.locale, data.slug));
export const getBlogForTerm = createServerFn({ method: "GET" })
	.validator((value: unknown) => BlogTermSchema.parse(value))
	.handler(({ data }) => blogForTerm(data.locale, data.term));
