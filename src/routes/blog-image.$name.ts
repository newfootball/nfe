import { createFileRoute } from "@tanstack/react-router";
import { blogImageResponse } from "../lib/blog-images.server";
export const Route = createFileRoute("/blog-image/$name")({
	server: { handlers: { GET: ({ params }) => blogImageResponse(params.name) } },
});
