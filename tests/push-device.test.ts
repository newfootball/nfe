import { expect, test } from "bun:test";
import {
	needsHomeScreenInstall,
	releasePushDevice,
} from "../src/lib/push-device";
import { validatePushForget } from "../src/lib/push-input";

const endpoint = "https://fcm.googleapis.com/fcm/send/device";
function device() {
	const calls: string[] = [];
	return {
		calls,
		subscription: {
			endpoint,
			unsubscribe: async () => (calls.push("unsubscribe"), true),
		},
	};
}

test("sign-out releases the server row, then the browser subscription", async () => {
	const d = device();
	await releasePushDevice({
		subscription: async () => d.subscription,
		forget: async (value) => d.calls.push(`forget:${value}`),
	});
	expect(d.calls).toEqual([`forget:${endpoint}`, "unsubscribe"]);
});

test("a failed server release still unsubscribes the browser", async () => {
	const d = device();
	await releasePushDevice({
		subscription: async () => d.subscription,
		forget: async () => {
			throw new Error("offline");
		},
	});
	expect(d.calls).toEqual(["unsubscribe"]);
});

test("no subscription or a broken push stack never throws", async () => {
	let forgot = false;
	const forget = async () => {
		forgot = true;
	};
	await releasePushDevice({ subscription: async () => null, forget });
	await releasePushDevice({
		subscription: async () => {
			throw new Error("no service worker");
		},
		forget,
	});
	await releasePushDevice({
		subscription: async () => ({
			endpoint,
			unsubscribe: async () => {
				throw new Error("denied");
			},
		}),
		forget,
	});
	expect(forgot).toBe(true);
});

test("a hanging release is capped so sign-out is never blocked", async () => {
	const started = Date.now();
	await releasePushDevice(
		{ subscription: () => new Promise(() => {}), forget: async () => {} },
		50,
	);
	expect(Date.now() - started).toBeLessThan(1000);
});

test("forget input carries only an allowlisted endpoint", () => {
	expect(validatePushForget({ endpoint }).valid).toBe(true);
	expect(validatePushForget({ endpoint, viewerId: "b" }).valid).toBe(false);
	expect(validatePushForget({ endpoint: "https://evil.test/x" }).valid).toBe(
		false,
	);
});

test("only iOS outside the home screen app is asked to install", () => {
	const iphone = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X)",
		mac = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
		android = "Mozilla/5.0 (Linux; Android 16)";
	const needs = (
		userAgent: string,
		maxTouchPoints: number,
		standalone?: boolean,
	) => needsHomeScreenInstall({ userAgent, maxTouchPoints, standalone });
	expect(needs(iphone, 5, false)).toBe(true);
	expect(needs(mac, 5, false)).toBe(true);
	expect(needs(iphone, 5, true)).toBe(false);
	expect(needs(mac, 0)).toBe(false);
	expect(needs(android, 5)).toBe(false);
});
