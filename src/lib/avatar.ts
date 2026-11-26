const CRESTS = new Set(["/logo.svg", "/logo.webp"]);

export function initials(name: string | null | undefined) {
	return (name ?? "")
		.split(/\s+/)
		.map((word) => word.match(/[\p{L}\p{N}]/u)?.[0] ?? "")
		.filter(Boolean)
		.slice(0, 2)
		.join("")
		.toLocaleUpperCase();
}

export function avatarPhoto(image: string | null | undefined) {
	return image && !CRESTS.has(image) ? image : null;
}
