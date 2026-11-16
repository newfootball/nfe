import { createECDH } from "node:crypto";

export type VapidKeys = { publicKey: string; privateKey: string };
export type VapidConfig = VapidKeys & { subject: string };

const raw = (value: string) => Buffer.from(value, "base64url");

export function vapidKeysValid({ publicKey, privateKey }: VapidKeys) {
	try {
		const pub = raw(publicKey),
			priv = raw(privateKey);
		if (pub.length !== 65 || pub[0] !== 4 || priv.length !== 32) return false;
		const ecdh = createECDH("prime256v1");
		ecdh.setPrivateKey(priv);
		return ecdh.getPublicKey().equals(pub);
	} catch {
		return false;
	}
}
export const vapidSubjectValid = (subject: string) =>
	/^mailto:[^\s@]+@[^\s@]+$/.test(subject) ||
	/^https:\/\/[^\s/]+(\/\S*)?$/.test(subject);

// Push is optional: all three variables set and valid, or push stays off.
export function vapidConfig(
	env: Record<string, string | undefined> = process.env,
): VapidConfig | null {
	const publicKey = env.START_WEB_PUSH_PUBLIC_KEY?.trim(),
		privateKey = env.START_WEB_PUSH_PRIVATE_KEY?.trim(),
		subject = env.START_WEB_PUSH_SUBJECT?.trim();
	if (!publicKey || !privateKey || !subject) return null;
	if (!vapidKeysValid({ publicKey, privateKey }) || !vapidSubjectValid(subject))
		return null;
	return { publicKey, privateKey, subject };
}
