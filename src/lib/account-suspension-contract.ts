import { z } from "zod/mini";
import { ProfileIdSchema, validate } from "./profile-input";

export const SUSPENDED = "SUSPENDED";
export const SUSPENSIONS_TABLE = "account_suspensions";
export const SUSPENSION_EVENTS_TABLE = "account_suspension_events";
/** A fixed-term suspension ends at most this far ahead. */
export const MAX_SUSPENSION_MS = 5 * 365 * 24 * 60 * 60_000;

const id = ProfileIdSchema.shape.id;
const reason = z.string().check(z.trim(), z.minLength(3), z.maxLength(500));
export const SuspendSchema = z.strictObject({
	userId: id,
	reason,
	endsAt: z._default(
		z.nullable(z.iso.datetime({ precision: 3, offset: true })),
		null,
	),
});
export const ReinstateSchema = z.strictObject({
	userId: id,
	reason: z._default(z.string().check(z.trim(), z.maxLength(500)), ""),
});
export const validateSuspend = (v: unknown) => validate(SuspendSchema, v);
export const validateReinstate = (v: unknown) => validate(ReinstateSchema, v);
export type SuspendInput = z.infer<typeof SuspendSchema>;
export type ReinstateInput = z.infer<typeof ReinstateSchema>;

export type AccountSuspensionDTO = {
	reason: string;
	endsAt: string | null;
	suspendedAt: string;
};

/** A fixed-term suspension stops applying once its end date has passed. */
export function suspensionLapsed(endsAt: unknown, now: number) {
	if (typeof endsAt !== "string") return false;
	const end = Date.parse(endsAt);
	return Number.isFinite(end) && end <= now;
}

/** The end date an admin may set: strictly in the future and bounded. */
export function acceptableEnd(endsAt: string | null, now: number) {
	if (endsAt === null) return true;
	const end = Date.parse(endsAt);
	return Number.isFinite(end) && end > now && end - now <= MAX_SUSPENSION_MS;
}
