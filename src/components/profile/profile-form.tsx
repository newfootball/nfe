import { Link, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { setPreferredLocale } from "../../lib/locale";
import type { Locale } from "../../lib/messages";
import { saveProfile } from "../../lib/profile";
import type { OwnProfile } from "../../lib/profile.server";
import { POSITIONS } from "../../lib/profile-contract";
import type { ProfileEdit } from "../../lib/profile-input";
import { positionMessages, profileMessages } from "../../lib/profile-messages";
import { CityField, readCityText, readPlace } from "../geo/city-field";
import { AvatarEditor } from "../media/avatar-editor";
import { pageWidth } from "../page-container";
import { Button } from "../ui/button";

const inputClass =
	"block w-full rounded-md border bg-background px-3 py-2 text-foreground focus-visible:outline-2 focus-visible:outline-ring";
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
	const p = own.profile;
	const d = own.details;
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
		<label className="block space-y-2">
			{label}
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
	const positions = (
		<fieldset className="space-y-2">
			<legend>{t.position}</legend>
			<div className="grid gap-2 sm:grid-cols-2">
				{POSITIONS.map((v) => (
					<label key={v} className="flex gap-2">
						<input
							type="checkbox"
							name="position"
							value={v}
							defaultChecked={p?.position.includes(v)}
						/>
						{positionMessages[locale][v]}
					</label>
				))}
			</div>
		</fieldset>
	);
	return (
		<section className={`space-y-6 mx-auto ${pageWidth.narrow}`}>
			<h1 className="text-3xl font-bold">{t.edit}</h1>
			<p>{t.privateNotice}</p>
			<AvatarEditor
				key={own.id}
				viewerId={own.id}
				locale={locale}
				image={p?.image ?? null}
			/>
			<p className="text-sm">
				{t.roleLabel} ·{" "}
				<span className="font-medium">
					{p
						? (t.types[p.userType as keyof typeof t.types] ?? p.userType)
						: "—"}
				</span>{" "}
				<span className="text-muted-foreground">{t.roleReadonly}</span>
			</p>
			<form
				className="space-y-5"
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
							fullName: nullable("fullName"),
							birthday: nullable("birthDate"),
							position: f.getAll("position") as ProfileEdit["position"],
							foot: f.getAll("foot") as ProfileEdit["foot"],
							license: nullable("license"),
							clubSize:
								p?.userType === "CLUB" ? Number(str("clubSize")) || null : null,
							clubPosition:
								p?.userType === "CLUB" ? nullable("clubPosition") : null,
							jerseyNumber:
								str("jerseyNumber") === "" ? null : Number(str("jerseyNumber")),
							club: p?.userType === "CLUB" ? null : nullable("club"),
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
				{field("name", t.name, p?.name ?? "", "text", true, 128)}
				<CityField
					locale={locale}
					label={t.city}
					inputClassName={inputClass}
					defaultPlace={own.place}
					defaultText={p?.localisation ?? ""}
				/>
				<label className="block">
					{t.biography}
					<textarea
						className={inputClass}
						name="biography"
						maxLength={65535}
						defaultValue={p?.biography ?? ""}
					/>
				</label>
				{field(
					"birthDate",
					t.birthDate,
					d?.birthday?.slice(0, 10) ?? "",
					"date",
				)}
				{
					<>
						{positions}
						<fieldset>
							<legend>{t.foot}</legend>
							{(["LEFT", "RIGHT"] as const).map((v) => (
								<label className="mr-4" key={v}>
									<input
										type="checkbox"
										name="foot"
										value={v}
										defaultChecked={p?.foot.includes(v)}
									/>
									{t.feet[v]}
								</label>
							))}
						</fieldset>
						{field("license", t.license, d?.license ?? "")}
					</>
				}
				{
					<div className="grid grid-cols-[6rem_1fr] gap-3">
						<label className="block space-y-2">
							{t.jerseyNumber}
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
						{p?.userType !== "CLUB" &&
							field(
								"club",
								t.club,
								own.identity?.club ?? "",
								"text",
								false,
								128,
							)}
					</div>
				}
				{field("fullName", t.fullName, d?.fullName ?? "")}
				{p?.userType === "CLUB" && (
					<>
						{field("clubSize", t.clubSize, d?.clubSize ?? "", "number", true)}
						{field(
							"clubPosition",
							t.clubPosition,
							d?.clubPosition ?? "",
							"text",
							true,
						)}
					</>
				)}
				<label className="block">
					{t.email}
					<input
						className={inputClass}
						type="email"
						value={own.email}
						readOnly
					/>
				</label>
				<p>
					{t.emailReadonly}{" "}
					<Link
						className="underline"
						to="/$locale/profile/account-security"
						params={{ locale }}
					>
						{t.security}
					</Link>
				</p>
				<label>
					{t.locale}
					<select className={inputClass} name="locale" defaultValue={locale}>
						<option value="fr">Français</option>
						<option value="en">English</option>
					</select>
				</label>
				{error && <p role="alert">{error}</p>}
				<div className="flex gap-4">
					<Button disabled={busy} type="submit">
						{t.save}
					</Button>
				</div>
			</form>
		</section>
	);
}
