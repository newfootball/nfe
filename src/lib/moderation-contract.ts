import type { AccountSuspensionDTO } from "./account-suspension-contract";
import type {
	POST_STATUSES,
	SIGNAL_REASONS,
	SIGNAL_STATUSES,
} from "./moderation-input";
import type { ContentReportDTO } from "./safety-contract";
export type ReportDTO = {
	id: string;
	postId: string;
	userId: string;
	reason: (typeof SIGNAL_REASONS)[number];
	details: string | null;
	status: (typeof SIGNAL_STATUSES)[number];
	createdAt: string;
	version: string;
	post: { title: string; status: string | null; version: string } | null;
};
export type AdminUserDTO = {
	id: string;
	name: string | null;
	userType: string;
	isOnboarded: boolean;
	createdAt: string;
	suspension: AccountSuspensionDTO | null;
};
export type AdminPostDTO = {
	id: string;
	title: string;
	userId: string;
	status: (typeof POST_STATUSES)[number];
	createdAt: string;
	publishedAt: string | null;
	spamScore: "NONE" | "SUSPECT" | "SPAM";
	version: string;
};
export type AdminPage = {
	viewerId: string;
	reports: ReportDTO[];
	posts: AdminPostDTO[];
	users: AdminUserDTO[];
	contentReports: ContentReportDTO[];
	nextCursor: string | null;
};
export type AdminDashboard = {
	viewerId: string;
	users: number;
	onboarded: number;
	posts: number;
	published: number;
	rejected: number;
	pending: number;
};
export const spamScore = (count: number) =>
	count >= 10 ? "SPAM" : count >= 5 ? "SUSPECT" : "NONE";
/** At most this many reports per account in a sliding window, all posts together. */
export const REPORT_QUOTA = { count: 10, windowMs: 60 * 60_000 } as const;
export const reportQuotaSince = (now: number) =>
	new Date(now - REPORT_QUOTA.windowMs).toISOString();
export const reportQuotaReached = (recent: number) =>
	recent >= REPORT_QUOTA.count;
