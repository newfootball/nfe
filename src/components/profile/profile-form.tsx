import { Link, useRouter } from "@tanstack/react-router";
import { type ReactNode, useRef, useState } from "react";
import { setPreferredLocale } from "../../lib/locale";
import type { Locale } from "../../lib/messages";
import { saveProfile } from "../../lib/profile";
import type { OwnProfile } from "../../lib/profile.server";
import {
	hasLevel,
	LEVELS,
	type Level,
	POSITIONS,
} from "../../lib/profile-contract";
import type { ProfileEdit } from "../../lib/profile-input";
import { positionMessages, profileMessages } from "../../lib/profile-messages";
import { CityField, readCityText, readPlace } from "../geo/city-field";
import { AvatarEditor } from "../media/avatar-editor";
import { Button } from "../ui/button";

const inputClass =
	"block w-full rounded-md border border-hair bg-background px-3 py-2.5 text-foreground placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-ring read-only:cursor-default read-only:bg-muted/40 read-only:text-muted-foreground";
const labelClass = "text-sm font-medium";
const chip =
	"relative cursor-pointer rounded-full border border-hair px-3 py-1.5 text-sm transition-colors hover:border-foreground has-[:checked]:border-primary has-[:checked]:bg-primary has-[:checked]:text-primary-foreground has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ring";

type Tab = "identity" | "pitch" | "clubSection" | "settings";

function Panel({
	id,
	active,
	children,
}: {
	id: Tab;
	active: Tab;
	children: ReactNode;
}) {
	return (
		<div
			role="tabpanel"
			id={`panel-${id}`}
			aria-labelledby={`tab-${id}`}
			data-tab={id}
			hidden={active !== id}
			className="space-y-4"
		>
			{children}
		</div>
	);
}

