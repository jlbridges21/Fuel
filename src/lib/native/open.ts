"use client";
import { NATIVE } from "./flag";
import { native } from "./native";

/** Go to another website: this tab on the web, a Safari sheet in the iPhone app. Resolves when the person is back (app only). */
export async function openWebsite(url: string): Promise<void> {
  if (!NATIVE) {
    window.location.href = url;
    return new Promise(() => undefined);
  }
  const { Browser } = await native();
  let back: () => void = () => undefined;
  const closed = new Promise<void>((r) => (back = r));
  const listener = await Browser.addListener("browserFinished", () => back());
  try {
    await Browser.open({ url });
    await closed;
  } finally {
    await listener.remove();
  }
}
