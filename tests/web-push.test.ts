import { afterEach, expect, spyOn, test } from "bun:test";
import {
	createDecipheriv,
	createECDH,
	createPublicKey,
	hkdfSync,
	verify,
} from "node:crypto";
import { AppwriteException, type Models, TablesDB } from "node-appwrite";
import { validateRuntimeEnv } from "../server/env";
import {
	cleanup,
	optionalTables,
} from "../src/lib/account-deletion-steps.server";
import { validateNotificationPreferences } from "../src/lib/notification-input";
import {
	PUSH_SUBSCRIPTIONS_PER_ACCOUNT,
	pushDelivered,
	pushPayload,
	pushSubscriptionId,
	removeOwnedSubscription,
} from "../src/lib/notification-push.server";
import { serviceWorker } from "../src/lib/platform-pwa";
import {
	isPushEndpoint,
	validatePushSubscribe,
	validatePushUnsubscribe,
} from "../src/lib/push-input";
import {
	encryptPushPayload,
	generateVapidKeys,
	sendWebPush,
	type VapidConfig,
	vapidAuthorization,
	vapidConfig,
} from "../src/lib/web-push.server";

const b64 = (value: string) => Buffer.from(value, "base64url");
const saved = { ...process.env };
afterEach(() => {
	process.env = { ...saved };
});

// RFC 8291 Appendix A.
const rfc = {
	plaintext: "When I grow up, I want to be a watermelon",
	asPrivate: "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw",
	uaPrivate: "q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94",
	uaPublic:
		"BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
	salt: "DGv6ra1nlYgDCS1FRnbzlw",
	auth: "BTBZMqHH6r4Tts7J_aSIgg",
	body: "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN",
};

function decrypt(body: Buffer, receiverPrivate: Buffer, auth: Buffer) {
	const salt = body.subarray(0, 16),
		idlen = body[20] ?? 0,
		sender = body.subarray(21, 21 + idlen),
		record = body.subarray(21 + idlen);
	const receiver = createECDH("prime256v1");
	receiver.setPrivateKey(receiverPrivate);
	const ikm = Buffer.from(
		hkdfSync(
			"sha256",
			receiver.computeSecret(sender),
			auth,
			Buffer.concat([
				Buffer.from("WebPush: info\0"),
				receiver.getPublicKey(),
				sender,
			]),
			32,
		),
	);
	const derive = (info: string, length: number) =>
		Buffer.from(hkdfSync("sha256", ikm, salt, Buffer.from(info), length));
	const decipher = createDecipheriv(
		"aes-128-gcm",
		derive("Content-Encoding: aes128gcm\0", 16),
		derive("Content-Encoding: nonce\0", 12),
	);
	decipher.setAuthTag(record.subarray(record.length - 16));
	const padded = Buffer.concat([
		decipher.update(record.subarray(0, record.length - 16)),
		decipher.final(),
	]);
	expect(padded.at(-1)).toBe(2);
	return padded.subarray(0, -1).toString();
}

test("aes128gcm payload matches the RFC 8291 vector", () => {
	const body = encryptPushPayload(
		{ p256dh: rfc.uaPublic, auth: rfc.auth },
		Buffer.from(rfc.plaintext),
		{ salt: b64(rfc.salt), senderPrivateKey: b64(rfc.asPrivate) },
	);
	expect(body.toString("base64url")).toBe(rfc.body);
	expect(decrypt(body, b64(rfc.uaPrivate), b64(rfc.auth))).toBe(rfc.plaintext);
});

test("random payload round-trips and rejects malformed keys or oversize bodies", () => {
	const receiver = createECDH("prime256v1");
	receiver.generateKeys();
	const target = {
		p256dh: receiver.getPublicKey().toString("base64url"),
		auth: Buffer.alloc(16, 7).toString("base64url"),
	};
	const body = encryptPushPayload(target, Buffer.from('{"title":"NFE"}'));
	expect(decrypt(body, receiver.getPrivateKey(), b64(target.auth))).toBe(
		'{"title":"NFE"}',
	);
	expect(() =>
		encryptPushPayload({ ...target, auth: "short" }, Buffer.from("x")),
	).toThrow();
	expect(() => encryptPushPayload(target, Buffer.alloc(4096, 1))).toThrow(
		"too large",
	);
});

