import { afterEach, expect, mock, test } from "bun:test";

mock.module("@tanstack/react-start/server-only", () => ({}));
const { purgeConfig } = await import(
	"../src/lib/post-lifecycle-storage.server"
);

const production = {
	B2_APPLICATION_KEY_ID: "id",
	B2_APPLICATION_KEY: "key",
	B2_BUCKET_NAME: "nfe-media",
	B2_REGION: "eu-central-003",
	B2_ENDPOINT: "https://s3.eu-central-003.backblazeb2.com",
	START_MEDIA_PREFIX: "media/",
	START_APPWRITE_ENDPOINT: "https://appwrite.example.com/v1",
	START_APPWRITE_PROJECT: "project",
};
const keys = [
	...Object.keys(production),
	"START_LIFECYCLE_SYNTHETIC_PROJECT",
	"START_LIFECYCLE_SYNTHETIC_PREFIX",
];
const saved = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
const use = (env: Record<string, string>) => {
	for (const k of keys) delete process.env[k];
	Object.assign(process.env, env);
};
afterEach(() => {
	for (const [k, v] of Object.entries(saved))
		if (v === undefined) delete process.env[k];
		else process.env[k] = v;
});

test("purge is allowed on a production configuration without synthetic switches", () => {
	use(production);
	const c = purgeConfig();
	expect(c.B2_BUCKET_NAME).toBe("nfe-media");
	expect(c.START_MEDIA_PREFIX).toBe("media/");
});

test("purge refuses a storage configuration without a media prefix", () => {
	use({ ...production, START_MEDIA_PREFIX: "" });
	expect(() => purgeConfig()).toThrow();
});
