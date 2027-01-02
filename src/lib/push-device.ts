type Subscription = { endpoint: string; unsubscribe(): Promise<boolean> };
export type PushDeviceDeps = {
	subscription(): Promise<Subscription | null | undefined>;
	forget(endpoint: string): Promise<unknown>;
};

export async function browserPushSubscription() {
	if (typeof navigator === "undefined" || !("serviceWorker" in navigator))
		return null;
	const registration = await navigator.serviceWorker.getRegistration("/");
	return (await registration?.pushManager.getSubscription()) ?? null;
}

// Sign-out must never wait on push: every failure is swallowed and the whole
// release is capped, so a shared device stops getting the previous account's pushes.
export async function releasePushDevice(
	deps: PushDeviceDeps,
	timeoutMs = 2000,
) {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const release = (async () => {
		const subscription = await deps.subscription();
		if (!subscription) return;
		await deps.forget(subscription.endpoint).catch(() => undefined);
		await subscription.unsubscribe();
	})().catch(() => undefined);
	const cap = new Promise<void>((resolve) => {
		timer = setTimeout(resolve, timeoutMs);
	});
	await Promise.race([release, cap]);
	clearTimeout(timer);
}

// iOS exposes Web Push only to a site opened from the home screen. iPadOS
// reports a Mac user agent, told apart by its touch screen.
export function needsHomeScreenInstall(device: {
	userAgent: string;
	maxTouchPoints: number;
	standalone?: boolean;
}) {
	const ios =
		/iPhone|iPad|iPod/.test(device.userAgent) ||
		(/Macintosh/.test(device.userAgent) && device.maxTouchPoints > 1);
	return ios && device.standalone !== true;
}
