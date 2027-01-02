import {
	type BlogBlock,
	type BlogInline,
	headingAnchors,
	inlineText,
} from "../../lib/blog-blocks";
import { publicPageLinkClass } from "../public-pages/layout";

function Inlines({ nodes }: { nodes: readonly BlogInline[] }) {
	return nodes.map((node, i) => (
		<Inline key={`${i}-${node.type}`} node={node} />
	));
}

function Inline({ node }: { node: BlogInline }) {
	if (node.type === "text") return node.text;
	const children = <Inlines nodes={node.children} />;
	if (node.type === "link")
		return (
			<a href={node.href} className={publicPageLinkClass}>
				{children}
			</a>
		);
	return node.type === "strong" ? (
		<strong>{children}</strong>
	) : (
		<em>{children}</em>
	);
}

function TableBlock({
	block,
}: {
	block: Extract<BlogBlock, { type: "table" }>;
}) {
	const cell = "border border-hair px-3 py-2 text-left align-top";
	return (
		<div className="overflow-x-auto">
			<table className="w-full border-collapse text-sm">
				{block.header.length > 0 && (
					<thead>
						<tr>
							{block.header.map((nodes, i) => (
								<th
									key={`${i}-${inlineText(nodes)}`}
									scope="col"
									className={`${cell} font-semibold`}
								>
									<Inlines nodes={nodes} />
								</th>
							))}
						</tr>
					</thead>
				)}
				<tbody>
					{block.rows.map((row, r) => (
						<tr key={`${r}-${row.map(inlineText).join()}`}>
							{row.map((nodes, i) => (
								<td key={`${i}-${inlineText(nodes)}`} className={cell}>
									<Inlines nodes={nodes} />
								</td>
							))}
						</tr>
					))}
				</tbody>
			</table>
		</div>
	);
}

function Block({ block, anchor }: { block: BlogBlock; anchor?: string }) {
	if (block.type === "image")
		return (
			<figure className="space-y-2">
				<img
					src={block.src}
					alt={block.alt}
					width={block.width}
					height={block.height}
					loading="lazy"
					decoding="async"
					className="h-auto max-w-full rounded-lg"
				/>
				{block.caption && (
					<figcaption className="text-sm text-muted-foreground">
						{block.caption}
					</figcaption>
				)}
			</figure>
		);
	if (block.type === "table") return <TableBlock block={block} />;
	if (block.type === "list") {
		const List = block.ordered ? "ol" : "ul";
		return (
			<List
				className={`space-y-2 pl-6 ${block.ordered ? "list-decimal" : "list-disc"}`}
			>
				{block.items.map((item, i) => (
					<li key={`${i}-${inlineText(item)}`}>
						<Inlines nodes={item} />
					</li>
				))}
			</List>
		);
	}
	const children = <Inlines nodes={block.children} />;
	if (block.type === "quote")
		return (
			<blockquote className="border-l-4 border-primary pl-4 text-muted-foreground">
				{children}
			</blockquote>
		);
	if (block.type === "paragraph") return <p>{children}</p>;
	return block.level === 2 ? (
		<h2
			id={anchor}
			className="pt-4 font-oswald text-2xl font-semibold leading-snug tracking-tight scroll-mt-20 sm:text-3xl"
		>
			{children}
		</h2>
	) : (
		<h3
			id={anchor}
			className="pt-2 font-oswald text-xl font-semibold leading-snug scroll-mt-20"
		>
			{children}
		</h3>
	);
}

/** Renders the closed block set; no received HTML ever reaches the page. */
export function ArticleBody({ blocks }: { blocks: readonly BlogBlock[] }) {
	const anchors = headingAnchors(blocks);
	return (
		<div className="space-y-5">
			{blocks.map((block, i) => (
				<Block key={`${i}-${block.type}`} block={block} anchor={anchors[i]} />
			))}
		</div>
	);
}
