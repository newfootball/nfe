// Kept aligned with tools/appwrite-schema/scouting-v2-contract.mts.
export const PUBLIC_FIELDS = ["AGE", "CLUB", "NUMBER"] as const;
export type PublicField = (typeof PUBLIC_FIELDS)[number];
// Rows written before the choice existed keep club and number public and the age hidden.
export const DEFAULT_PUBLIC_FIELDS: PublicField[] = ["CLUB", "NUMBER"];

export function publicFieldsOf(value: unknown): PublicField[] {
	if (!Array.isArray(value)) return [...DEFAULT_PUBLIC_FIELDS];
	return PUBLIC_FIELDS.filter((field) => value.includes(field));
}

export function birthYearOf(birthday: unknown): number | null {
	if (typeof birthday !== "string") return null;
	const year = Number(birthday.slice(0, 4));
	return /^\d{4}-/.test(birthday) && year >= 1900 ? year : null;
}

// Sign-up floor for every account type that gives a birth date.
export const MIN_AGE = 15;
export function latestBirthDate(now = new Date()) {
	return `${now.getUTCFullYear() - MIN_AGE}${now.toISOString().slice(4, 10)}`;
}
// An account created before the floor can still save its unchanged birth date.
export function birthdayAllowed(
	next: string | null,
	stored: unknown,
	now = new Date(),
) {
	return (
		next === null ||
		next <= latestBirthDate(now) ||
		(typeof stored === "string" && stored.slice(0, 10) === next)
	);
}

export function ageOf(birthYear: number, now = new Date()) {
	return now.getUTCFullYear() - birthYear;
}

// Only the birth year is public, so a player of age N this year was born in
// year - N or year - N - 1; both ends stay inclusive.
export function birthYearRange(
	minAge: number | undefined,
	maxAge: number | undefined,
	now = new Date(),
) {
	const year = now.getUTCFullYear();
	return {
		from: maxAge === undefined ? undefined : year - maxAge - 1,
		to: minAge === undefined ? undefined : year - minAge,
	};
}
