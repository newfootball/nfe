// No Appwrite connection or secrets. Not named *.test.*: root `bun test` stays isolated.
import assert from "node:assert/strict";
import { accountExportTables } from "./account-export-v1-contract.mts";
import { accountSuspensionTables } from "./account-suspension-v1-contract.mts";
import { blogTables } from "./blog-v1-contract.mts";
import { homeV1Columns, homeV1Tables } from "./home-v1-contract.mts";
import { mapping, publicProfile } from "./mapping.mts";
import { messageClearsTables } from "./message-clears-v1-contract.mts";
import { messageImagesTables } from "./message-images-v1-contract.mts";
import {
	oauthIdentityEvents,
	oauthIdentityTables,
} from "./oauth-identity-v1-contract.mts";
import { contentReportTargets, safetyTables } from "./safety-v1-contract.mts";
import { enums, tables } from "./schema.mts";
import {
	scoutingV1Columns,
	scoutingV1Tables,
} from "./scouting-v1-contract.mts";
import {
	scoutingV2Columns,
	scoutingV2Tables,
} from "./scouting-v2-contract.mts";
import { scoutingV3Columns } from "./scouting-v3-contract.mts";

const prisma = await Bun.file(
	new URL("./legacy/schema.prisma", import.meta.url),
).text();
for (const model of prisma.matchAll(/model (\w+) \{([\s\S]*?)\n\}/g)) {
	const [, name, body] = model;
	assert.ok(name && body);
	const scalarNames = [
		...body.matchAll(
			/^\s+(\w+)\s+(String|Int|Boolean|DateTime|Json|SpamScore|UserType|Position|Foot|Role|Gender|MediaType|PostType|PostStatus|SignalReason|SignalStatus|NotificationType)(?:\?|\[\])?\s/gm,
		),
	]
		.map((m) => m[1])
		.sort();
	assert.deepEqual(
		Object.keys(mapping[name] ?? {}).sort(),
		scalarNames,
		`Unmapped fields in ${name}`,
	);
}
for (const definition of prisma.matchAll(/enum (\w+) \{([\s\S]*?)\n\}/g)) {
	const [, name, body] = definition;
	assert.ok(name && body);
	assert.deepEqual(
		enums[name as keyof typeof enums],
		body.trim().split(/\s+/),
		`Enum drift ${name}`,
	);
}
const publicColumns = Object.keys(tables.profiles?.columns ?? {});
for (const sensitive of [
	"email",
	"emailVerified",
	"password",
	"birthday",
	"fullName",
	"license",
	"contract",
	"gender",
	"role",
	"resetToken",
])
	assert.ok(
		!publicColumns.includes(sensitive),
		`Private public column: ${sensitive}`,
	);
const dto = publicProfile({
	$id: "preserved-id",
	email: "private@example.test",
	birthday: "private",
	role: "ADMIN",
});
assert.equal(dto.id, "preserved-id");
assert.ok(!("email" in dto) && !("birthday" in dto) && !("role" in dto));
assert.ok(!("url" in (tables.media?.columns ?? {})), "No canonical signed URL");
for (const table of Object.values(tables))
	for (const index of table.indexes)
		for (const column of index.columns) assert.ok(table.columns[column]);
for (const [name, extension] of Object.entries(homeV1Columns)) {
	const existing = tables[name]?.columns;
	assert.ok(existing, `home-v1 extends unknown table ${name}`);
	for (const [key, column] of Object.entries(extension.columns)) {
		assert.ok(!existing[key], `home-v1 redefines ${name}.${key}`);
		assert.equal(
			column.required,
			false,
			`home-v1 ${name}.${key} must be optional`,
		);
	}
	for (const index of extension.indexes)
		for (const column of index.columns)
			assert.ok(existing[column] ?? extension.columns[column]);
}
for (const [name, table] of Object.entries(homeV1Tables)) {
	assert.ok(!tables[name], `home-v1 table ${name} collides`);
	for (const index of table.indexes)
		for (const column of index.columns) assert.ok(table.columns[column]);
}
for (const [name, table] of Object.entries(oauthIdentityTables)) {
	assert.ok(
		!tables[name] && !homeV1Tables[name],
		`oauth-identity-v1 table ${name} collides`,
	);
	for (const index of table.indexes)
		for (const column of index.columns) assert.ok(table.columns[column]);
	// Identity tables never hold credentials, raw tokens or contact data.
	for (const sensitive of [
		"email",
		"password",
		"token",
		"secret",
		"name",
		"idToken",
		"refreshToken",
	])
		assert.ok(
			!(sensitive in table.columns),
			`oauth-identity-v1 ${name} must not store ${sensitive}`,
		);
}
const identityIndexes = oauthIdentityTables.oauth_identities?.indexes ?? [];
for (const column of ["subject", "userId"])
	assert.ok(
		identityIndexes.some(
			(index) =>
				index.type === "unique" &&
				index.columns.length === 1 &&
				index.columns[0] === column,
		),
		`oauth-identity-v1 needs a unique index on ${column}`,
	);
