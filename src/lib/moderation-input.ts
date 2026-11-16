import { z } from "zod";
import { ProfileIdSchema, validate } from "./profile-input";

const id = ProfileIdSchema.shape.id;
export const SIGNAL_REASONS = [
	"INAPPROPRIATE",
	"SPAM",
	"OFFENSIVE",
	"MISLEADING",
	"OTHER",
] as const;
export const SIGNAL_STATUSES = ["PENDING", "REVIEWED", "DISMISSED"] as const;
// Kept aligned with tools/appwrite-schema/schema.mts PostStatus.
export const POST_STATUSES = [
	"PUBLISHED",
	"PENDING",
	"DRAFT",
	"REJECTED",
	"ARCHIVED",
] as const;
export const ADMIN_LISTS = ["reports", "posts", "users"] as const;
export const ADMIN_VIEWS = [
	...ADMIN_LISTS,
	"verifications",
	"accounts",
] as const;
export const ReportSchema = z.strictObject({
	postId: id,
	reason: z.enum(SIGNAL_REASONS),
	details: z.string().trim().max(65535).default(""),
});
const adminPage = {
	q: z.string().trim().max(128).default(""),
	status: z
		.enum([...new Set([...SIGNAL_STATUSES, ...POST_STATUSES])] as [
			string,
			...string[],
		])
		.default("PENDING"),
	cursor: id.nullable().default(null),
};
const statusMatchesKind = (v: { kind: string; status: string }) =>
	v.kind === "posts"
		? (POST_STATUSES as readonly string[]).includes(v.status)
		: v.kind !== "reports" ||
			(SIGNAL_STATUSES as readonly string[]).includes(v.status);
export const AdminPageSchema = z
	.strictObject({ kind: z.enum(ADMIN_LISTS), ...adminPage })
	.refine(statusMatchesKind);
export const AdminViewSchema = z
	.strictObject({ kind: z.enum(ADMIN_VIEWS), ...adminPage })
	.refine(statusMatchesKind);
export const PostDecisionSchema = z.strictObject({
	postId: id,
	operation: z.enum(["reject", "restore"]),
	postVersion: z.iso.datetime({ precision: 3, offset: true }),
});
export const DecisionSchema = z.strictObject({
	signalId: id,
	postId: id,
	operation: z.enum(["review", "dismiss", "reject"]),
	signalVersion: z.iso.datetime({ precision: 3, offset: true }),
	postVersion: z.iso.datetime({ precision: 3, offset: true }),
});
export const validateReport = (v: unknown) => validate(ReportSchema, v);
export const validateAdminPage = (v: unknown) => validate(AdminPageSchema, v);
export const validateDecision = (v: unknown) => validate(DecisionSchema, v);
export const validatePostDecision = (v: unknown) =>
	validate(PostDecisionSchema, v);
export type ReportInput = z.infer<typeof ReportSchema>;
export type AdminPageInput = z.infer<typeof AdminPageSchema>;
export type AdminViewInput = z.infer<typeof AdminViewSchema>;
export type PostDecisionInput = z.infer<typeof PostDecisionSchema>;
export type DecisionInput = z.infer<typeof DecisionSchema>;
