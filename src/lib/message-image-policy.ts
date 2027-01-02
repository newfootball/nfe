const ADULT_AGE = 18;
// Images are open to adults only. A missing or unreadable birth date counts as
// a minor, so an account that never stated its age cannot receive one either.
export function isAdult(birthday: unknown, now = new Date()) {
	if (typeof birthday !== "string") return false;
	const born = new Date(birthday);
	if (!Number.isFinite(born.getTime())) return false;
	const cutoff = new Date(
		Date.UTC(
			now.getUTCFullYear() - ADULT_AGE,
			now.getUTCMonth(),
			now.getUTCDate(),
		),
	);
	return born.getTime() <= cutoff.getTime();
}
export const imageDTO = (row: Record<string, unknown>) => ({
	id: String(row.assetId),
	width: Number(row.width),
	height: Number(row.height),
});
export type MessageImage = ReturnType<typeof imageDTO>;
