import { chmod } from "node:fs/promises";
import { resolve } from "node:path";
import { Client, TablesDB, Users } from "node-appwrite";
import { localStacks } from "./local-stacks";
import { bootstrap, type Credentials } from "./safety-bootstrap";

const { endpoint, state } = localStacks.safety;

export const databaseId = "safety-proof";
export const actorIds = [
	"safety-alice",
	"safety-bob",
	"safety-carol",
	"safety-dave",
	"safety-admin",
] as const;
export type Actor = { id: string; password: string; secret: string };
export type Fixture = { actors: Actor[] };

export async function fixtures(): Promise<{
	c: Credentials;
	fixture: Fixture;
}> {
	const c = await bootstrap();
	const admin = new Client()
			.setEndpoint(endpoint)
			.setProject(c.project)
			.setKey(c.proofKey),
		db = new TablesDB(admin),
		users = new Users(admin);
	// Schemas are provisioned once, with the fixtures: a later run reuses both.
	const file = `${state}/fixture.json`;
	if (await Bun.file(file).exists()) {
		const fixture = (await Bun.file(file).json()) as Fixture;
		for (const actor of fixture.actors)
			actor.secret = (await users.createSession({ userId: actor.id })).secret;
		await Bun.write(file, JSON.stringify(fixture));
		await chmod(file, 0o600);
		return { c, fixture };
	}
	const dir = resolve(import.meta.dir, "../tools/appwrite-schema");
	const { provision } = await import(`${dir}/provision.mts`);
	try {
		await db.getRow({
			databaseId,
			tableId: "schema_versions",
			rowId: "v2-club-profile",
		});
	} catch (error) {
		if ((error as { code?: number }).code !== 404) throw error;
		await provision(db, databaseId);
	}
	for (const [file, name] of [
		["profile-v2", "provisionProfileV2"],
		["home-v1", "provisionHomeV1"],
		["geo-v1", "provisionGeoV1"],
		["scout-v1", "provisionScoutV1"],
		["scouting-v1", "provisionScoutingV1"],
		["scouting-v2", "provisionScoutingV2"],
		["media-v3", "provisionMediaV3"],
		["messaging", "provisionMessaging"],
		["notification-v1", "provisionNotificationV1"],
		["lifecycle-v1", "provisionLifecycleV1"],
		["account-lifecycle-v1", "provisionAccountLifecycleV1"],
		["safety-v1", "provisionSafetyV1"],
		["account-export-v1", "provisionAccountExportV1"],
	] as const)
		await (await import(`${dir}/${file}.mts`))[name](db, databaseId);
	const { permissions } = await import(`${dir}/acl.mts`);
	const { indexImportedConversations } = await import(`${dir}/messaging.mts`);
	const timestamp = "2026-11-01T10:00:00.000Z";
	const actors: Actor[] = [];
	for (const id of actorIds) {
		const password = `Synthetic-${crypto.randomUUID()}-Aa1!`;
		const name = `Safety ${id.slice(7)}`;
		await users.create({
			userId: id,
			email: `${id}@example.test`,
			password,
			name,
		});
		if (id === "safety-admin")
			await users.updateLabels({ userId: id, labels: ["admin"] });
		const profile = {
			name,
			nameFolded: name.toLowerCase(),
			image: null,
			biography: null,
			localisation: "Paris",
			position: [],
			foot: [],
			userType: "USER",
			isOnboarded: true,
			createdAt: timestamp,
			updatedAt: null,
		};
		await db.createRow({
			databaseId,
			tableId: "profiles",
			rowId: id,
			data: profile,
			permissions: permissions("profiles", profile, id),
		});
		await db.createRow({
			databaseId,
			tableId: "private_profiles",
			rowId: id,
			data: { role: "USER" },
			permissions: permissions("private_profiles", {}, id),
		});
		const session = await users.createSession({ userId: id });
		actors.push({ id, password, secret: session.secret });
	}
	for (const owner of ["safety-alice", "safety-bob", "safety-carol"]) {
		const name = owner.slice(7);
		const post = {
			userId: owner,
			slug: `${owner}-post`,
			title: `Post by ${name}`,
			titleFolded: `post by ${name}`,
			description: `Synthetic post written by ${name}`,
			descriptionFolded: `synthetic post written by ${name}`,
			status: "PUBLISHED",
			type: null,
			createdAt: timestamp,
			updatedAt: timestamp,
			publishedAt: timestamp,
			validatedAt: null,
			expiresAt: null,
		};
		await db.createRow({
			databaseId,
			tableId: "posts",
			rowId: `${owner}-post`,
			data: post,
			permissions: permissions("posts", post, ""),
		});
	}
	for (const [from, to, content] of [
		["safety-bob", "safety-alice", "Hello Alice from Bob"],
		["safety-bob", "safety-carol", "Hello Carol from Bob"],
	] as const) {
		const message = {
			fromUserId: from,
			toUserId: to,
			content,
			readAt: null,
			createdAt: timestamp,
			updatedAt: timestamp,
		};
		await db.createRow({
			databaseId,
			tableId: "messages",
			rowId: `${from}.${to}`.replaceAll("safety-", ""),
			data: message,
			permissions: permissions("messages", message, ""),
		});
	}
	await indexImportedConversations(db, databaseId);
	const fixture = { actors };
	await Bun.write(file, JSON.stringify(fixture));
	await chmod(file, 0o600);
	return { c, fixture };
}
