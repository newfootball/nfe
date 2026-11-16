import { createServerFn } from "@tanstack/react-start";
import {
	readOwnAccountExport,
	requestOwnAccountExport,
} from "./account-export.server";
import { validateEmpty } from "./profile-input";

export const requestAccountExport = createServerFn({ method: "POST" })
	.validator(validateEmpty)
	.handler(() => requestOwnAccountExport());
export const accountExportStatus = createServerFn({ method: "GET" }).handler(
	() => readOwnAccountExport(),
);
