import { createServerFn } from "@tanstack/react-start";
import { issueContactToken, sendContactMessage } from "./contact.server";
import { contactInput } from "./contact-input";

export const getContactToken = createServerFn({ method: "GET" }).handler(() =>
	issueContactToken(),
);
export const submitContact = createServerFn({ method: "POST" })
	.validator((value: unknown) => contactInput(value))
	.handler(({ data }) => sendContactMessage(data));
