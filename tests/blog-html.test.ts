import { describe, expect, mock, test } from "bun:test";

mock.module("@tanstack/react-start/server-only", () => ({}));

const { blocksFromHtml } = await import("../src/lib/blog-html.server");
const { headingAnchors, inlineText, isSafeHref, slugify, uniqueSlug } =
	await import("../src/lib/blog-blocks");

const text = (value: string) => ({ type: "text" as const, text: value });

describe("blocksFromHtml", () => {
	test("keeps the article structure", () => {
		expect(
			blocksFromHtml(
				'<h2>Titre</h2><p>Un <strong>bon</strong>\n <em>match</em> et <a href="https://a.fr/x">lien</a>.</p><ol><li>Un</li><li>Deux<ul><li>Bis</li></ul></li></ol><blockquote><p>Cité</p></blockquote>',
			),
		).toEqual([
			{ type: "heading", level: 2, children: [text("Titre")] },
			{
				type: "paragraph",
				children: [
					text("Un "),
					{ type: "strong", children: [text("bon")] },
					text(" "),
					{ type: "em", children: [text("match")] },
					text(" et "),
					{ type: "link", href: "https://a.fr/x", children: [text("lien")] },
					text("."),
				],
			},
			{
				type: "list",
				ordered: true,
				items: [[text("Un")], [text("Deux")], [text("Bis")]],
			},
			{ type: "quote", children: [text("Cité")] },
		]);
	});

	test("drops scripts, JSON-LD, embeds and unsafe links", () => {
		const blocks = blocksFromHtml(
			'<script type="application/ld+json">{"a":1}</script><style>p{}</style><iframe src="https://x"></iframe><svg><text>x</text></svg><p onclick="a()"><a href="javascript:alert(1)">clic</a> <a href="//evil.test">b</a></p><img src="data:image/png;base64,AA"><img src="http://a.fr/a.png" onerror="x">',
		);
		expect(blocks).toEqual([{ type: "paragraph", children: [text("clic b")] }]);
	});

	test("drops PushRank's table of contents, not its neighbours", () => {
		const blocks = blocksFromHtml(
			'<div class="tldr">Avant</div><div class="box article-toc"><span class="article-toc-title">Sommaire</span><ol><li><a href="#a">Titre</a></li></ol></div><h2 id="a">Titre</h2>',
		);
		expect(blocks).toEqual([
			{ type: "paragraph", children: [text("Avant")] },
			{ type: "heading", level: 2, children: [text("Titre")] },
		]);
	});

	test("reads tables, FAQ entries and images wherever they are", () => {
		const blocks = blocksFromHtml(
			'<table><thead><tr><th>Poste</th><th>N°</th></tr></thead><tbody><tr><td>Ailier</td><td>7</td></tr></tbody></table><details><summary>Question ?</summary><p>Réponse</p></details><figure><img src="https://a.fr/a.png" alt=" Un  but "><figcaption>Légende</figcaption></figure><a href="/x"><img src="https://a.fr/b.png"></a>',
		);
		expect(blocks).toEqual([
			{
				type: "table",
				header: [[text("Poste")], [text("N°")]],
				rows: [[[text("Ailier")], [text("7")]]],
			},
			{ type: "heading", level: 3, children: [text("Question ?")] },
			{ type: "paragraph", children: [text("Réponse")] },
			{
				type: "image",
				src: "https://a.fr/a.png",
				alt: "Un but",
				caption: "Légende",
			},
			{ type: "image", src: "https://a.fr/b.png", alt: "" },
		]);
	});

	test("survives hostile nesting", () => {
		const deep = `${"<div>".repeat(20_000)}x${"</div>".repeat(20_000)}<p>ok</p>`;
		expect(blocksFromHtml(deep).at(-1)).toEqual({
			type: "paragraph",
			children: [text("ok")],
		});
		expect(blocksFromHtml("<b>".repeat(20_000))).toEqual([]);
	});
});

test("slugs are ASCII, bounded and unique", () => {
	expect(slugify("Détection : où & quand ? L'œil")).toBe(
		"detection-ou-quand-l-oeil",
	);
	expect(slugify("a".repeat(200))).toHaveLength(80);
	expect(uniqueSlug("a", new Set(["a", "a-2"]))).toBe("a-3");
	expect(uniqueSlug("", new Set())).toBe("article");
});

test("anchors never repeat and only internal or https links are safe", () => {
	const heading = (value: string) => ({
		type: "heading" as const,
		level: 2 as const,
		children: [text(value)],
	});
	expect(
		headingAnchors([heading("Été"), heading("Ete"), heading("?")]),
	).toEqual(["ete", "ete-2", "section"]);
	expect(
		["/fr", "https://a.fr", "//a.fr", "/\\a.fr", "http://a.fr", "x", ""].map(
			isSafeHref,
		),
	).toEqual([true, true, false, false, false, false, false]);
	expect(inlineText([text("a"), { type: "em", children: [text("b")] }])).toBe(
		"ab",
	);
});
