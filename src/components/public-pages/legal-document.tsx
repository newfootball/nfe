import {
	LEGAL_UPDATED,
	type LegalBlock,
	type LegalDocument,
	legalUi,
} from "../../lib/legal";
import { intlLocales, messages } from "../../lib/messages";
import {
	PublicPageLayout,
	type PublicPageProps,
	PublicPageSection,
	publicPageLinkClass,
} from "./layout";

function formatLegalDate(locale: PublicPageProps["locale"]) {
	return new Intl.DateTimeFormat(intlLocales[locale], {
		dateStyle: "long",
		timeZone: "UTC",
	}).format(new Date(`${LEGAL_UPDATED}T00:00:00Z`));
}

export function LegalDocumentPage({
	locale,
	doc,
}: PublicPageProps & { doc: LegalDocument }) {
	const ui = legalUi[locale];
	return (
		<PublicPageLayout
			locale={locale}
			title={doc.title}
			intro={
				<p className="text-sm">
					{ui.updated}
					{messages[locale].colon}
					<time dateTime={LEGAL_UPDATED}>{formatLegalDate(locale)}</time>
				</p>
			}
		>
			{doc.intro && <p>{doc.intro}</p>}
			<nav
				aria-labelledby="legal-toc"
				className="rounded-lg border border-border p-5 bg-muted"
			>
				<h2 id="legal-toc" className="mb-3 font-oswald text-lg font-semibold">
					{ui.toc}
				</h2>
				<ol className="space-y-1.5 text-sm">
					{doc.sections.map((section) => (
						<li key={section.id}>
							<a href={`#${section.id}`} className={publicPageLinkClass}>
								{section.title}
							</a>
						</li>
					))}
				</ol>
			</nav>
			{doc.sections.map((section) => (
				<div key={section.id} id={section.id} className="scroll-mt-20">
					<PublicPageSection title={section.title}>
						{section.blocks.map((block) => (
							<Block key={JSON.stringify(block)} block={block} />
						))}
					</PublicPageSection>
				</div>
			))}
		</PublicPageLayout>
	);
}

function Block({ block }: { block: LegalBlock }) {
	if (typeof block === "string") return <p className="break-words">{block}</p>;
	if ("list" in block)
		return (
			<ul className="space-y-2 pl-6 list-disc">
				{block.list.map((item) => (
					<li key={item} className="break-words">
						{item}
					</li>
				))}
			</ul>
		);
	return (
		<div className="overflow-x-auto">
			<table className="w-full border-collapse text-left text-sm">
				<thead>
					<tr>
						{block.table.head.map((cell) => (
							<th
								key={cell}
								scope="col"
								className="border-b border-border p-2 font-semibold"
							>
								{cell}
							</th>
						))}
					</tr>
				</thead>
				<tbody>
					{block.table.rows.map((row) => (
						<tr key={row.join("|")}>
							{row.map((cell) => (
								<td
									key={cell}
									className="border-b border-border p-2 align-top break-words"
								>
									{cell}
								</td>
							))}
						</tr>
					))}
				</tbody>
			</table>
		</div>
	);
}
