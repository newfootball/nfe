import "@tanstack/react-start/server-only";
import {
	createCipheriv,
	createECDH,
	createPrivateKey,
	hkdfSync,
	randomBytes,
	sign,
} from "node:crypto";
import type { VapidConfig, VapidKeys } from "../../server/web-push-env";
import { isPushEndpoint } from "./push-input";

// Web Push without a third-party client: RFC 8291 (aes128gcm payload) and
// RFC 8292 (VAPID). Keys use the usual base64url raw formats.
const b64 = (value: Uint8Array) => Buffer.from(value).toString("base64url");
const raw = (value: string) => Buffer.from(value, "base64url");
const RECORD_SIZE = 4096;

export type PushTarget = { endpoint: string; p256dh: string; auth: string };
export {
	type VapidConfig,
	type VapidKeys,
	vapidConfig,
	vapidKeysValid,
	vapidSubjectValid,
} from "../../server/web-push-env";

export function generateVapidKeys(): VapidKeys {
	const ecdh = createECDH("prime256v1");
	ecdh.generateKeys();
	return {
		publicKey: b64(ecdh.getPublicKey()),
		privateKey: b64(ecdh.getPrivateKey()),
	};
}

export function vapidAuthorization(
	endpoint: string,
	config: VapidConfig,
	now = Date.now(),
) {
	const pub = raw(config.publicKey);
	const key = createPrivateKey({
		key: {
			kty: "EC",
			crv: "P-256",
			d: config.privateKey,
			x: b64(pub.subarray(1, 33)),
			y: b64(pub.subarray(33, 65)),
		},
		format: "jwk",
	});
	const part = (value: object) =>
		Buffer.from(JSON.stringify(value)).toString("base64url");
	const unsigned = `${part({ typ: "JWT", alg: "ES256" })}.${part({
		aud: new URL(endpoint).origin,
		exp: Math.floor(now / 1000) + 12 * 3600,
		sub: config.subject,
	})}`;
	const signature = sign("sha256", Buffer.from(unsigned), {
		key,
		dsaEncoding: "ieee-p1363",
	});
	return `vapid t=${unsigned}.${b64(signature)}, k=${config.publicKey}`;
}

// Deterministic seams (salt, sender key) exist for the RFC 8291 test vector only.
export function encryptPushPayload(
	target: Pick<PushTarget, "p256dh" | "auth">,
	plaintext: Uint8Array,
	seed: { salt?: Uint8Array; senderPrivateKey?: Uint8Array } = {},
) {
	const receiver = raw(target.p256dh),
		secret = raw(target.auth);
	if (receiver.length !== 65 || receiver[0] !== 4 || secret.length !== 16)
		throw new Error("Invalid push subscription keys");
	if (plaintext.length > RECORD_SIZE - 17 - 86)
		throw new Error("Push payload too large");
	const salt = Buffer.from(seed.salt ?? randomBytes(16)),
		sender = createECDH("prime256v1");
	if (seed.senderPrivateKey) sender.setPrivateKey(seed.senderPrivateKey);
	else sender.generateKeys();
	const senderPublic = sender.getPublicKey(),
		shared = sender.computeSecret(receiver);
	const ikm = Buffer.from(
		hkdfSync(
			"sha256",
			shared,
			secret,
			Buffer.concat([Buffer.from("WebPush: info\0"), receiver, senderPublic]),
			32,
		),
	);
	const derive = (info: string, length: number) =>
		Buffer.from(hkdfSync("sha256", ikm, salt, Buffer.from(info), length));
	const cipher = createCipheriv(
		"aes-128-gcm",
		derive("Content-Encoding: aes128gcm\0", 16),
		derive("Content-Encoding: nonce\0", 12),
	);
	const record = Buffer.concat([
		cipher.update(Buffer.concat([plaintext, Buffer.from([2])])),
		cipher.final(),
		cipher.getAuthTag(),
	]);
	const header = Buffer.alloc(21);
	salt.copy(header, 0);
	header.writeUInt32BE(RECORD_SIZE, 16);
	header.writeUInt8(senderPublic.length, 20);
	return Buffer.concat([header, senderPublic, record]);
}

export type PushOutcome = "sent" | "expired" | "failed";
// 404/410: the push service dropped the subscription, so the caller deletes it.
export async function sendWebPush(
	target: PushTarget,
	payload: object,
	config: VapidConfig,
	fetcher: typeof fetch = fetch,
	timeoutMs = 5000,
): Promise<PushOutcome> {
	if (!isPushEndpoint(target.endpoint)) return "expired";
	const body = encryptPushPayload(target, Buffer.from(JSON.stringify(payload)));
	try {
		const response = await fetcher(target.endpoint, {
			method: "POST",
			redirect: "error",
			signal: AbortSignal.timeout(timeoutMs),
			headers: {
				Authorization: vapidAuthorization(target.endpoint, config),
				"Content-Encoding": "aes128gcm",
				"Content-Type": "application/octet-stream",
				TTL: "86400",
				Urgency: "normal",
			},
			body,
		});
		await response.body?.cancel();
		if (response.status === 404 || response.status === 410) return "expired";
		return response.ok ? "sent" : "failed";
	} catch {
		return "failed";
	}
}
