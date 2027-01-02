import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { type Locale, messages } from "../lib/messages";
import {
	notificationPreferencesOptions,
	setNotificationPreferences,
	subscribePush,
	unsubscribePush,
} from "../lib/notification";
import {
	MUTABLE_NOTIFICATION_TYPES,
	type MutableNotificationType,
} from "../lib/notification-contract";
import { notificationMessages } from "../lib/notification-messages";
import { needsHomeScreenInstall } from "../lib/push-device";
import { Button } from "./ui/button";

type Muted = {
	muted: MutableNotificationType[];
	pushMuted?: MutableNotificationType[];
};
type Device = "unknown" | "unsupported" | "install" | "denied" | "off" | "on";

const toggle = (
	list: MutableNotificationType[],
	type: MutableNotificationType,
	on: boolean,
) => (on ? list.filter((m) => m !== type) : [...list, type]);

function pushSupported() {
	return (
		typeof window !== "undefined" &&
		"serviceWorker" in navigator &&
		"PushManager" in window &&
		"Notification" in window
	);
}
function applicationServerKey(publicKey: string) {
	const base64 = publicKey.replace(/-/g, "+").replace(/_/g, "/");
	const binary = atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, "="));
	return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}
async function registration() {
	return (await navigator.serviceWorker.getRegistration("/")) ?? null;
}
function subscriptionInput(subscription: PushSubscription) {
	const json = subscription.toJSON();
	return {
		endpoint: subscription.endpoint,
		keys: { p256dh: json.keys?.p256dh ?? "", auth: json.keys?.auth ?? "" },
	};
}

async function disablePush(viewerId: string): Promise<Device> {
	const current = await (await registration())?.pushManager.getSubscription();
	if (current) {
		await unsubscribePush({ data: { viewerId, endpoint: current.endpoint } });
		await current.unsubscribe();
	}
	return "off";
}
async function enablePush(
	viewerId: string,
	locale: Locale,
	publicKey: string | null,
): Promise<Device> {
	const reg = await registration();
	if (!reg || !publicKey) throw new Error("unavailable");
	if ((await Notification.requestPermission()) !== "granted")
		return Notification.permission === "denied" ? "denied" : "off";
	// A subscription made with a rotated VAPID key cannot be reused.
	await (await reg.pushManager.getSubscription())?.unsubscribe();
	const subscription = await reg.pushManager.subscribe({
		userVisibleOnly: true,
		applicationServerKey: applicationServerKey(publicKey),
	});
	const r = await subscribePush({
		data: { viewerId, locale, ...subscriptionInput(subscription) },
	});
	if (!r.ok) {
		await subscription.unsubscribe();
		throw new Error(r.error);
	}
	return "on";
}