assert.ok(
	!("subject" in (oauthIdentityTables.oauth_identity_events?.columns ?? {})),
	"oauth-identity-v1 audit rows keep a subject digest only",
);
assert.deepEqual([...oauthIdentityEvents].sort(), [
	"import",
	"link",
	"signup",
	"unlink",
]);
for (const [name, extension] of Object.entries(scoutingV1Columns)) {
	const existing = tables[name]?.columns;
	assert.ok(existing, `scouting-v1 extends unknown table ${name}`);
	for (const [key, column] of Object.entries(extension.columns)) {
		assert.ok(!existing[key], `scouting-v1 redefines ${name}.${key}`);
		assert.equal(column.required, false, `scouting-v1 ${name}.${key} optional`);
		assert.notEqual(column.type, "point", "Coordinates stay off shared tables");
	}
	for (const index of extension.indexes)
		for (const column of index.columns)
			assert.ok(existing[column] ?? extension.columns[column]);
}
for (const [name, table] of Object.entries(scoutingV1Tables)) {
	assert.ok(
		!tables[name] && !homeV1Tables[name] && !oauthIdentityTables[name],
		`scouting-v1 table ${name} collides`,
	);
	for (const index of table.indexes)
		for (const column of index.columns) assert.ok(table.columns[column]);
}
assert.ok(
	scoutingV1Tables.profile_locations?.columns.cityLocation,
	"Coordinates live in the owner/admin-only profile_locations table",
);
for (const [name, table] of Object.entries(accountExportTables)) {
	assert.ok(
		!tables[name] &&
			!homeV1Tables[name] &&
			!oauthIdentityTables[name] &&
			!scoutingV1Tables[name],
		`account-export-v1 table ${name} collides`,
	);
	for (const index of table.indexes)
		for (const column of index.columns) assert.ok(table.columns[column]);
}
for (const [name, table] of Object.entries(accountSuspensionTables)) {
	assert.ok(
		!tables[name] &&
			!homeV1Tables[name] &&
			!oauthIdentityTables[name] &&
			!scoutingV1Tables[name] &&
			!accountExportTables[name],
		`account-suspension-v1 table ${name} collides`,
	);
	for (const index of table.indexes)
		for (const column of index.columns) assert.ok(table.columns[column]);
	for (const sensitive of ["email", "password", "token", "secret", "name"])
		assert.ok(
			!(sensitive in table.columns),
			`account-suspension-v1 ${name} must not store ${sensitive}`,
		);
}
for (const [name, extension] of Object.entries(scoutingV2Columns)) {
	const existing = tables[name]?.columns ?? scoutingV1Tables[name]?.columns;
	assert.ok(existing, `scouting-v2 extends unknown table ${name}`);
	for (const [key, column] of Object.entries(extension.columns)) {
		assert.ok(
			!existing[key] && !scoutingV1Columns[name]?.columns[key],
			`scouting-v2 redefines ${name}.${key}`,
		);
		assert.equal(column.required, false, `scouting-v2 ${name}.${key} optional`);
	}
}
assert.ok(
	!("birthday" in (scoutingV2Columns.profiles?.columns ?? {})),
	"Only the opt-in birth year is published, never the birthday",
);
for (const [name, table] of Object.entries(scoutingV2Tables)) {
	assert.ok(
		!tables[name] &&
			!homeV1Tables[name] &&
			!oauthIdentityTables[name] &&
			!scoutingV1Tables[name] &&
			!accountExportTables[name] &&
			!accountSuspensionTables[name],
		`scouting-v2 table ${name} collides`,
	);
	for (const index of table.indexes)
		for (const column of index.columns) assert.ok(table.columns[column]);
}
for (const [name, extension] of Object.entries(scoutingV3Columns)) {
	const existing = {
		...(tables[name]?.columns ?? scoutingV1Tables[name]?.columns),
		...scoutingV1Columns[name]?.columns,
		...scoutingV2Columns[name]?.columns,
	};
	assert.ok(
		Object.keys(existing).length,
		`scouting-v3 extends unknown table ${name}`,
	);
	for (const [key, column] of Object.entries(extension.columns)) {
		assert.ok(!existing[key], `scouting-v3 redefines ${name}.${key}`);
		assert.equal(column.required, false, `scouting-v3 ${name}.${key} optional`);
	}
	for (const index of extension.indexes)
		for (const column of index.columns)
			assert.ok(existing[column] ?? extension.columns[column]);
}
for (const shared of ["profiles", "posts"])
	for (const physical of ["size", "weight", "gender", "contract", "licensed"])
		assert.ok(
			!(physical in (scoutingV3Columns[shared]?.columns ?? {})),
			`Physical details stay off world-readable ${shared}`,
		);
