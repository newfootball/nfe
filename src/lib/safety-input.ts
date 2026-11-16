import { z } from "zod/mini";
import { SIGNAL_REASONS, type SIGNAL_STATUSES } from "./moderation-input";
import { ProfileIdSchema, validate } from "./profile-input";

const id = ProfileIdSchema.shape.id;
// Kept aligned with tools/appwrite-schema/safety-v1-contract.mts.
export const CONTENT_REPORT_TARGETS = ["USER", "COMMENT", "MESSAGE"] as const;
export const BlockSchema = z.strictObject({ id, blocked: z.boolean() });
export const BlockListSchema = z.strictObject({
	cursor: z._default(z.nullable(id), null),
});
export const ContentReportSchema = z.strictObject({
	targetType: z.enum(CONTENT_REPORT_TARGETS),
	targetId: id,
	reason: z.enum(SIGNAL_REASONS),
	details: z._default(z.string().check(z.trim(), z.maxLength(2000)), ""),
});
export const ContentDecisionSchema = z.strictObject({
	reportId: id,
	operation: z.enum(["review", "dismiss"]),
	version: z.iso.datetime({ precision: 3, offset: true }),
});
export const validateBlock = (v: unknown) => validate(BlockSchema, v);
export const validateBlockList = (v: unknown) => validate(BlockListSchema, v);
export const validateContentReport = (v: unknown) =>
	validate(ContentReportSchema, v);
export const validateContentDecision = (v: unknown) =>
	validate(ContentDecisionSchema, v);
export type BlockInput = z.infer<typeof BlockSchema>;
export type BlockListInput = z.infer<typeof BlockListSchema>;
export type ContentReportInput = z.infer<typeof ContentReportSchema>;
export type ContentDecisionInput = z.infer<typeof ContentDecisionSchema>;
export type ContentReportTarget = (typeof CONTENT_REPORT_TARGETS)[number];
export type ContentReportStatus = (typeof SIGNAL_STATUSES)[number];
