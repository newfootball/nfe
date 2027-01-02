import type { Column, Table } from "./schema.mts";

export const scoutingV4Version = "scouting-v4";
const date = (): Column => ({ type: "datetime", required: false });
// Saved-search alerts. Both columns are null while alerts are off:
// `alertsSince` is the newest profile change already handled, `checkedAt` the last run.
export const scoutingV4Columns: Record<string, Table> = {
	scout_searches: {
		columns: { alertsSince: date(), checkedAt: date() },
		indexes: [{ key: "checked", columns: ["checkedAt"], type: "key" }],
	},
};
export const scoutingV4Digest = new Bun.CryptoHasher("sha256")
	.update(JSON.stringify({ scoutingV4Columns }))
	.digest("hex");
