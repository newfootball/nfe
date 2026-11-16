import { z } from "zod/mini";
import { validate } from "./input";

// The server POSTs to subscription endpoints: only well-known browser push
// services are accepted, so a member cannot aim the server at another host.
const PUSH_HOSTS = [
	"fcm.googleapis.com",
	"updates.push.services.mozilla.com",
	"web.push.apple.com",
];
const PUSH_HOST_SUFFIXES = [".push.apple.com", ".notify.windows.com"];
export function isPushEndpoint(value: string) {
	let url: URL;
	try {
		url = new URL(value);
	} catch {
		return false;
	}
	const host = url.hostname;
	return (
		url.protocol === "https:" &&
		!url.username &&
		!url.password &&
		!url.port &&
		url.href === value &&
		value.length <= 1024 &&
		(PUSH_HOSTS.includes(host) ||
			PUSH_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix)))
	);
}

const id = z
	.string()
	.check(
		z.minLength(1),
		z.maxLength(36),
		z.regex(/^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/),
	);
const endpoint = z.string().check(z.maxLength(1024), z.refine(isPushEndpoint));
// Uncompressed P-256 point (65 bytes) and 16-byte auth secret, base64url.
const p256dh = z.string().check(z.regex(/^B[A-Za-z0-9_-]{86}$/));
const auth = z.string().check(z.regex(/^[A-Za-z0-9_-]{22}$/));
const SubscribeSchema = z.strictObject({
	viewerId: id,
	locale: z.enum(["fr", "en"]),
	endpoint,
	keys: z.strictObject({ p256dh, auth }),
});
const UnsubscribeSchema = z.strictObject({ viewerId: id, endpoint });
const ForgetSchema = z.strictObject({ endpoint });
export const validatePushSubscribe = (input: unknown) =>
	validate(SubscribeSchema, input);
export const validatePushUnsubscribe = (input: unknown) =>
	validate(UnsubscribeSchema, input);
export const validatePushForget = (input: unknown) =>
	validate(ForgetSchema, input);
export type PushForgetInput = z.infer<typeof ForgetSchema>;
export type PushSubscribeInput = z.infer<typeof SubscribeSchema>;
export type PushUnsubscribeInput = z.infer<typeof UnsubscribeSchema>;