assert.ok(
	!("license" in (scoutingV3Columns.profile_locations?.columns ?? {})),
	"The licence number is never searchable",
);
for (const [name, table] of Object.entries(safetyTables)) {
	assert.ok(
		!tables[name] &&
			!homeV1Tables[name] &&
			!oauthIdentityTables[name] &&
			!scoutingV1Tables[name] &&
			!scoutingV2Tables[name] &&
			!accountExportTables[name] &&
			!accountSuspensionTables[name],
		`safety-v1 table ${name} collides`,
	);
	for (const index of table.indexes)
		for (const column of index.columns) assert.ok(table.columns[column]);
	for (const sensitive of ["email", "password", "token", "secret", "content"])
		assert.ok(
			!(sensitive in table.columns),
			`safety-v1 ${name} must not store ${sensitive}`,
		);
}
assert.ok(
	safetyTables.blocks?.indexes.some(
		(index) =>
			index.type === "unique" && index.columns.join() === "blockerId,blockedId",
	),
	"safety-v1 needs one block edge per pair",
);
assert.ok(
	safetyTables.content_reports?.indexes.some(
		(index) =>
			index.type === "unique" &&
			index.columns.join() === "targetType,targetId,userId",
	),
	"safety-v1 needs one report per reporter and target",
);
for (const [name, table] of Object.entries(messageClearsTables)) {
	assert.ok(
		!tables[name] &&
			!homeV1Tables[name] &&
			!oauthIdentityTables[name] &&
			!scoutingV1Tables[name] &&
			!scoutingV2Tables[name] &&
			!accountExportTables[name] &&
			!accountSuspensionTables[name] &&
			!safetyTables[name],
		`message-clears-v1 table ${name} collides`,
	);
	for (const index of table.indexes)
		for (const column of index.columns) assert.ok(table.columns[column]);
	assert.ok(
		!("content" in table.columns),
		`message-clears-v1 ${name} must not store content`,
	);
}
for (const [name, table] of Object.entries(messageImagesTables)) {
	assert.ok(
		!tables[name] &&
			!homeV1Tables[name] &&
			!oauthIdentityTables[name] &&
			!scoutingV1Tables[name] &&
			!scoutingV2Tables[name] &&
			!accountExportTables[name] &&
			!accountSuspensionTables[name] &&
			!safetyTables[name] &&
			!messageClearsTables[name],
		`message-images-v1 table ${name} collides`,
	);
	for (const index of table.indexes)
		for (const column of index.columns) assert.ok(table.columns[column]);
	assert.ok(
		!("content" in table.columns),
		`message-images-v1 ${name} must not store content`,
	);
}
assert.ok(
	messageImagesTables.message_images?.indexes.some(
		(index) => index.type === "unique" && index.columns.join() === "assetId",
	),
	"message-images-v1 needs one message per asset",
);
for (const [name, table] of Object.entries(blogTables)) {
	assert.ok(
		!tables[name] &&
			!homeV1Tables[name] &&
			!oauthIdentityTables[name] &&
			!scoutingV1Tables[name] &&
			!scoutingV2Tables[name] &&
			!accountExportTables[name] &&
			!accountSuspensionTables[name] &&
			!safetyTables[name] &&
			!messageClearsTables[name] &&
			!messageImagesTables[name],
		`blog-v1 table ${name} collides`,
	);
	for (const index of table.indexes)
		for (const column of index.columns) assert.ok(table.columns[column]);
}
assert.ok(
	blogTables.blog_articles?.indexes.some(
		(index) =>
			index.type === "unique" && index.columns.join() === "locale,slug",
	),
	"blog-v1 needs one article per locale and slug",
);
assert.deepEqual([...contentReportTargets], ["USER", "COMMENT", "MESSAGE"]);
process.stdout.write(
	`contract: ${Object.keys(mapping).length} models, ${Object.keys(enums).length} enums, privacy allowlist and index references passed\n`,
);
