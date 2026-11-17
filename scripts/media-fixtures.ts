import assert from "node:assert/strict";
import { chmod, open, rm } from "node:fs/promises";
import { resolve } from "node:path";
import {
	AppwriteException,
	Client,
	Permission,
	Role,
	TablesDB,
	Users,
} from "node-appwrite";
import { stripMp4Metadata } from "../src/lib/media-metadata";
import { localStacks } from "./local-stacks";
import { bootstrap } from "./media-bootstrap";

const { endpoint, state } = localStacks.media;

export const databaseId = "media-proof";
export async function removeFixtureRows(
	db: TablesDB,
	assets: {
		$id: string;
		postId?: string;
		ownerId?: string;
		objectKey?: string;
	}[],
	fixture: { prefix: string; actors: { id: string }[] },
) {
	const remove = async (tableId: string, rowId: string) => {
		try {
			await db.deleteRow({ databaseId, tableId, rowId });
		} catch (e) {
			if (!(e instanceof AppwriteException && e.code === 404)) throw e;
		}
	};
	for (const a of assets) {
		assert(
			a.objectKey?.startsWith(fixture.prefix) &&
				fixture.actors.some((u) => u.id === a.ownerId),
		);
		await remove("media", a.$id);
		await remove("media_assets", a.$id);
	}
	for (const id of new Set(
		assets.map((a) => a.postId).filter((id): id is string => !!id),
	))
		await remove("posts", id);
	for (const actor of fixture.actors)
		await db.updateRow({
			databaseId,
			tableId: "profiles",
			rowId: actor.id,
			data: { image: null },
		});
}
export async function fixtureSetup() {
	const c = await bootstrap();
	const db = new TablesDB(
		new Client().setEndpoint(endpoint).setProject(c.project).setKey(c.proofKey),
	);
	const saved = Bun.file(`${state}/fixture.json`);
	if (await saved.exists()) return { c, db, fixture: await saved.json() };
	const schema = resolve(import.meta.dir, "../tools/appwrite-schema");
	const { provision } = await import(`${schema}/provision.mts`);
	const { provisionProfileV2 } = await import(`${schema}/profile-v2.mts`);
	const { provisionMediaV3 } = await import(`${schema}/media-v3.mts`);
	await provision(db, databaseId);
	await provisionProfileV2(db, databaseId);
	await (await import(`${schema}/home-v1.mts`)).provisionHomeV1(db, databaseId);
	await (await import(`${schema}/geo-v1.mts`)).provisionGeoV1(db, databaseId);
	await (await import(`${schema}/scout-v1.mts`)).provisionScoutV1(
		db,
		databaseId,
	);
	await (await import(`${schema}/scouting-v1.mts`)).provisionScoutingV1(
		db,
		databaseId,
	);
	await (await import(`${schema}/scouting-v2.mts`)).provisionScoutingV2(
		db,
		databaseId,
	);
	await provisionMediaV3(db, databaseId);
	await provisionMediaV3(db, databaseId);
	const actors = [],
		users = new Users(
			new Client()
				.setEndpoint(endpoint)
				.setProject(c.project)
				.setKey(c.proofKey),
		);
	for (let i = 0; i < 3; i++) {
		const id = `media-actor-${i}`,
			password = `Synthetic-${crypto.randomUUID()}-Aa1!`;
		await users.create({
			userId: id,
			email: `${id}@example.test`,
			password,
			name: `Media ${i}`,
		});
		const session = await users.createSession({ userId: id });
		actors.push({ id, password, secret: session.secret });
		await db.createRow({
			databaseId,
			tableId: "profiles",
			rowId: id,
			permissions:
				i === 2
					? [Permission.read(Role.user(id))]
					: [Permission.read(Role.any())],
			data: {
				name: `Media ${i}`,
				nameFolded: `media ${i}`,
				image: null,
				biography: null,
				localisation: "Paris",
				position: [],
				foot: [],
				userType: "PLAYER",
				isOnboarded: i !== 2,
				createdAt: new Date().toISOString(),
				updatedAt: null,
			},
		});
		await db.createRow({
			databaseId,
			tableId: "private_profiles",
			rowId: id,
			permissions: [Permission.read(Role.user(id))],
			data: { role: "USER" },
		});
	}
	const fixture = { actors, prefix: `nfe-media-55/${crypto.randomUUID()}/` };
	await Bun.write(saved, JSON.stringify(fixture));
	await chmod(`${state}/fixture.json`, 0o600);
	return { c, db, fixture };
}
const allowed = [
	"B2_APPLICATION_KEY_ID",
	"B2_APPLICATION_KEY",
	"B2_BUCKET_NAME",
	"B2_BUCKET_ID",
	"B2_REGION",
	"B2_ENDPOINT",
] as const;
export async function selectedB2Configuration() {
	const saved = Bun.file(`${state}/b2-config.json`);
	if (await saved.exists())
		return (await saved.json()) as Record<(typeof allowed)[number], string>;
	const source =
		"/Users/faharihamadasidi/Sites/github.com/newfootball/nfe-webapp/.env.local";
	const config: Record<string, string> = {};
	for (const line of (await Bun.file(source).text()).split(/\r?\n/)) {
		const m = line.match(/^\s*(?:export\s+)?([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
		if (!m || !allowed.includes(m[1] as (typeof allowed)[number])) continue;
		let v = m[2] ?? "";
		if (v.startsWith('"') && v.endsWith('"')) v = JSON.parse(v);
		else if (v.startsWith("'") && v.endsWith("'")) v = v.slice(1, -1);
		else v = v.replace(/\s+#.*$/, "");
		config[m[1]!] = v;
	}
	assert(
		allowed.every((key) => config[key]),
		"Missing selected B2 configuration",
	);
	assert.equal(config.B2_BUCKET_NAME, "nfe-webapp-dev");
	assert.equal(config.B2_REGION, "eu-central-003");
	const file = await open(`${state}/b2-config.json`, "wx", 0o600);
	try {
		await file.writeFile(JSON.stringify(config));
	} finally {
		await file.close();
	}
	return config as Record<(typeof allowed)[number], string>;
}
export const FIXTURE_LOCATION = "+48.8566+002.3522+035.000/";
const fourcc = (b: Uint8Array, at: number) =>
	String.fromCharCode(...b.subarray(at, at + 4));
function* children(b: Uint8Array, start: number, end: number) {
	const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
	for (let at = start; at + 8 <= end; ) {
		const size = view.getUint32(at);
		assert(size >= 8 && at + size <= end, "Unsupported fixture box");
		yield { type: fourcc(b, at + 4), body: at + 8, end: at + size };
		at += size;
	}
}
const child = (
	b: Uint8Array,
	box: { body: number; end: number },
	type: string,
) => [...children(b, box.body, box.end)].find((c) => c.type === type);
// ffmpeg cannot mux `mebx`: the timed text track it writes is retagged as iPhone timed metadata
// (handler `meta`, sample entry `mebx`); its samples still carry the location string.
export function retagTimedMetadata(source: Uint8Array) {
	const b = source.slice();
	const encode = (at: number, type: string) =>
		b.set(new TextEncoder().encode(type), at);
	let retagged = 0;
	for (const moov of children(b, 0, b.byteLength)) {
		if (moov.type !== "moov") continue;
		for (const trak of children(b, moov.body, moov.end)) {
			const mdia = trak.type === "trak" && child(b, trak, "mdia"),
				hdlr = mdia && child(b, mdia, "hdlr");
			if (!mdia || !hdlr || fourcc(b, hdlr.body + 8) !== "sbtl") continue;
			const minf = child(b, mdia, "minf"),
				stbl = minf && child(b, minf, "stbl"),
				stsd = stbl && child(b, stbl, "stsd");
			assert(stsd && fourcc(b, stsd.body + 12) === "tx3g");
			encode(hdlr.body + 8, "meta");
			encode(stsd.body + 12, "mebx");
			retagged++;
		}
	}
	assert.equal(retagged, 1, "Timed metadata fixture not found");
	return b;
}
// iPhone-like H.264/AAC MP4 with a `mebx` timed-metadata track and container location tags.
export async function generateTimedMetadataVideo(
	path: string,
	options: { size: string; seconds: number; bitrate: string },
) {
	const subtitles = `${path}.srt`;
	await Bun.write(
		subtitles,
		`1\n00:00:00,000 --> 00:00:0${Math.min(options.seconds, 9)},000\n${FIXTURE_LOCATION}\n`,
	);
	try {
		const p = Bun.spawn(
			[
				"ffmpeg",
				"-y",
				"-nostdin",
				"-v",
				"error",
				"-f",
				"lavfi",
				"-i",
				`testsrc2=size=${options.size}:rate=24`,
				"-f",
				"lavfi",
				"-i",
				"sine=frequency=440:sample_rate=48000",
				"-i",
				subtitles,
				"-map",
				"0",
				"-map",
				"1",
				"-map",
				"2",
				"-t",
				String(options.seconds),
				"-c:v",
				"libx264",
				"-b:v",
				options.bitrate,
				"-pix_fmt",
				"yuv420p",
				"-c:a",
				"aac",
				"-c:s",
				"mov_text",
				"-metadata",
				`location=${FIXTURE_LOCATION}`,
				"-metadata",
				"make=Apple",
				"-movflags",
				"+faststart",
				"-f",
				"mp4",
				path,
			],
			{ stdout: "ignore", stderr: "ignore", timeout: 120000 },
		);
		assert.equal(await p.exited, 0, "Fixture generation failed");
	} finally {
		await rm(subtitles, { force: true });
	}
	await Bun.write(path, retagTimedMetadata(await Bun.file(path).bytes()));
}
export async function generateMediaFixtures() {
	const path = `${state}/video.mp4`;
	if (!(await Bun.file(path).exists())) {
		await generateTimedMetadataVideo(path, {
			size: "1280x720",
			seconds: 12,
			bitrate: "6M",
		});
		assert(Bun.file(path).size < 20 * 1024 ** 2);
		await chmod(path, 0o600);
	}
	// Uploads refuse container metadata (ffmpeg always writes an encoder tag).
	const generated = new File(
		[await Bun.file(path).arrayBuffer()],
		"video.mp4",
		{
			type: "video/mp4",
		},
	);
	const stripped = await stripMp4Metadata(generated);
	if (stripped !== generated) {
		await Bun.write(path, stripped);
		await chmod(path, 0o600);
	}
	if (!(await Bun.file(`${state}/thumbnail.webp`).exists())) {
		const png = `${state}/frame.png`;
		const image = Bun.spawn(
			[
				"ffmpeg",
				"-y",
				"-nostdin",
				"-v",
				"error",
				"-i",
				path,
				"-frames:v",
				"1",
				"-vf",
				"scale=640:-1",
				png,
			],
			{ stdout: "ignore", stderr: "ignore", timeout: 30000 },
		);
		assert.equal(await image.exited, 0);
		await chmod(png, 0o600);
		const { chromium } = await import("@playwright/test");
		const browser = await chromium.launch({
			channel: process.env.PLAYWRIGHT_CHANNEL ?? "chrome",
			headless: true,
		});
		try {
			const page = await browser.newPage();
			const encoded = await page.evaluate(
				async (data) => {
					const img = new Image();
					img.src = data;
					await img.decode();
					const canvas = document.createElement("canvas");
					canvas.width = img.width;
					canvas.height = img.height;
					canvas.getContext("2d")!.drawImage(img, 0, 0);
					return canvas.toDataURL("image/webp", 0.85).split(",")[1]!;
				},
				`data:image/png;base64,${Buffer.from(await Bun.file(png).arrayBuffer()).toString("base64")}`,
			);
			await Bun.write(
				`${state}/thumbnail.webp`,
				Buffer.from(encoded, "base64"),
			);
			await chmod(`${state}/thumbnail.webp`, 0o600);
		} finally {
			await browser.close();
		}
	}
}
