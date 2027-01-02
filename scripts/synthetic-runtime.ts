import { fileURLToPath } from "node:url";
import type { TablesDB } from "node-appwrite";
import type { LocalStack } from "./local-stacks";

const schemaDirectory = fileURLToPath(
	new URL("../tools/appwrite-schema", import.meta.url),
);

export const runtimeKeySpecs = {
	accountKey: {
		keyId: "account-writer",
		name: "Account lifecycle fencing only",
		scopes: ["rows.read", "rows.write", "users.read", "users.write"],
	},
	notificationKey: {
		keyId: "notification-writer",
		name: "Durable notification delivery",
		scopes: ["rows.read", "rows.write"],
	},
	messagingWriterKey: {
		keyId: "messaging-writer",
		name: "Validated private messaging mutations",
		scopes: ["rows.read", "rows.write"],
	},
} as const;

export type RuntimeKeys = Record<keyof typeof runtimeKeySpecs, string>;
type KeySpec = (typeof runtimeKeySpecs)[keyof RuntimeKeys];

export async function createRuntimeKeys(
	create: (spec: KeySpec) => Promise<{ secret: string }>,
): Promise<RuntimeKeys> {
	const keys: Partial<RuntimeKeys> = {};
	for (const [field, spec] of Object.entries(runtimeKeySpecs))
		keys[field as keyof RuntimeKeys] = (await create(spec)).secret;
	return keys as RuntimeKeys;
}

export function assertRuntimeKeys<T extends object>(
	cached: T,
	stack: string,
): T & RuntimeKeys {
	const values = cached as Partial<RuntimeKeys>;
	for (const field of Object.keys(runtimeKeySpecs) as (keyof RuntimeKeys)[])
		if (!values[field])
			throw new Error(
				`Stale synthetic credentials: run ${stack}:down, ${stack}:prepare and ${stack}:up`,
			);
	return cached as T & RuntimeKeys;
}

export const runtimeSchemas = [
	["media-v3", "provisionMediaV3"],
	["messaging", "provisionMessaging"],
	["notification-v1", "provisionNotificationV1"],
	["lifecycle-v1", "provisionLifecycleV1"],
	["account-lifecycle-v1", "provisionAccountLifecycleV1"],
	["home-v1", "provisionHomeV1"],
	["geo-v1", "provisionGeoV1"],
	["scout-v1", "provisionScoutV1"],
	["scouting-v1", "provisionScoutingV1"],
	["scouting-v2", "provisionScoutingV2"],
	["scouting-v3", "provisionScoutingV3"],
	["scouting-v4", "provisionScoutingV4"],
	["message-clears-v1", "provisionMessageClearsV1"],
	["blog-v1", "provisionBlogV1"],
] as const;

export const notificationSchemas = [
	["notification-v2", "provisionNotificationV2"],
	["notification-v3", "provisionNotificationV3"],
	["notification-v4", "provisionNotificationV4"],
] as const;

export async function provisionRuntimeSchemas(
	db: TablesDB,
	databaseId: string,
	extra: readonly (readonly [string, string])[] = [],
) {
	try {
		await db.getRow({
			databaseId,
			tableId: "schema_versions",
			rowId: "v2-club-profile",
		});
	} catch (error) {
		if ((error as { code?: number }).code !== 404) throw error;
		await (await import(`${schemaDirectory}/provision.mts`)).provision(
			db,
			databaseId,
		);
	}
	for (const [file, name] of [
		["profile-v2", "provisionProfileV2"],
		...runtimeSchemas,
		...extra,
	])
		await (await import(`${schemaDirectory}/${file}.mts`))[name](
			db,
			databaseId,
		);
}

export function runtimeEnv(
	stack: LocalStack,
	keys: Pick<RuntimeKeys, "accountKey"> & Partial<RuntimeKeys>,
) {
	if (!stack.authStatePort)
		throw new Error(`Stack ${stack.name} has no auth-state Redis`);
	return {
		START_APPWRITE_ACCOUNT_LIFECYCLE_WRITER_KEY: keys.accountKey,
		...(keys.notificationKey
			? { START_APPWRITE_NOTIFICATION_WRITER_KEY: keys.notificationKey }
			: {}),
		...(keys.messagingWriterKey
			? { START_APPWRITE_MESSAGING_WRITER_KEY: keys.messagingWriterKey }
			: {}),
		START_OAUTH_REDIS_URL: `redis://127.0.0.1:${stack.authStatePort}`,
	};
}

// Local Photon stand-in so city pickers never reach the public OSM service.
export function startPhotonStub() {
	const server = Bun.serve({
		hostname: "127.0.0.1",
		port: 0,
		fetch(request) {
			const q = new URL(request.url).searchParams.get("q")?.trim() ?? "";
			const name = q.length >= 2 ? q.charAt(0).toUpperCase() + q.slice(1) : "";
			const features = name
				? [
						{
							type: "Feature",
							geometry: { type: "Point", coordinates: [2.3522, 48.8566] },
							properties: {
								osm_type: "R",
								osm_id: 7444,
								name,
								countrycode: "fr",
							},
						},
					]
				: [];
			return Response.json({ type: "FeatureCollection", features });
		},
	});
	return {
		url: `http://127.0.0.1:${server.port}`,
		stop: () => server.stop(true),
	};
}
