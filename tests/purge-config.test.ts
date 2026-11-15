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
const saved = { ...process.env };
afterEach(() => {
	process.env = { ...saved };
});

test("purge is allowed on a production configuration without synthetic switches", () => {
	process.env = { ...saved, ...production };
	delete process.env.START_LIFECYCLE_SYNTHETIC_PROJECT;
	delete process.env.START_LIFECYCLE_SYNTHETIC_PREFIX;
	const c = purgeConfig();
	expect(c.B2_BUCKET_NAME).toBe("nfe-media");
	expect(c.START_MEDIA_PREFIX).toBe("media/");
});

test("purge refuses a storage configuration without a media prefix", () => {
	process.env = { ...saved, ...production, START_MEDIA_PREFIX: "" };
	expect(() => purgeConfig()).toThrow();
});
