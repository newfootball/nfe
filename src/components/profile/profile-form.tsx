import { Link, useRouter } from "@tanstack/react-router";
import { useRef, useState } from "react";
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
import {
	birthdayAllowed,
	latestBirthDate,
	PUBLIC_FIELDS,
	type PublicField,
} from "../../lib/profile-visibility";
import { CityField, readCityText, readPlace } from "../geo/city-field";
import { AvatarEditor } from "../media/avatar-editor";
import { Button } from "../ui/button";
import {
	ChipGroup,
	chip,
	inputClass,
	labelClass,
	Panel,
	PhysicalFields,
	readPhysical,
	SettingsPanel,
	type Tab,
} from "./profile-form-fields";

export function ProfileForm({
	own,
	locale,
	initialTab = "identity",
}: {
	own: OwnProfile;
	locale: Locale;
	initialTab?: Tab;
}) {
	const router = useRouter();
	const t = profileMessages[locale];
	const [error, setError] = useState("");
	const [busy, setBusy] = useState(false);
	const jumping = useRef(false);
	const p = own.profile;
	const d = own.details;
	const type = p?.userType;
	const storedBirthday = d?.birthday?.slice(0, 10) ?? null;
	const latestBirthday =
		storedBirthday && !birthdayAllowed(storedBirthday, null)
			? storedBirthday
			: latestBirthDate();
	const isPlayer = type === "PLAYER";
	const isClub = type === "CLUB";
	const hasBirth = isPlayer || type === "COACH" || type === "RECRUITER";
	const hasClub = hasBirth;
	const showLevel = hasLevel(type);
	const shareable = PUBLIC_FIELDS.filter((v) =>
		v === "AGE" ? hasBirth : v === "CLUB" ? hasClub : isPlayer,
	);
	const shown = own.identity?.publicFields ?? [];
	const tabs: Tab[] = [
		"identity",
		...(isPlayer ? (["pitch"] as const) : []),
		...(hasClub || isClub ? (["clubSection"] as const) : []),
		"settings",
	];
	const [tab, setTab] = useState<Tab>(
		tabs.includes(initialTab) ? initialTab : "identity",
	);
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
					className="absolute inset-0 opacity-0 cursor-pointer"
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
						? latestBirthday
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
				className="overflow-x-auto flex gap-1 border-b border-hair"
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
						className="shrink-0 border-b-2 border-transparent px-3 py-2.5 text-sm font-medium text-muted-foreground transition-colors cursor-pointer -mb-px focus-visible:outline-2 focus-visible:outline-ring aria-selected:border-primary hover:text-foreground aria-selected:text-foreground"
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
					name={p?.name ?? null}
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
							birthday: hasBirth ? nullable("birthDate") : storedBirthday,
							position: (isPlayer
								? f.getAll("position")
								: (p?.position ?? [])) as ProfileEdit["position"],
							foot: (isPlayer
								? f.getAll("foot")
								: (p?.foot ?? [])) as ProfileEdit["foot"],
							license: isPlayer ? nullable("license") : (d?.license ?? null),
							...(isPlayer ? readPhysical(f, d?.contract ?? null) : {}),
							scoutVisible: isPlayer ? f.has("scoutVisible") : undefined,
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
							publicFields:
								shareable.length > 0
									? PUBLIC_FIELDS.filter((v) =>
											shareable.includes(v)
												? f.getAll("publicFields").includes(v)
												: shown.includes(v),
										)
									: undefined,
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
									storedBirthday ?? "",
									"date",
									false,
								)}
							{!isClub &&
								field("fullName", t.fullName, d?.fullName ?? "", "text", false)}
						</div>
					)}
					{shareable.length > 0 && (
						<ChipGroup
							legend={t.publicFields}
							name="publicFields"
							options={shareable.map((v: PublicField) => [
								v,
								t.publicFieldLabels[v],
							])}
							checked={shown}
						/>
					)}
				</Panel>
				{isPlayer && (
					<Panel id="pitch" active={tab}>
						<ChipGroup
							legend={t.position}
							name="position"
							options={POSITIONS.map((v) => [v, positionMessages[locale][v]])}
							checked={p?.position}
						/>
						<ChipGroup
							legend={t.foot}
							name="foot"
							options={(["LEFT", "RIGHT"] as const).map((v) => [v, t.feet[v]])}
							checked={p?.foot}
						/>
						{field("license", t.license, d?.license ?? "", "text", false)}
						<PhysicalFields locale={locale} details={d} />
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
				<SettingsPanel active={tab} locale={locale} email={own.email} />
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
