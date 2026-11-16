import "@tanstack/react-start/server-only";
import { getRequest } from "@tanstack/react-start/server";
import { reportBoundaryFailure } from "../../server/failures";
import { requestIdHeader } from "../../server/request";

function requestId() {
	try {
		return getRequest().headers.get(requestIdHeader) ?? undefined;
	} catch {
		return undefined;
	}
}

// Logs an error a boundary is about to map to "unavailable" and counts it for
// the production error-rate threshold.
export function reportUnexpected(module: string, error: unknown) {
	reportBoundaryFailure(module, error, requestId());
}