export function ProfileForm({
	own,
	locale,
}: {
	own: OwnProfile;
	locale: Locale;
}) {
	const router = useRouter();
	const t = profileMessages[locale];
	const [error, setError] = useState("");
	const [busy, setBusy] = useState(false);
	const [tab, setTab] = useState<Tab>("identity");
	const jumping = useRef(false);
	const p = own.profile;
	const d = own.details;
	const type = p?.userType;
	const isPlayer = type === "PLAYER";
	const isClub = type === "CLUB";
	const hasBirth = isPlayer || type === "COACH" || type === "RECRUITER";
	const hasClub = hasBirth;
	const showLevel = hasLevel(type);
	const tabs: Tab[] = [
		"identity",
		...(isPlayer ? (["pitch"] as const) : []),
		...(hasClub || isClub ? (["clubSection"] as const) : []),
		"settings",
	];
	const scout = showLevel && (
		<div className="grid gap-4 sm:grid-cols-2 sm:items-end">
			<label className="block space-y-1.5">
				<span className={labelClass}>{t.level}</span>
				<select
					className={inputClass}
					name="level"
					defaultValue={p?.level ?? ""}
				>
					<option value="">{t.noLevel}</option>
					{LEVELS.map((v) => (
						<option key={v} value={v}>
							{t.levels[v]}
						</option>
					))}
				</select>
			</label>
			<label className={`${chip} w-fit sm:mb-1.5`}>
				<input
					type="checkbox"
					name="isOpen"
					defaultChecked={p?.isOpen}
					className="absolute inset-0 cursor-pointer opacity-0"
				/>
				{isClub ? t.recruiting : t.open}
			</label>
		</div>
	);
	async function refresh() {
		await router.invalidate();
	}
	const field = (
		name: string,
		label: string,
		value: string | number = "",
		kind = "text",
		required = false,
		maxLength = 255,
	) => (
		<label className="block space-y-1.5">
			<span className={labelClass}>{label}</span>
			<input
				className={inputClass}
				name={name}
				type={kind}
				defaultValue={value}
				required={required}
				maxLength={maxLength}
				min={kind === "number" ? 1 : undefined}
				max={
					kind === "date"
						? new Date().toISOString().slice(0, 10)
						: kind === "number"
							? 2147483647
							: undefined
				}
			/>
		</label>
	);
	return (
		<section className="space-y-6">
			<header className="space-y-1">
				<h1 className="text-3xl font-bold">{t.edit}</h1>
				<p className="text-sm text-muted-foreground">
					{t.roleLabel} ·{" "}
					<span className="font-medium text-foreground">
						{p
							? (t.types[p.userType as keyof typeof t.types] ?? p.userType)
							: "—"}
					</span>{" "}
					· {t.roleReadonly}
				</p>
			</header>
			<p className="text-sm text-muted-foreground">{t.privateNotice}</p>
			<div
				role="tablist"
				aria-label={t.edit}
				className="flex gap-1 overflow-x-auto border-b border-hair"
				onKeyDown={(event) => {
					const i = tabs.indexOf(tab);
					const index: Record<string, number> = {
						ArrowRight: (i + 1) % tabs.length,
						ArrowLeft: (i - 1 + tabs.length) % tabs.length,
						Home: 0,
						End: tabs.length - 1,
					};
					const next = tabs[index[event.key] ?? -1];
					if (!next) return;
					event.preventDefault();
					setTab(next);
					document.getElementById(`tab-${next}`)?.focus();
				}}
			>
				{tabs.map((v) => (
					<button
						key={v}
						type="button"
						role="tab"
						id={`tab-${v}`}
						aria-selected={tab === v}
						aria-controls={`panel-${v}`}
						tabIndex={tab === v ? 0 : -1}
						onClick={() => setTab(v)}
						className="-mb-px shrink-0 cursor-pointer border-b-2 border-transparent px-3 py-2.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring aria-selected:border-primary aria-selected:text-foreground"
					>
						{t[v]}
					</button>
				))}
			</div>
			<div hidden={tab !== "identity"}>
				<AvatarEditor
					key={own.id}
					viewerId={own.id}
					locale={locale}
					image={p?.image ?? null}
				/>
			</div>
			<form
				className="space-y-8"
				onInvalidCapture={(event) => {
					const target = event.target as HTMLInputElement;
					const owner = target.closest<HTMLElement>("[data-tab]")?.dataset
						.tab as Tab | undefined;
					if (jumping.current || !owner || owner === tab) return;
					jumping.current = true;
					setTab(owner);
					requestAnimationFrame(() => {
						jumping.current = false;
						target.reportValidity();
					});
				}}
				onSubmit={async (event) => {
					event.preventDefault();
					setBusy(true);
					setError("");
					const f = new FormData(event.currentTarget);
					const str = (key: string) => String(f.get(key) ?? "");
					const nullable = (key: string) => str(key) || null;
					const place = readPlace(f);
					try {
						const data: ProfileEdit = {
							name: str("name"),
							biography: nullable("biography"),
							localisation: place?.label ?? (readCityText(f) || null),
							place,
							fullName: isClub ? (d?.fullName ?? null) : nullable("fullName"),
							birthday: hasBirth
								? nullable("birthDate")
								: (d?.birthday?.slice(0, 10) ?? null),
							position: (isPlayer
								? f.getAll("position")
								: (p?.position ?? [])) as ProfileEdit["position"],
							foot: (isPlayer
								? f.getAll("foot")
								: (p?.foot ?? [])) as ProfileEdit["foot"],
							license: isPlayer ? nullable("license") : (d?.license ?? null),
							clubSize: isClub ? Number(str("clubSize")) || null : null,
							clubPosition: isClub ? nullable("clubPosition") : null,
							jerseyNumber: !isPlayer
								? undefined
								: str("jerseyNumber") === ""
									? null
									: Number(str("jerseyNumber")),
							club: hasClub ? nullable("club") : undefined,
							level: showLevel
								? (nullable("level") as Level | null)
								: undefined,
							isOpen: showLevel ? f.has("isOpen") : undefined,
						};
						const result = await saveProfile({ data });
						if (!result.ok) {
							setError(t.errors[result.error]);
							return;
						}
						const preferred = str("locale");
						if (preferred === "fr" || preferred === "en") {
							const saved = await setPreferredLocale({
								data: { locale: preferred },
							});
							if (!saved.ok) {
								setError(
									t.errors[
										saved.error === "credentials" ? "unauthorized" : saved.error
									],
								);
								await refresh();
								return;
							}
						}
						await refresh();
						await router.navigate({
							to: "/$locale/profile",
							params: { locale },
						});
					} catch {
						setError(t.errors.unavailable);
					} finally {
						setBusy(false);
					}
				}}
			>
				<Panel id="identity" active={tab}>
					{field("name", t.name, p?.name ?? "", "text", true, 128)}
					<CityField
						locale={locale}
						label={t.city}
						labelClassName={labelClass}
						inputClassName={inputClass}
						defaultPlace={own.place}
						defaultText={p?.localisation ?? ""}
					/>
					<label className="block space-y-1.5">
						<span className={labelClass}>{t.biography}</span>
						<textarea
							className={`${inputClass} min-h-32 resize-y`}
							name="biography"
							maxLength={65535}
							defaultValue={p?.biography ?? ""}
						/>
					</label>
					{(hasBirth || !isClub) && (
						<div className="grid gap-4 sm:grid-cols-2">
							{hasBirth &&
								field(
									"birthDate",
									t.birthDate,
									d?.birthday?.slice(0, 10) ?? "",
									"date",
									false,
								)}
							{!isClub &&
								field("fullName", t.fullName, d?.fullName ?? "", "text", false)}
						</div>
					)}
				</Panel>
				{isPlayer && (
					<Panel id="pitch" active={tab}>
						<fieldset className="space-y-2">
							<legend className={`${labelClass} mb-2`}>{t.position}</legend>
							<div className="flex flex-wrap gap-2">
								{POSITIONS.map((v) => (
									<label key={v} className={chip}>
										<input
											type="checkbox"
											name="position"
											value={v}
											defaultChecked={p?.position.includes(v)}
											className="absolute inset-0 cursor-pointer opacity-0"
										/>
										{positionMessages[locale][v]}
									</label>
								))}
							</div>
						</fieldset>
						<fieldset className="space-y-2">
							<legend className={`${labelClass} mb-2`}>{t.foot}</legend>
							<div className="flex flex-wrap gap-2">
								{(["LEFT", "RIGHT"] as const).map((v) => (
									<label key={v} className={chip}>
										<input
											type="checkbox"
											name="foot"
											value={v}
											defaultChecked={p?.foot.includes(v)}
											className="absolute inset-0 cursor-pointer opacity-0"
										/>
										{t.feet[v]}
									</label>
								))}
							</div>
						</fieldset>
						{field("license", t.license, d?.license ?? "", "text", false)}
						{scout}
					</Panel>
				)}
				{(hasClub || isClub) && (
					<Panel id="clubSection" active={tab}>
						{hasClub && (
							<div
								className={isPlayer ? "grid grid-cols-[6rem_1fr] gap-4" : ""}
							>
								{isPlayer && (
									<label className="block space-y-1.5">
										<span className={labelClass}>{t.jerseyNumber}</span>
										<input
											className={`${inputClass} font-display tabular-nums`}
											name="jerseyNumber"
											type="number"
											inputMode="numeric"
											min={0}
											max={99}
											defaultValue={own.identity?.jerseyNumber ?? ""}
										/>
									</label>
								)}
								{field(
									"club",
									t.club,
									own.identity?.club ?? "",
									"text",
									false,
									128,
								)}
							</div>
						)}
						{isClub && (
							<div className="grid gap-4 sm:grid-cols-[8rem_1fr]">
								{field(
									"clubSize",
									t.clubSize,
									d?.clubSize ?? "",
									"number",
									true,
								)}
								{field(
									"clubPosition",
									t.clubPosition,
									d?.clubPosition ?? "",
									"text",
									true,
								)}
							</div>
						)}
						{!isPlayer && scout}
					</Panel>
				)}
				<Panel id="settings" active={tab}>
					<label className="block space-y-1.5">
						<span className={labelClass}>{t.locale}</span>
						<select className={inputClass} name="locale" defaultValue={locale}>
							<option value="fr">Français</option>
							<option value="en">English</option>
						</select>
					</label>
					<label className="block space-y-1.5">
						<span className={labelClass}>{t.email}</span>
						<input
							className={inputClass}
							type="email"
							value={own.email}
							readOnly
						/>
					</label>
					<p className="text-sm text-muted-foreground">
						{t.emailReadonly}{" "}
						<Link
							className="text-foreground underline underline-offset-4"
							to="/$locale/profile/account-security"
							params={{ locale }}
						>
							{t.security}
						</Link>
					</p>
				</Panel>
				<div className="space-y-2 border-t border-hair pt-5">
					{error && (
						<p role="alert" className="text-sm text-destructive">
							{error}
						</p>
					)}
					<div className="flex items-center gap-3">
						<Button disabled={busy} type="submit">
							{t.save}
						</Button>
						<Button asChild variant="outline">
							<Link to="/$locale/profile" params={{ locale }}>
								{t.back}
							</Link>
						</Button>
					</div>
				</div>
			</form>
		</section>
	);
}
