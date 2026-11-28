#!/usr/bin/env node
// Generates a VAPID key pair for Web Push. Copy the output into your environment variables.
import * as webpush from "web-push";
const { publicKey, privateKey } = webpush.generateVAPIDKeys();
console.log(`NEXT_PUBLIC_VAPID_PUBLIC_KEY=${publicKey}`);
console.log(`VAPID_PRIVATE_KEY=${privateKey}`);
console.log(`VAPID_SUBJECT=mailto:you@example.com   # change to your email`);
