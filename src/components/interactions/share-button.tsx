import { useEffect, useState } from "react";
import { interactionMessages } from "../../lib/interactions-messages";
import type { Locale } from "../../lib/messages";
import { shareLink } from "../../lib/share-link";
import { Icon } from "../home/icon";

export function ShareButton({
	path,
	title,
	locale,
	className,
}: {
	path: string;
	title?: string;
	locale: Locale;
	className?: string;
}) {
	const t = interactionMessages[locale],
		[copied, setCopied] = useState(false);
	useEffect(() => {
		if (!copied) return;
		const timer = setTimeout(() => setCopied(false), 2500);
		return () => clearTimeout(timer);
	}, [copied]);
	return (
		<>
			<button
				type="button"
				aria-label={copied ? t.copied : t.share}
				title={copied ? t.copied : t.share}
				onClick={async () => {
					const outcome = await shareLink(
						`${window.location.origin}${path}`,
						title,
						navigator,
					);
					if (outcome === "copied") setCopied(true);
				}}
				className={className}
			>
				<Icon name={copied ? "check" : "share"} className="size-[19px]" />
			</button>
			<span role="status" className="sr-only">
				{copied ? t.copied : ""}
			</span>
		</>
	);
}
