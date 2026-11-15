import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { submitContact } from "../../lib/contact";
import { type ContactResult, contactLimits } from "../../lib/contact-input";
import { publicPageContent } from "../../lib/public-page-content";
import { Button } from "../ui/button";
import {
	PublicPageLayout,
	type PublicPageProps,
	publicPageLinkClass,
} from "./layout";
import { TurnstileWidget } from "./turnstile";

const fieldClass =
	"block w-full rounded-md border border-border bg-background px-3 py-2 text-base text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
const labelClass = "mb-2 block text-sm text-muted-foreground";

export function ContactPage({
	locale,
	token,
	available,
	challengeSiteKey,
}: PublicPageProps & {
	token: string;
	available: boolean;
	challengeSiteKey: string;
}) {
	const t = publicPageContent[locale].contact;
	return (
		<PublicPageLayout
			locale={locale}
			title={t.title}
			intro={<p>{t.description}</p>}
		>
			{available && (
				<ContactForm
					locale={locale}
					token={token}
					challengeSiteKey={challengeSiteKey}
				/>
			)}
			<div className="rounded-lg border border-border p-6 bg-muted sm:p-8">
				<p className="mb-2 text-sm text-muted-foreground">
					{available ? t["direct-label"] : t["email-label"]}
				</p>
				<a
					href="mailto:contact@nfe-foot.com"
					className={`${publicPageLinkClass} inline-block py-2 font-medium break-all`}
				>
					contact@nfe-foot.com
				</a>
			</div>
		</PublicPageLayout>
	);
}

const empty = { name: "", email: "", subject: "", message: "", website: "" };

function ContactForm({
	locale,
	token,
	challengeSiteKey,
}: PublicPageProps & { token: string; challengeSiteKey: string }) {
	const t = publicPageContent[locale].contact;
	const [fields, setFields] = useState(empty);
	const [challenge, setChallenge] = useState("");
	const [resetKey, setResetKey] = useState(0);
	const mutation = useMutation({
		retry: false,
		mutationFn: (): Promise<ContactResult> =>
			submitContact({ data: { ...fields, token, challenge, locale } }),
		onSettled: () => {
			setChallenge("");
			if (challengeSiteKey) setResetKey((key) => key + 1);
		},
		onSuccess: (result) => {
			if (result.ok) setFields(empty);
		},
	});
	const waitingChallenge = !!challengeSiteKey && !challenge;
	const result = mutation.data;
	const update =
		(key: keyof typeof empty) => (event: { target: { value: string } }) => {
			setFields((current) => ({ ...current, [key]: event.target.value }));
			if (mutation.data && !mutation.data.ok) mutation.reset();
		};

	if (result?.ok)
		return (
			<div className="rounded-lg border border-border p-6 bg-muted sm:p-8">
				<p role="status" className="text-lg font-medium">
					{t["form-success"]}
				</p>
				<Button
					type="button"
					variant="outline"
					className="mt-6"
					onClick={() => mutation.reset()}
				>
					{t["form-again"]}
				</Button>
			</div>
		);

	const error = mutation.isError
		? t["form-unavailable"]
		: result && !result.ok
			? t[`form-${result.error}`]
			: undefined;

	return (
		<form
			className="space-y-6 rounded-lg border border-border p-6 sm:p-8"
			onSubmit={(event) => {
				event.preventDefault();
				if (!mutation.isPending && !waitingChallenge) mutation.mutate();
			}}
		>
			<div className="grid gap-6 sm:grid-cols-2">
				<label>
					<span className={labelClass}>{t["form-name"]}</span>
					<input
						className={fieldClass}
						name="name"
						autoComplete="name"
						required
						minLength={2}
						maxLength={contactLimits.name}
						value={fields.name}
						onChange={update("name")}
					/>
				</label>
				<label>
					<span className={labelClass}>{t["form-email"]}</span>
					<input
						className={fieldClass}
						type="email"
						name="email"
						autoComplete="email"
						required
						maxLength={254}
						value={fields.email}
						onChange={update("email")}
					/>
				</label>
			</div>
			<label className="block">
				<span className={labelClass}>{t["form-subject"]}</span>
				<input
					className={fieldClass}
					name="subject"
					required
					minLength={3}
					maxLength={contactLimits.subject}
					value={fields.subject}
					onChange={update("subject")}
				/>
			</label>
			<label className="block">
				<span className={labelClass}>{t["form-message"]}</span>
				<textarea
					className={`${fieldClass} min-h-40 resize-y`}
					name="message"
					required
					minLength={10}
					maxLength={contactLimits.message}
					rows={6}
					value={fields.message}
					onChange={update("message")}
				/>
			</label>
			<div
				aria-hidden="true"
				className="absolute -left-[9999px] h-px w-px overflow-hidden"
			>
				<label>
					{t["form-honeypot"]}
					<input
						type="text"
						name="website"
						tabIndex={-1}
						autoComplete="off"
						value={fields.website}
						onChange={update("website")}
					/>
				</label>
			</div>
			{challengeSiteKey && (
				<TurnstileWidget
					siteKey={challengeSiteKey}
					locale={locale}
					resetKey={resetKey}
					onToken={setChallenge}
				/>
			)}
			<p className="text-sm text-muted-foreground">{t["form-privacy"]}</p>
			{error && (
				<p role="alert" className="text-red-500">
					{error}
				</p>
			)}
			<Button
				type="submit"
				size="lg"
				disabled={mutation.isPending || waitingChallenge}
			>
				{mutation.isPending ? t["form-pending"] : t["form-submit"]}
			</Button>
		</form>
	);
}
