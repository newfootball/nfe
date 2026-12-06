// Explicit operational command for named assets. Dry-run by default. The background
// consumer reclaims abandoned assets on its own under the same rules (media-reclaim.server.ts).
// --execute discards under the owner's account fence: it needs the account lifecycle
// writer key beside the media keys.
import { chmod, open } from "node:fs/promises";
import { parseArgs } from "node:util";
import { AssetIdSchema } from "../src/lib/media-contract";
import { assetTable, mediaDB, row } from "../src/lib/media-db.server";
import { deleteListed, listKey } from "../src/lib/media-purge.server";
import { discardAbandoned, reclaimable } from "../src/lib/media-reclaim.server";
import { objectRef, storage } from "../src/lib/media-storage.server";

const { values } = parseArgs({
	args: Bun.argv.slice(2),
	options: {
		asset: { type: "string", multiple: true },
		execute: { type: "boolean", default: false },
		journal: { type: "string" },
	},
	strict: true,
});
if (!values.asset?.length || values.asset.length > 100)
	throw new Error("Specify 1–100 --asset allocation UUIDs");
if (values.execute && !values.journal)
	throw new Error("Execution requires a new private --journal file");
const journal = values.journal ? await open(values.journal, "wx", 0o600) : null;
const { s3 } = storage();
try {
	for (const id of values.asset.map((v) => AssetIdSchema.parse(v))) {
		let asset = await row(mediaDB(), assetTable, id);
		if (!(await reclaimable(asset, mediaDB()))) {
			console.log(JSON.stringify({ assetId: id, eligible: false }));
			continue;
		}
		if (values.execute) {
			const discarded = await discardAbandoned(id, String(asset.ownerId));
			if (!discarded) throw new Error("Asset became ineligible");
			asset = discarded;
		}
		const ref = objectRef(asset);
		const listed = await listKey(s3, ref);
		if (journal) {
			await journal.writeFile(
				`${JSON.stringify({ assetId: id, ...ref, ...listed })}\n`,
			);
			await journal.sync();
		}
		if (values.execute) await deleteListed(s3, ref, listed);
		console.log(
			JSON.stringify({
				assetId: id,
				eligible: true,
				dryRun: !values.execute,
				uploads: listed.uploads.length,
				versions: listed.versions.length,
			}),
		);
	}
} catch {
	console.error(
		"Media recovery failed; inspect protected journal and retry the same allocation IDs",
	);
	process.exitCode = 1;
} finally {
	await journal?.close();
	if (values.journal) await chmod(values.journal, 0o600);
	s3.destroy();
}
