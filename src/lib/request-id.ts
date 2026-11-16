import { createIsomorphicFn } from "@tanstack/react-start";
import { getRequestHeader } from "@tanstack/react-start/server";
import { documentRequestId } from "./error-tracking";

const requestIdPattern = /^[A-Za-z0-9-]{1,64}$/;

// The production entry forwards its X-Request-Id to the app; the shell renders
// it so browser error reports can be matched with the server logs.
export const currentRequestId = createIsomorphicFn()
	.server(() => {
		const value = getRequestHeader("x-request-id");
		return value && requestIdPattern.test(value) ? value : undefined;
	})
	.client(() => documentRequestId());