test("VAPID JWT is ES256-signed for the push service origin", () => {
	const keys = generateVapidKeys();
	const config = { ...keys, subject: "mailto:ops@example.test" };
	const header = vapidAuthorization(
		"https://fcm.googleapis.com/fcm/send/abc",
		config,
		1_700_000_000_000,
	);
	const match = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/.exec(header);
	expect(match).not.toBeNull();
	const [, h, p, s, k] = match as unknown as string[];
	expect(k).toBe(keys.publicKey);
	expect(JSON.parse(b64(h as string).toString())).toEqual({
		typ: "JWT",
		alg: "ES256",
	});
	expect(JSON.parse(b64(p as string).toString())).toEqual({
		aud: "https://fcm.googleapis.com",
		exp: 1_700_000_000 + 12 * 3600,
		sub: "mailto:ops@example.test",
	});
	const pub = b64(keys.publicKey);
	const key = createPublicKey({
		key: {
			kty: "EC",
			crv: "P-256",
			x: pub.subarray(1, 33).toString("base64url"),
			y: pub.subarray(33).toString("base64url"),
		},
		format: "jwk",
	});
	expect(
		verify(
			"sha256",
			Buffer.from(`${h}.${p}`),
			{ key, dsaEncoding: "ieee-p1363" },
			b64(s as string),
		),
	).toBe(true);
});

test("VAPID config is all-or-nothing and validated at startup", () => {
	const keys = generateVapidKeys();
	const env = {
		START_WEB_PUSH_PUBLIC_KEY: keys.publicKey,
		START_WEB_PUSH_PRIVATE_KEY: keys.privateKey,
		START_WEB_PUSH_SUBJECT: "https://nfe.example.test",
	};
	expect(vapidConfig(env)).toEqual({
		publicKey: keys.publicKey,
		privateKey: keys.privateKey,
		subject: "https://nfe.example.test",
	});
	expect(vapidConfig({})).toBeNull();
	expect(vapidConfig({ ...env, START_WEB_PUSH_SUBJECT: "nfe" })).toBeNull();
	expect(
		vapidConfig({
			...env,
			START_WEB_PUSH_PRIVATE_KEY: generateVapidKeys().privateKey,
		}),
	).toBeNull();
	const base = {
		NODE_ENV: "production",
		START_APP_ORIGIN: "https://nfe.example.test",
		START_APPWRITE_ENDPOINT: "https://appwrite.example.test/v1",
	};
	const invalid = (extra: Record<string, string>) => {
		const r = validateRuntimeEnv({ ...base, ...extra });
		return r.ok ? [] : r.problems.invalid;
	};
	const push = (list: string[]) =>
		list.some((item) => item.startsWith("START_WEB_PUSH_*"));
	expect(push(invalid({ START_WEB_PUSH_PUBLIC_KEY: keys.publicKey }))).toBe(
		true,
	);
	expect(push(invalid(env))).toBe(false);
	expect(push(invalid({}))).toBe(false);
});

test("subscription endpoints are limited to browser push services", () => {
	for (const ok of [
		"https://fcm.googleapis.com/fcm/send/abc:def",
		"https://updates.push.services.mozilla.com/wpush/v2/gAAA",
		"https://web.push.apple.com/QK1",
		"https://wns2-par02p.notify.windows.com/w/?token=x",
	])
		expect(isPushEndpoint(ok)).toBe(true);
	for (const bad of [
		"http://fcm.googleapis.com/fcm/send/abc",
		"https://fcm.googleapis.com:8443/fcm/send/abc",
		"https://user:pw@fcm.googleapis.com/fcm/send/abc",
		"https://fcm.googleapis.com.evil.test/x",
		"https://evilpush.apple.com/x",
		"https://127.0.0.1/x",
		"https://appwrite.internal/v1",
		"https://FCM.googleapis.com/x",
		`https://fcm.googleapis.com/${"a".repeat(1024)}`,
		"not a url",
	])
		expect(isPushEndpoint(bad)).toBe(false);
	const keys = {
		p256dh: `B${"A".repeat(86)}`,
		auth: "A".repeat(22),
	};
	const good = {
		viewerId: "a",
		locale: "fr",
		endpoint: "https://fcm.googleapis.com/fcm/send/abc",
		keys,
	};
	expect(validatePushSubscribe(good).valid).toBe(true);
	expect(validatePushSubscribe({ ...good, userId: "b" }).valid).toBe(false);
	expect(
		validatePushSubscribe({ ...good, endpoint: "https://evil.test/x" }).valid,
	).toBe(false);
	expect(
		validatePushSubscribe({ ...good, keys: { ...keys, auth: "short" } }).valid,
	).toBe(false);
	expect(
		validatePushUnsubscribe({ viewerId: "a", endpoint: good.endpoint }).valid,
	).toBe(true);
	expect(
		validateNotificationPreferences({
			viewerId: "a",
			muted: [],
			pushMuted: ["LIKE", "LIKE"],
		}).valid,
	).toBe(false);
	expect(
		validateNotificationPreferences({
			viewerId: "a",
			muted: [],
			pushMuted: ["POST_REJECTED"],
		}).valid,
	).toBe(false);
});

