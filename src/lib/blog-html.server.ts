import "@tanstack/react-start/server-only";
import { parseDocument } from "htmlparser2";
import { type BlogBlock, type BlogInline, isSafeHref } from "./blog-blocks";

type HtmlNode = {
	type: string;
	name?: string;
	data?: string;
	attribs?: Record<string, string>;
	children?: HtmlNode[];
};

const DROPPED = new Set(
	"script style video audio iframe object embed svg math form button input select textarea noscript template head nav".split(
		" ",
	),
);
const CONTAINERS = new Set(
	"html body main article section div header footer aside details center".split(
		" ",
	),
);
const IMAGES = new Set(["img", "picture", "figure"]);
/** PushRank's own table of contents: the article page builds a linked one. */
const isToc = (node: HtmlNode) =>
	(node.attribs?.class ?? "").split(/\s+/).includes("article-toc");
/** Nesting beyond this is flattened away: no real article needs it. */
const MAX_DEPTH = 60;

/**
 * Converts received HTML to the closed set of blocks the blog renders. Anything
 * else (scripts, JSON-LD, embeds, forms, attributes) is lost by construction.
 */
export function blocksFromHtml(html: string): BlogBlock[] {
	const blocks: BlogBlock[] = [];
	let loose: BlogInline[] = [];
	const text = (type: "paragraph" | "quote", inlines: BlogInline[]) => {
		const children = clean(inlines);
		if (children.length) blocks.push({ type, children });
	};
	const flush = () => {
		text("paragraph", loose);
		loose = [];
	};
	const block = (node: HtmlNode, name: string, depth: number) => {
		const children = node.children ?? [];
		if (IMAGES.has(name) && !tables(node).length)
			blocks.push(...imagesIn(node));
		else if (/^(h[1-6]|summary)$/.test(name)) {
			const inlines = clean(toInlines(children, depth));
			if (inlines.length)
				blocks.push({
					type: "heading",
					level: name === "h1" || name === "h2" ? 2 : 3,
					children: inlines,
				});
		} else if (name === "p" || name === "pre") {
			text("paragraph", toInlines(children, depth));
			blocks.push(...imagesIn(node));
		} else if (name === "blockquote") {
			text("quote", toInlines(children, depth));
			blocks.push(...imagesIn(node));
		} else if (name === "ul" || name === "ol") {
			const items = listItems(children, depth);
			if (items.length)
				blocks.push({ type: "list", ordered: name === "ol", items });
			blocks.push(...imagesIn(node));
		} else if (name === "table") blocks.push(...tableBlock(node, depth));
		else walk(children, depth + 1);
	};
	const walk = (nodes: HtmlNode[], depth: number) => {
		if (depth > MAX_DEPTH) return;
		for (const node of nodes) {
			if (node.type === "text") {
				loose.push({ type: "text", text: node.data ?? "" });
				continue;
			}
			const name = node.name;
			if (node.type !== "tag" || !name || DROPPED.has(name)) continue;
			if (isToc(node)) continue;
			if (isBlock(name)) {
				flush();
				block(node, name, depth);
				flush();
				continue;
			}
			loose.push(...toInlines([node], depth));
			const images = imagesIn(node);
			if (images.length) {
				flush();
				blocks.push(...images);
			}
		}
	};
	walk(parseDocument(html).children as unknown as HtmlNode[], 0);
	flush();
	return blocks;
}

function isBlock(name: string) {
	return (
		CONTAINERS.has(name) ||
		IMAGES.has(name) ||
		/^(h[1-6]|summary|p|pre|blockquote|ul|ol|table)$/.test(name)
	);
}

/** Elements matching `names`, without entering dropped ones. */
function find(
	nodes: HtmlNode[],
	names: ReadonlySet<string>,
	depth = 0,
): HtmlNode[] {
	if (depth > MAX_DEPTH) return [];
	return nodes.flatMap((node) => {
		if (node.type !== "tag" || !node.name || DROPPED.has(node.name)) return [];
		return names.has(node.name)
			? [node]
			: find(node.children ?? [], names, depth + 1);
	});
}

const tables = (node: HtmlNode) =>
	find(node.children ?? [], new Set(["table"]));

function squash(value: string) {
	return value.replace(/\s+/g, " ").trim();
}