export function NotificationPreferencesForm({
	viewerId,
	locale,
}: {
	viewerId: string;
	locale: Locale;
}) {
	const t = notificationMessages[locale],
		client = useQueryClient(),
		options = notificationPreferencesOptions(viewerId),
		prefs = useQuery(options),
		[saved, setSaved] = useState(false);
	const save = useMutation({
		mutationFn: async (data: Muted) => {
			const r = await setNotificationPreferences({
				data: { viewerId, ...data },
			});
			if (!r.ok) throw new Error(r.error);
			return r.value;
		},
		onMutate: () => setSaved(false),
		onSuccess: (value) => {
			client.setQueryData(options.queryKey, value);
			setSaved(true);
		},
	});
	const muted = prefs.data?.muted ?? [],
		push = prefs.data?.push,
		pushMuted = push?.muted ?? [],
		withPush = Boolean(prefs.data?.available && push?.available);
	return (
		<div className="space-y-3">
			{prefs.isPending && (
				<p role="status" className="text-sm text-muted-foreground">
					{messages[locale].loading}
				</p>
			)}
			{prefs.isError && <p role="alert">{t.error}</p>}
			{prefs.data && !prefs.data.available && (
				<p className="text-sm text-muted-foreground">
					{t.preferencesUnavailable}
				</p>
			)}
			{prefs.data?.available && (
				<fieldset disabled={save.isPending} className="space-y-1">
					<legend className="pb-2 text-sm text-muted-foreground">
						{t.preferencesHint}
					</legend>
					{withPush && (
						<div
							aria-hidden="true"
							className="flex justify-end gap-6 uppercase tracking-[0.12em] text-[11px] text-muted-foreground"
						>
							<span>{t.inApp}</span>
							<span>{t.push}</span>
						</div>
					)}
					{MUTABLE_NOTIFICATION_TYPES.map((type) => (
						<div
							key={type}
							className="flex items-center justify-between gap-4 py-2 text-sm"
						>
							<span id={`notification-pref-label-${type}`}>
								{t.types[type]}
							</span>
							<span className="flex items-center gap-10">
								<input
									type="checkbox"
									className="size-4 accent-primary cursor-pointer"
									aria-label={`${t.types[type]} — ${t.inApp}`}
									data-testid={`notification-pref-${type}`}
									checked={!muted.includes(type)}
									onChange={(e) =>
										save.mutate({
											muted: toggle(muted, type, e.target.checked),
										})
									}
								/>
								{withPush && (
									<input
										type="checkbox"
										className="size-4 accent-primary cursor-pointer disabled:cursor-not-allowed"
										aria-label={`${t.types[type]} — ${t.push}`}
										data-testid={`notification-push-pref-${type}`}
										disabled={muted.includes(type)}
										checked={!muted.includes(type) && !pushMuted.includes(type)}
										onChange={(e) =>
											save.mutate({
												muted,
												pushMuted: toggle(pushMuted, type, e.target.checked),
											})
										}
									/>
								)}
							</span>
						</div>
					))}
					{withPush && (
						<p className="pt-2 text-xs text-muted-foreground">
							{t.pushColumnHint}
						</p>
					)}
				</fieldset>
			)}
			{save.isError && <p role="alert">{t.error}</p>}
			{saved && (
				<p role="status" className="text-xs text-muted-foreground">
					{t.preferencesSaved}
				</p>
			)}
			{prefs.data && (
				<PushDevice
					viewerId={viewerId}
					locale={locale}
					publicKey={withPush ? (push?.publicKey ?? null) : null}
				/>
			)}
		</div>
	);
}

function PushDevice({
	viewerId,
	locale,
	publicKey,
}: {
	viewerId: string;
	locale: Locale;
	publicKey: string | null;
}) {
	const t = notificationMessages[locale],
		[device, setDevice] = useState<Device>("unknown");
	useEffect(() => {
		if (!publicKey) return;
		if (!pushSupported())
			return setDevice(
				needsHomeScreenInstall(navigator) ? "install" : "unsupported",
			);
		if (Notification.permission === "denied") return setDevice("denied");
		let live = true;
		(async () => {
			const subscription = await (
				await registration()
			)?.pushManager.getSubscription();
			if (!live) return;
			setDevice(subscription ? "on" : "off");
			// Re-sync: the server may have dropped an expired or pruned row.
			if (subscription)
				await subscribePush({
					data: { viewerId, locale, ...subscriptionInput(subscription) },
				});
		})().catch(() => live && setDevice("off"));
		return () => {
			live = false;
		};
	}, [publicKey, viewerId, locale]);
	const change = useMutation({
		mutationFn: (enable: boolean) =>
			enable ? enablePush(viewerId, locale, publicKey) : disablePush(viewerId),
		onSuccess: setDevice,
	});
	return (
		<div
			className="space-y-2 border-t border-hair pt-4"
			data-testid="notification-push"
		>
			<p className="text-sm font-medium">{t.pushTitle}</p>
			{!publicKey ? (
				<p className="text-sm text-muted-foreground">{t.pushUnavailable}</p>
			) : device === "unsupported" ? (
				<p className="text-sm text-muted-foreground">{t.pushUnsupported}</p>
			) : device === "install" ? (
				<p className="text-sm text-muted-foreground">{t.pushInstall}</p>
			) : device === "denied" ? (
				<p className="text-sm text-muted-foreground">{t.pushDenied}</p>
			) : (
				<>
					<p className="text-sm text-muted-foreground">{t.pushHint}</p>
					{device === "on" && (
						<p role="status" className="text-xs text-muted-foreground">
							{t.pushOn}
						</p>
					)}
					<Button
						type="button"
						variant="outline"
						size="sm"
						disabled={device === "unknown" || change.isPending}
						onClick={() => change.mutate(device !== "on")}
					>
						{device === "on" ? t.pushDisable : t.pushEnable}
					</Button>
				</>
			)}
			{change.isError && <p role="alert">{t.pushError}</p>}
		</div>
	);
}
