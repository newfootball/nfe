import { useId } from "react";
import type { Locale } from "../../lib/messages";
import { profileMessages } from "../../lib/profile-messages";
import { cn } from "../../lib/utils";
import { Button } from "../ui/button";
import { useAvailability } from "./use-availability";

export function OpenPrompt({
	locale,
	className,
}: {
	locale: Locale;
	className?: string;
}) {
	const t = profileMessages[locale],
		id = useId(),
		change = useAvailability(locale);
	return (
		<section
			aria-labelledby={id}
			data-testid="open-prompt"
			className={cn(
				"rounded-md border border-hair px-4 py-3 text-sm",
				className,
			)}
		>
			<h2 id={id} className="font-semibold text-foreground">
				{t.openQuestion}
			</h2>
			<p className="mt-1 text-muted-foreground">{t.openQuestionHint}</p>
			<div className="flex gap-2 mt-3">
				{([true, false] as const).map((answer) => (
					<Button
						key={String(answer)}
						type="button"
						variant={answer ? "default" : "outline"}
						disabled={change.isPending}
						onClick={() => change.mutate(answer)}
					>
						{t.openAnswers[answer ? "yes" : "no"]}
					</Button>
				))}
			</div>
			{change.isError && (
				<p role="alert" className="mt-2 text-destructive">
					{change.error.message}
				</p>
			)}
		</section>
	);
}
