import { createFileRoute } from "@tanstack/react-router";
import { permanentRedirect } from "../lib/legacy-redirect";

export const Route = createFileRoute("/splash/continue")({
	server: { handlers: { GET: () => permanentRedirect("/") } },
});
