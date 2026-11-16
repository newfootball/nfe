import { createServerFn } from "@tanstack/react-start";
import { reinstateAccount, suspendAccount } from "./account-suspension.server";
import {
	validateReinstate,
	validateSuspend,
} from "./account-suspension-contract";
import { createReport, decidePost, decideReport } from "./moderation.server";
import { dashboard, listAdmin } from "./moderation-admin.server";
import {
	validateAdminPage,
	validateDecision,
	validatePostDecision,
	validateReport,
} from "./moderation-input";
export const getModerationDashboard = createServerFn({ method: "GET" }).handler(
	() => dashboard(),
);
export const getAdminPage = createServerFn({ method: "GET" })
	.validator(validateAdminPage)
	.handler(({ data }) => listAdmin(data));
export const reportPost = createServerFn({ method: "POST" })
	.validator(validateReport)
	.handler(({ data }) => createReport(data));
export const moderateReport = createServerFn({ method: "POST" })
	.validator(validateDecision)
	.handler(({ data }) => decideReport(data));
export const moderatePost = createServerFn({ method: "POST" })
	.validator(validatePostDecision)
	.handler(({ data }) => decidePost(data));
export const suspendUser = createServerFn({ method: "POST" })
	.validator(validateSuspend)
	.handler(({ data }) => suspendAccount(data));
export const reinstateUser = createServerFn({ method: "POST" })
	.validator(validateReinstate)
	.handler(({ data }) => reinstateAccount(data));
