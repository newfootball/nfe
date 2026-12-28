import { expect, test } from "bun:test";
import { redact } from "../scripts/safety-diagnostics";

test("redacts raw, URL-encoded and base64-wrapped secrets only", () => {
	const secret = "synthetic+secret/value==";
	const body = Buffer.from(JSON.stringify({ password: secret })).toString(
		"base64",
	);
	const harmless = Buffer.from("a perfectly harmless request body").toString(
		"base64",
	);
	const clean = redact(
		`${secret} ${encodeURIComponent(secret)} ${body} ${harmless}`,
		[secret],
	);
	expect(clean).toBe(`[REDACTED] [REDACTED] [REDACTED] ${harmless}`);
});
