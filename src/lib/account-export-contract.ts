// Personal data export (data portability). The account is always derived from
// the session: a browser never names an owner, a row or a storage location.
export const EXPORT_REQUEST_WINDOW_MS = 24 * 60 * 60_000;
export const EXPORT_AVAILABLE_MS = 7 * 24 * 60 * 60_000;
export const EXPORT_DOWNLOAD_TTL_SECONDS = 60;
export const EXPORT_MAX_ATTEMPTS = 3;
export const EXPORT_LEASE_MS = 5 * 60_000;
export const EXPORT_ROW_CAP = 10_000;
export const EXPORT_STATES = ["QUEUED", "RUNNING", "READY", "FAILED"] as const;
export type ExportState = (typeof EXPORT_STATES)[number];
export type AccountExportStatus = {
	state: ExportState | "NONE" | "EXPIRED";
	id: string | null;
	requestedAt: string | null;
	expiresAt: string | null;
	nextAllowedAt: string | null;
	limited: boolean;
};
export type ExportRow = {
	$id: string;
	state?: unknown;
	requestedAt?: unknown;
	expiresAt?: unknown;
};

const time = (value: unknown) =>
	typeof value === "string" ? Date.parse(value) : Number.NaN;

export function nextAllowedAt(row: ExportRow | null) {
	const requested = row ? time(row.requestedAt) : Number.NaN;
	return Number.isFinite(requested)
		? requested + EXPORT_REQUEST_WINDOW_MS
		: null;
}

export function exportStatus(
	row: ExportRow | null,
	now: number,
	limited = false,
): AccountExportStatus {
	if (!row)
		return {
			state: "NONE",
			id: null,
			requestedAt: null,
			expiresAt: null,
			nextAllowedAt: null,
			limited,
		};
	const state = EXPORT_STATES.find((s) => s === row.state) ?? "FAILED";
	const expires = time(row.expiresAt);
	const next = nextAllowedAt(row);
	return {
		state:
			state === "READY" && !(Number.isFinite(expires) && expires > now)
				? "EXPIRED"
				: state,
		id: row.$id,
		requestedAt: typeof row.requestedAt === "string" ? row.requestedAt : null,
		expiresAt:
			state === "READY" && Number.isFinite(expires)
				? new Date(expires).toISOString()
				: null,
		nextAllowedAt:
			next !== null && next > now ? new Date(next).toISOString() : null,
		limited,
	};
}

export const canRequestExport = (row: ExportRow | null, now: number) => {
	const next = nextAllowedAt(row);
	return next === null || next <= now;
};

export const exportDownloadPath = (id: string) =>
	`/account-export/${encodeURIComponent(id)}`;

export const EXPORT_ID_PATTERN = /^[a-f0-9]{36}$/;
