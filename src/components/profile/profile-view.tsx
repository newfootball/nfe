import { Link } from "@tanstack/react-router";
import { canonicalImage } from "../../lib/media-contract";
import { mediaMessages } from "../../lib/media-messages";
import type { Locale } from "../../lib/messages";
import { hasLevel, type PublicProfile } from "../../lib/profile-contract";
import { positionMessages, profileMessages } from "../../lib/profile-messages";
import { ageOf } from "../../lib/profile-visibility";
import { cn } from "../../lib/utils";
import { FollowControls } from "../follow/follow-controls";
import { Icon, type IconName } from "../home/icon";
import { Button } from "../ui/button";
import { AvailabilityToggle } from "./availability-toggle";
import { Avatar } from "./avatar";

function since(value: string, locale: Locale) {
	const date = new Date(value);
	if (Number.isNaN(date.getTime())) return null;
	return new Intl.DateTimeFormat(locale, {
		month: "long",
		year: "numeric",
	}).format(date);
}

function PitchLines() {
	return (
		<svg
			viewBox="0 0 240 160"
			aria-hidden="true"
			className="absolute right-0 h-44 w-auto text-foreground/[0.07] pointer-events-none -top-6 max-sm:hidden"
			fill="none"
			stroke="currentColor"
			strokeWidth="1"
		>
			<path d="M0 .5h239.5v159H0" />
			<path d="M239.5 40h-36v80h36M239.5 62h-12v36h12" />
			<path d="M203.5 62a24 24 0 0 0 0 36" />
			<circle cx="0" cy="80" r="34" />
			<circle cx="215" cy="80" r="1.5" fill="currentColor" />
		</svg>
	);
}

export function ProfileView({
	profile,
	locale,
	hub = false,
}: {
	profile: PublicProfile;
	locale: Locale;
	hub?: boolean;
}) {
	const t = profileMessages[locale];
	const role = t.types[profile.userType as keyof typeof t.types];
	const joined = since(profile.createdAt, locale);
	const open =
		profile.isOpen && hasLevel(profile.userType)
			? profile.userType === "CLUB"
				? t.recruiting
				: t.open
			: null;
	const facts = (
		[
			{
				icon: "ball",
				label: t.position,
				value: profile.position.map(
					(v) =>
						positionMessages[locale][v as keyof typeof positionMessages.fr],
				),
			},
			{
				icon: "boot",
				label: t.foot,
				value: profile.foot
					.map((v) => t.feet[v as keyof typeof t.feet])
					.join(" / "),
			},
			{
				icon: "info",
				label: t.level,
				value: profile.level ? t.levels[profile.level] : "",
			},
			{
				icon: "user",
				label: t.birthYear,
				value:
					profile.birthYear === null
						? ""
						: t.bornIn(profile.birthYear, ageOf(profile.birthYear)),
			},
			{
				icon: "shield",
				label: t.club,
				value: profile.club ?? "",
			},
			{
				icon: "flag",
				label: t.jerseyNumber,
				value: profile.jerseyNumber === null ? "" : `#${profile.jerseyNumber}`,
			},
			{
				icon: "location",
				label: t.city,
				value: profile.localisation?.split(",")[0]?.trim() ?? "",
			},
		] satisfies { icon: IconName; label: string; value: string | string[] }[]
	).filter((fact) => fact.value.length > 0);
	return (
		<article className="space-y-6">
			<header className="relative flex items-center gap-5 sm:gap-6">
				<PitchLines />
				<div className="relative shrink-0 rounded-full border border-primary p-[3px]">
					<Avatar
						name={profile.name}
						image={canonicalImage(profile.image)}
						size={104}
						className="size-20 sm:size-26"
						alt={t.avatar}
					/>
				</div>
				<div className="relative min-w-0">
					<div className="flex flex-wrap items-center gap-2">
						{role && (
							<p className="inline-flex items-center gap-1.5 px-2 py-0.5 font-label font-semibold tracking-[0.16em] uppercase bg-primary text-primary-foreground text-[11px]">
								{role}
							</p>
						)}
						{open && (
							<p className="inline-flex items-center gap-1.5 border border-primary px-2 py-0.5 font-label font-semibold tracking-[0.16em] uppercase text-primary text-[11px]">
								<span
									aria-hidden="true"
									className="size-1.5 rounded-full bg-primary"
								/>
								{open}
							</p>
						)}
						{profile.verified && (
							<p
								className="inline-flex items-center gap-1 border border-primary px-2 py-0.5 font-label font-semibold tracking-[0.16em] uppercase text-primary text-[11px]"
								data-testid="profile-verified"
							>
								<Icon name="check" className="size-3.5" />
								{t.verified}
							</p>
						)}
					</div>
					<h1
						className="mt-2 font-display font-normal leading-[0.95] uppercase text-[32px] break-words sm:text-[46px]"
						data-testid="profile-name"
					>
						{profile.name}
					</h1>
					<p className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-2 text-[13px] text-muted-foreground">
						{profile.localisation && (
							<span className="inline-flex items-center gap-1">
								<Icon name="location" className="size-4" />
								{profile.localisation}
							</span>
						)}
						{joined && (
							<span>
								{t.since} {joined}
							</span>
						)}
					</p>
				</div>
			</header>
			<FollowControls
				id={profile.id}
				locale={locale}
				shareable={!hub}
				owner={
					<>
						<Button asChild size="lg">
							<Link to="/$locale/publish" params={{ locale }}>
								<Icon name="video" />
								{mediaMessages[locale].publish}
							</Link>
						</Button>
						<Button asChild variant="outline" size="lg">
							<Link to="/$locale/profile/edit-user" params={{ locale }}>
								<Icon name="edit" />
								{t.editShort}
							</Link>
						</Button>
					</>
				}
			/>
			{hub && <AvailabilityToggle profile={profile} locale={locale} />}
			{profile.biography && (
				<p className="border-l-2 border-primary pl-4 whitespace-pre-wrap leading-relaxed text-[15px]">
					{profile.biography}
				</p>
			)}
			{facts.length > 0 && (
				<dl className="grid grid-cols-2 gap-x-6 gap-y-5 border-y border-hair py-5 sm:grid-cols-3">
					{facts.map((fact) => (
						<div
							key={fact.label}
							className={cn(
								"min-w-0",
								Array.isArray(fact.value) && "col-span-full",
							)}
						>
							<dt className="flex items-center gap-1.5 font-label tracking-[0.16em] uppercase text-[11px] text-muted-foreground">
								<Icon name={fact.icon} className="shrink-0 size-4" />
								{fact.label}
							</dt>
							{Array.isArray(fact.value) ? (
								<dd className="flex flex-wrap gap-1.5 mt-2">
									{fact.value.map((item) => (
										<span
											key={item}
											className="border border-hair px-2.5 py-1 font-medium leading-none text-[13px]"
										>
											{item}
										</span>
									))}
								</dd>
							) : (
								<dd className="mt-1.5 font-medium leading-snug text-[15px] break-words">
									{fact.value}
								</dd>
							)}
						</div>
					))}
				</dl>
			)}
		</article>
	);
}
