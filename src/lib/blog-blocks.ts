export type BlogInline =
	| { type: "text"; text: string }
	| { type: "strong" | "em"; children: BlogInline[] }
	| { type: "link"; href: string; children: BlogInline[] };

export type BlogBlock =
	| { type: "heading"; level: 2 | 3; children: BlogInline[] }
	| { type: "paragraph"; children: BlogInline[] }
	| { type: "quote"; children: BlogInline[] }
	| { type: "list"; ordered: boolean; items: BlogInline[][] }
	| { type: "table"; header: BlogInline[][]; rows: BlogInline[][][] }
	| {
			type: "image";
			src: string;
			alt: string;
			caption?: string;
			width?: number;
			height?: number;
	  };

const WORDS_PER_MINUTE = 220;

export function isSafeHref(href: string) {
	if (/^\/(?![/\\])/.test(href)) return true;
	try {
		return new URL(href).protocol === "https:";
	} catch {
		return false;
	}
}

export function inlineText(inlines: readonly BlogInline[]): string {
	return inlines
		.map((inline) =>
			inline.type === "text" ? inline.text : inlineText(inline.children),
		)
		.join("");
}

function blockTexts(block: BlogBlock): string[] {
	switch (block.type) {
		case "image":
			return [];
		case "list":
			return block.items.map(inlineText);
		case "table":
			return [block.header, ...block.rows].flat().map(inlineText);
		default:
			return [inlineText(block.children)];
	}
}

export function blocksText(blocks: readonly BlogBlock[]) {
	return blocks.flatMap(blockTexts).join("\n");
}

export function readingMinutes(blocks: readonly BlogBlock[]) {
	const words = blocksText(blocks).split(/\s+/).filter(Boolean).length;
	return Math.max(1, Math.round(words / WORDS_PER_MINUTE));
}

export function slugify(value: string) {
	return value
		.normalize("NFD")
		.replace(/\p{M}/gu, "")
		.replace(/œ/gi, "oe")
		.replace(/æ/gi, "ae")
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.slice(0, 80)
		.replace(/^-+|-+$/g, "");
}

export function uniqueSlug(base: string, taken: ReadonlySet<string>) {
	const root = base || "article";
	if (!taken.has(root)) return root;
	let n = 2;
	while (taken.has(`${root}-${n}`)) n++;
	return `${root}-${n}`;
}

/** One anchor per block index, unique within the article. */
export function headingAnchors(blocks: readonly BlogBlock[]) {
	const taken = new Set<string>();
	return blocks.map((block) => {
		if (block.type !== "heading") return undefined;
		const anchor = uniqueSlug(
			slugify(inlineText(block.children)) || "section",
			taken,
		);
		taken.add(anchor);
		return anchor;
	});
}
