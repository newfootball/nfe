import { createServerFn } from "@tanstack/react-start";
import { googleLinkStatus, unlinkGoogle } from "./oauth-link.server";
import { validateEmpty } from "./profile-input";
export const getGoogleLink = createServerFn({ method: "GET" }).handler(() =>
	googleLinkStatus(),
);
export const removeGoogleLink = createServerFn({ method: "POST" })
	.validator(validateEmpty)
	.handler(({ data }) => unlinkGoogle(data));