function imagesIn(node: HtmlNode): BlogBlock[] {
	const captions = find([node], new Set(["figcaption"]));
	const caption = captions[0]
		? squash(plain(toInlines(captions[0].children ?? [], 0)))
		: "";
	return find([node], new Set(["img"])).flatMap((image): BlogBlock[] => {
		const src = image.attribs?.src?.trim() ?? "";
		if (!/^https:\/\//i.test(src)) return [];
		const alt = squash(image.attribs?.alt ?? "");
		return [{ type: "image", src, alt, ...(caption ? { caption } : {}) }];
	});
}

function plain(inlines: BlogInline[]): string {
	return inlines
		.map((i) => (i.type === "text" ? i.text : plain(i.children)))
		.join("");
}

/** Nested lists are flattened right after their parent item. */
function listItems(children: HtmlNode[], depth: number): BlogInline[][] {
	if (depth > MAX_DEPTH) return [];
	const nested = new Set(["ul", "ol"]);
	return find(children, new Set(["li"])).flatMap((item) => {
		const own = clean(
			toInlines(
				(item.children ?? []).filter((child) => !nested.has(child.name ?? "")),
				depth,
			),
		);
		const below = (item.children ?? [])
			.filter((child) => nested.has(child.name ?? ""))
			.flatMap((list) => listItems(list.children ?? [], depth + 1));
		return own.length ? [own, ...below] : below;
	});
}

function tableBlock(node: HtmlNode, depth: number): BlogBlock[] {
	const cells = new Set(["td", "th"]);
	const rows = find(node.children ?? [], new Set(["tr"])).map((row) =>
		find(row.children ?? [], cells),
	);
	const first = rows[0];
	if (!first) return [];
	const content = (row: HtmlNode[]) =>
		row.map((cell) => clean(toInlines(cell.children ?? [], depth)));
	const headed = first.every((cell) => cell.name === "th");
	const body = (headed ? rows.slice(1) : rows)
		.map(content)
		.filter((row) => row.some((cell) => cell.length));
	const header = headed ? content(first) : [];
	return header.length || body.length
		? [{ type: "table", header, rows: body }]
		: [];
}

function toInlines(nodes: HtmlNode[], depth: number): BlogInline[] {
	if (depth > MAX_DEPTH) return [];
	return nodes.flatMap((node): BlogInline[] => {
		if (node.type === "text") return [{ type: "text", text: node.data ?? "" }];
		const name = node.name;
		if (node.type !== "tag" || !name) return [];
		if (DROPPED.has(name) || IMAGES.has(name)) return [];
		if (name === "br") return [{ type: "text", text: " " }];
		const children = toInlines(node.children ?? [], depth + 1);
		if (name === "strong" || name === "b")
			return [{ type: "strong", children }];
		if (name === "em" || name === "i") return [{ type: "em", children }];
		const href = name === "a" ? (node.attribs?.href?.trim() ?? "") : "";
		if (isSafeHref(href)) return [{ type: "link", href, children }];
		// Block siblings inside a cell, item or quote must not glue their words.
		return isBlock(name) || name === "li"
			? [{ type: "text", text: " " }, ...children, { type: "text", text: " " }]
			: children;
	});
}

function clean(inlines: BlogInline[]) {
	const collapsed = collapse(inlines);
	trimEdge(collapsed, "start");
	trimEdge(collapsed, "end");
	return prune(collapsed);
}

function collapse(inlines: BlogInline[]): BlogInline[] {
	const merged: BlogInline[] = [];
	for (const inline of inlines) {
		const previous = merged.at(-1);
		if (inline.type !== "text")
			merged.push({ ...inline, children: collapse(inline.children) });
		else if (previous?.type === "text") previous.text += inline.text;
		else merged.push({ ...inline });
	}
	for (const inline of merged)
		if (inline.type === "text") inline.text = inline.text.replace(/\s+/g, " ");
	return merged;
}

function trimEdge(inlines: BlogInline[], edge: "start" | "end") {
	const inline = edge === "start" ? inlines[0] : inlines.at(-1);
	if (!inline) return;
	if (inline.type !== "text") trimEdge(inline.children, edge);
	else
		inline.text =
			edge === "start" ? inline.text.trimStart() : inline.text.trimEnd();
}

function prune(inlines: BlogInline[]): BlogInline[] {
	return inlines.flatMap((inline): BlogInline[] => {
		if (inline.type === "text") return inline.text ? [inline] : [];
		const children = prune(inline.children);
		return children.length ? [{ ...inline, children }] : [];
	});
}
