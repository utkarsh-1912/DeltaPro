"use client";

import * as React from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Panel } from "@/components/page";
import { useToast } from "@/hooks/use-toast";
import { api, useApi } from "@/components/use-api";

const supported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const current = async () => (supported() ? (await (await navigator.serviceWorker.getRegistration("/"))?.pushManager.getSubscription()) ?? null : null);

/** Stops this browser getting notifications. Also used at sign-out, so the next person here doesn't see them. */
export async function turnOffPush() {
  const sub = await current().catch(() => null);
  if (!sub) return;
  await api("/api/me/push", { method: "DELETE", json: { endpoint: sub.endpoint } }).catch(() => {});
  await sub.unsubscribe().catch(() => {});
}

export function PushSettings() {
  const { toast } = useToast();
  const server = useApi<{ key: string | null }>("/api/me/push");
  const [state, setState] = React.useState<"loading" | "unsupported" | "blocked" | "off" | "on">("loading");
  const [busy, setBusy] = React.useState(false);
  const refresh = React.useCallback(async () => {
    if (!supported()) return setState("unsupported");
    if (Notification.permission === "denied") return setState("blocked");
    setState((await current().catch(() => null)) ? "on" : "off");
  }, []);
  React.useEffect(() => { refresh(); }, [refresh]);
  const key = server.data?.key;
  if (!key) return null;

  const change = async () => {
    setBusy(true);
    try {
      if (state === "on") await turnOffPush();
      else if ((await Notification.requestPermission()) === "granted") {
        await navigator.serviceWorker.register("/sw.js");
        const registration = await navigator.serviceWorker.ready;
        const sub = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
        // The server must know about it, or it would look on and never send anything.
        try { await api("/api/me/push", { method: "POST", json: sub.toJSON() }); } catch (e) { await sub.unsubscribe(); throw e; }
      }
    } catch (e: any) {
      toast({ variant: "destructive", title: "Notifications weren’t changed", description: e.message });
    } finally {
      await refresh();
      setBusy(false);
    }
  };
  const text = {
    loading: "Checking this device…",
    unsupported: "This browser can’t show them. On an iPhone or iPad, add DeltaPro to your Home Screen first and open it from there.",
    blocked: "Your browser is blocking them. Allow notifications for this site in its settings, then reload.",
    off: "Get shifts, approvals and reminders on this device, even when DeltaPro is closed.",
    on: "On. They can appear on your lock screen.",
  }[state];
  return (
    <Panel title="Notifications on this device" description="Applies to this browser only.">
      <div className="flex flex-wrap items-center justify-between gap-4 px-4 py-3">
        <p className="min-w-0 flex-1 basis-60 text-[13px] text-muted-foreground">{text}</p>
        {(state === "on" || state === "off") && <Button variant="outline" disabled={busy} onClick={change}>{busy && <Loader2 className="animate-spin" />}{state === "on" ? "Turn off" : "Turn on"}</Button>}
      </div>
    </Panel>
  );
}
