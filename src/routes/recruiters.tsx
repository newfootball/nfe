import { createFileRoute } from "@tanstack/react-router";
import { preferredLocaleRedirect } from "../lib/public-locale";
export const Route = createFileRoute("/recruiters")(preferredLocaleRedirect());
