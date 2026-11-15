import { expect, test } from "bun:test";
import { resolve } from "node:path";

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
const module = resolve(
	import.meta.dir,
	"../src/lib/post-lifecycle-storage.server.ts",
);

async function purge(env: Record<string, string>) {
	const run = Bun.spawn(
		[
			process.execPath,
			"-e",
			`const { purgeConfig } = await import(${JSON.stringify(module)}); try { const c = purgeConfig(); console.log(JSON.stringify({ bucket: c.B2_BUCKET_NAME, prefix: c.START_MEDIA_PREFIX })); } catch { console.log(JSON.stringify({ refused: true })); }`,
		],
		{
			env: { PATH: process.env.PATH ?? "", ...env },
			stdout: "pipe",
			stderr: "pipe",
		},
	);
	expect(await run.exited).toBe(0);
	return JSON.parse((await new Response(run.stdout).text()).trim());
}

test("purge is allowed on a production configuration without synthetic switches", async () => {
	expect(await purge(production)).toEqual({
		bucket: "nfe-media",
		prefix: "media/",
	});
});

test("purge refuses a storage configuration without a media prefix", async () => {
	expect(await purge({ ...production, START_MEDIA_PREFIX: "" })).toEqual({
		refused: true,
	});
});