test("sendWebPush maps push service responses and never follows redirects", async () => {
	const config: VapidConfig = {
		...generateVapidKeys(),
		subject: "mailto:ops@example.test",
	};
	const receiver = createECDH("prime256v1");
	receiver.generateKeys();
	const target = {
		endpoint: "https://fcm.googleapis.com/fcm/send/abc",
		p256dh: receiver.getPublicKey().toString("base64url"),
		auth: Buffer.alloc(16, 1).toString("base64url"),
	};
	const seen: RequestInit[] = [];
	const respond = (status: number) =>
		(async (_url: unknown, init?: RequestInit) => {
			seen.push(init ?? {});
			return new Response(null, { status });
		}) as unknown as typeof fetch;
	expect(await sendWebPush(target, { a: 1 }, config, respond(201))).toBe(
		"sent",
	);
	expect(await sendWebPush(target, { a: 1 }, config, respond(410))).toBe(
		"expired",
	);
	expect(await sendWebPush(target, { a: 1 }, config, respond(404))).toBe(
		"expired",
	);
	expect(await sendWebPush(target, { a: 1 }, config, respond(429))).toBe(
		"failed",
	);
	const thrower = (async () => {
		throw new TypeError("network");
	}) as unknown as typeof fetch;
	expect(await sendWebPush(target, { a: 1 }, config, thrower)).toBe("failed");
	expect(seen[0]?.redirect).toBe("error");
	expect(
		(seen[0]?.headers as Record<string, string> | undefined)?.[
			"Content-Encoding"
		],
	).toBe("aes128gcm");
	const count = seen.length;
	expect(
		await sendWebPush(
			{ ...target, endpoint: "https://evil.test/x" },
			{ a: 1 },
			config,
			respond(201),
		),
	).toBe("expired");
	expect(seen.length).toBe(count);
});

function environment() {
	Object.assign(process.env, {
		START_APP_ORIGIN: "http://127.0.0.1:3588",
		START_AUTH_ALLOW_HTTP_LOOPBACK: "true",
		START_APPWRITE_ENDPOINT: "http://127.0.0.1:18158/v1",
		START_APPWRITE_PROJECT: "synthetic-notifications",
		START_APPWRITE_SESSION_KEY: "synthetic-session-only",
		START_APPWRITE_DATABASE: "notification-proof",
		START_APPWRITE_NOTIFICATION_WRITER_KEY: "synthetic-writer-only",
	});
}
function store(pushMuted: string[], subscriptions: Models.DefaultRow[]) {
	const deleted: string[] = [];
	const get = spyOn(TablesDB.prototype, "getRow").mockImplementation(
		async (args) => {
			const ref = args as { tableId: string; rowId: string };
			if (ref.tableId === "schema_versions") return { $id: ref.rowId } as never;
			if (ref.tableId === "notification_push_preferences_v1")
				return { $id: ref.rowId, userId: ref.rowId, muted: pushMuted } as never;
			if (ref.tableId === "profiles")
				return { $id: ref.rowId, isOnboarded: true, name: "Zoé" } as never;
			throw new AppwriteException("missing", 404, "row_not_found");
		},
	);
	const list = spyOn(TablesDB.prototype, "listRows").mockImplementation(
		async () => ({ total: subscriptions.length, rows: subscriptions }) as never,
	);
	const del = spyOn(TablesDB.prototype, "deleteRow").mockImplementation(
		async (args) => {
			deleted.push((args as { rowId: string }).rowId);
			return {} as never;
		},
	);
	return {
		deleted,
		restore() {
			get.mockRestore();
			list.mockRestore();
			del.mockRestore();
		},
	};
}
const subscription = (id: string, userId = "b", locale = "en") =>
	({
		$id: id,
		userId,
		endpoint: `https://fcm.googleapis.com/fcm/send/${id}`,
		p256dh: "p",
		auth: "a",
		locale,
	}) as unknown as Models.DefaultRow;
const notification = (type: string) =>
	({
		$id: "n1",
		recipientId: "b",
		actorId: "a",
		type,
	}) as unknown as Models.DefaultRow;

