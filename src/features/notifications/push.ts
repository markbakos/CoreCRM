import { getPushKey, removeSubscription, sendSubscription } from "./api";

export type PushSupport =
  { supported: true } | { supported: false; reason: string };

/** Whether this browser can receive push, and if not, why, in words for the person. */
export function pushSupport(): PushSupport {
  if (!window.isSecureContext)
    return {
      supported: false,
      reason:
        "Push notifications need the site to be opened over HTTPS. Ask whoever set up CoreCRM.",
    };
  if (!("serviceWorker" in navigator) || !("PushManager" in window))
    return {
      supported: false,
      reason:
        "This browser cannot receive push notifications. On iPhone and iPad, add CoreCRM to the home screen first.",
    };
  return { supported: true };
}

const registration = () =>
  navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`);

function keyBytes(key: string) {
  const padded = key.replace(/-/g, "+").replace(/_/g, "/");
  const text = atob(padded + "=".repeat((4 - (padded.length % 4)) % 4));
  return Uint8Array.from(text, (char) => char.charCodeAt(0));
}

/** Whether this device already receives push for this account. */
export async function isSubscribed() {
  if (!pushSupport().supported) return false;
  const found = await navigator.serviceWorker.getRegistration();
  return (await found?.pushManager.getSubscription()) != null;
}

/** Asks permission, subscribes this device and tells the server. */
export async function enablePush() {
  if (Notification.permission === "denied")
    throw new Error(
      "Notifications are blocked for this site. Allow them in the browser's site settings, then try again.",
    );
  const permission = await Notification.requestPermission();
  if (permission !== "granted")
    throw new Error("Notifications were not allowed on this device.");
  const worker = await registration();
  await navigator.serviceWorker.ready;
  const { publicKey } = await getPushKey();
  const subscription = await worker.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: keyBytes(publicKey),
  });
  await sendSubscription(subscription.toJSON());
}

export async function disablePush() {
  const found = await navigator.serviceWorker.getRegistration();
  const subscription = await found?.pushManager.getSubscription();
  if (!subscription) return;
  await removeSubscription(subscription.endpoint);
  await subscription.unsubscribe();
}
