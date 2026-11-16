import { createECDH } from "node:crypto";

// Prints a fresh VAPID key pair for START_WEB_PUSH_PUBLIC_KEY / _PRIVATE_KEY.
const ecdh = createECDH("prime256v1");
ecdh.generateKeys();
console.log(
	`START_WEB_PUSH_PUBLIC_KEY=${ecdh.getPublicKey().toString("base64url")}`,
);
console.log(
	`START_WEB_PUSH_PRIVATE_KEY=${ecdh.getPrivateKey().toString("base64url")}`,
);