test("push delivery honours push mutes, always sends moderation and drops expired subscriptions", async () => {
	environment();
	const config: VapidConfig = {
		...generateVapidKeys(),
		subject: "mailto:ops@example.test",
	};
	const db = store(
		["LIKE"],
		[
			subscription("s1"),
			subscription("s2", "b", "fr"),
			subscription("foreign", "c"),
		],
	);
	try {
		const sent: { endpoint: string; body: string }[] = [];
		const send = async (
			target: { endpoint: string },
			payload: { body: string },
		) => {
			sent.push({ endpoint: target.endpoint, body: payload.body });
			return target.endpoint.endsWith("s2")
				? ("expired" as const)
				: ("sent" as const);
		};
		expect(await pushDelivered(notification("LIKE"), { config, send })).toEqual(
			{ sent: 0, expired: 0, failed: 0 },
		);
		expect(sent).toHaveLength(0);
		expect(
			await pushDelivered(notification("COMMENT"), { config, send }),
		).toEqual({ sent: 1, expired: 1, failed: 0 });
		expect(sent.map((s) => s.endpoint)).toEqual([
			"https://fcm.googleapis.com/fcm/send/s1",
			"https://fcm.googleapis.com/fcm/send/s2",
		]);
		expect(sent[0]?.body).toContain("Zoé");
		expect(db.deleted).toEqual(["s2"]);
		await pushDelivered(notification("POST_REJECTED"), {
			config,
			send,
		});
		expect(sent).toHaveLength(4);
		expect(
			await pushDelivered(notification("COMMENT"), { config: null, send }),
		).toEqual({ sent: 0, expired: 0, failed: 0 });
		expect(sent).toHaveLength(4);
	} finally {
		db.restore();
	}
});

test("push payload carries no message content and a local URL", () => {
	const payload = pushPayload("fr", { $id: "n1", type: "MESSAGE" }, "Zoé");
	expect(payload.url).toBe("/fr/notifications");
	expect(payload.tag).toBe("n1");
	expect(payload.body).toContain("Zoé");
	expect(
		pushPayload("en", { $id: "n2", type: "PLAYER_MATCH" }, "Zoé").body,
	).toBe("Zoé matches one of your searches");
	expect(pushSubscriptionId("https://fcm.googleapis.com/a")).toHaveLength(36);
	expect(pushSubscriptionId("https://fcm.googleapis.com/a")).not.toBe(
		pushSubscriptionId("https://fcm.googleapis.com/b"),
	);
	expect(PUSH_SUBSCRIPTIONS_PER_ACCOUNT).toBe(10);
});

test("service worker shows pushes and only opens same-origin paths", () => {
	expect(serviceWorker).toContain('addEventListener("push"');
	expect(serviceWorker).toContain('addEventListener("notificationclick"');
	expect(() => new Function(serviceWorker)).not.toThrow();
	const origin = "https://nfe.example.test";
	const samePath = new Function(
		"self",
		`${/const samePath = [\s\S]*?\n};/.exec(serviceWorker)?.[0]}\nreturn samePath;`,
	)({ location: { origin } }) as (value: unknown) => boolean;
	expect(samePath("/fr/notifications")).toBe(true);
	for (const bad of ["//evil.test/x", "/\\evil.test", "https://evil.test", 1])
		expect(samePath(bad)).toBe(false);
});

test("account deletion erases push preferences and subscriptions", () => {
	const tables = cleanup.map(([table]) => table);
	expect(tables).toContain("notification_push_preferences_v1");
	expect(tables).toContain("push_subscriptions_v1");
	expect(optionalTables.has("push_subscriptions_v1")).toBe(true);
	expect(optionalTables.has("notification_push_preferences_v1")).toBe(true);
});

test("forgetting a device only removes the caller's own subscription", async () => {
	environment();
	const endpointOf = (id: string) =>
		`https://fcm.googleapis.com/fcm/send/${id}`;
	const owners: Record<string, string> = {
		[pushSubscriptionId(endpointOf("mine"))]: "b",
		[pushSubscriptionId(endpointOf("theirs"))]: "c",
	};
	const deleted: string[] = [];
	const get = spyOn(TablesDB.prototype, "getRow").mockImplementation(
		async (args) => {
			const ref = args as { tableId: string; rowId: string };
			if (ref.tableId === "schema_versions") return { $id: ref.rowId } as never;
			const owner = owners[ref.rowId];
			if (owner) return { $id: ref.rowId, userId: owner } as never;
			throw new AppwriteException("missing", 404, "row_not_found");
		},
	);
	const del = spyOn(TablesDB.prototype, "deleteRow").mockImplementation(
		async (args) => {
			deleted.push((args as { rowId: string }).rowId);
			return {} as never;
		},
	);
	try {
		for (const id of ["mine", "theirs", "gone"])
			expect(await removeOwnedSubscription("b", endpointOf(id))).toEqual({
				viewerId: "b",
				subscribed: false,
			});
		expect(deleted).toEqual([pushSubscriptionId(endpointOf("mine"))]);
	} finally {
		get.mockRestore();
		del.mockRestore();
	}
});
