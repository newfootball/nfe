import type { SIGNAL_REASONS } from "./moderation-input";
import type { ContentReportStatus, ContentReportTarget } from "./safety-input";

/** One account can block at most this many accounts. */
export const BLOCK_LIMIT = 1000;
/** Excerpt of the reported comment or message kept for admins. */
export const REPORT_EXCERPT = 500;
export type BlockState = { targetId: string; blocked: boolean };
export type BlockedAccount = {
	id: string;
	name: string | null;
	image: string | null;
	createdAt: string;
};
export type BlockPage = {
	viewerId: string;
	accounts: BlockedAccount[];
	nextCursor: string | null;
};
export type ContentReportResult = { created: boolean; limited: boolean };
export type ContentReportDTO = {
	id: string;
	targetType: ContentReportTarget;
	targetId: string;
	targetUserId: string;
	userId: string | null;
	reason: (typeof SIGNAL_REASONS)[number];
	details: string | null;
	excerpt: string | null;
	status: ContentReportStatus;
	createdAt: string;
	version: string;
};
export const reportExcerpt = (value: unknown) =>
	typeof value === "string" && value.trim()
		? value.trim().slice(0, REPORT_EXCERPT)
		: null;
