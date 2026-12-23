"use client";

import * as React from "react";
import { useSession } from "next-auth/react";
import { CalendarX, Check, CircleAlert, CircleCheck, Loader2, Minus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Callout, FieldLabel, Panel, Stat, StatGrid } from "@/components/page";
import { api } from "@/components/use-api";
import { useRegion } from "@/components/region";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { ConfirmDialog, messageOf } from "./parts";

export type Plan = { id: string; name: string; seats: number | null; price: string; blurb: string; features: string[] };
export type Billing = {
  /** Whether plans can be paid for online. */
  on: boolean;
  prices: Record<string, { amount: number; currency: string } | null>;
  subscription: { status: string; live: boolean; plan: string; seats: number; currentPeriodEnd: string | null; endsAt: string | null } | null;
};

let paddle: Promise<any> | null = null;
let onPaddleEvent: (name: string) => void = () => {};

/** Loads Paddle's checkout once per page; it refuses to be set up twice. */
function loadPaddle(token: string, sandbox: boolean) {
  paddle ??= new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://cdn.paddle.com/paddle/v2/paddle.js";
    script.onload = () => {
      const p = (window as any).Paddle;
      if (sandbox) p.Environment.set("sandbox");
      p.Initialize({ token, eventCallback: (e: { name?: string }) => onPaddleEvent(e.name ?? "") });
      resolve(p);
    };
    script.onerror = () => {
      script.remove();
      paddle = null;
      reject(new Error("The payment window couldn’t load. Turn off any ad blocker for this page and try again."));
    };
    document.head.append(script);
  });
  return paddle;
}

type Payment = "confirming" | "done" | "late" | "review";

export function Plans({ plan, plans, seats, featureLabels, billing, editable, onSaved }: { plan: Plan; plans: Plan[]; seats: { used: number; limit: number | null }; featureLabels: Record<string, string>; billing?: Billing | null; editable: boolean; onSaved: () => void }) {
  const { update } = useSession();
  const { toast } = useToast();
  const { number, money, moment } = useRegion();
  const [target, setTarget] = React.useState<Plan | null>(null);
  const [wanted, setWanted] = React.useState("");
  const [payment, setPayment] = React.useState<Payment | null>(null);
  const [opening, setOpening] = React.useState(false);
  const mounted = React.useRef(true);
  React.useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const sub = billing?.subscription;
  const live = sub?.live ? sub : null;
  const priceOf = (p: Plan) => billing?.prices[p.id];
  const priceText = (p: Plan) => {
    const price = priceOf(p);
    return price ? `${money(price.amount, price.currency)} per person a month` : p.price === "Free" || !billing?.on ? p.price : "Price shown at checkout";
  };
  // A plan someone set up by hand keeps the old way of changing it.
  const canBuy = !!billing?.on && !live && plan.id === "STARTER";
  const locked = !!live && (!billing?.on || live.status === "past_due" || !!live.endsAt || payment === "confirming");

  const open = (p: Plan) => {
    setWanted(String(live?.seats ?? Math.max(seats.used, 1)));
    setTarget(p);
  };
  const refresh = async () => {
    await update();
    onSaved();
  };

  const portal = async (page: "overview" | "card" | "cancel") => {
    setOpening(true);
    try {
      window.location.assign((await api<{ url: string }>("/api/billing/portal", { method: "POST", json: { page } })).url);
    } catch (e) {
      toast({ title: "Couldn’t open billing", description: messageOf(e), variant: "destructive" });
      setOpening(false);
    }
  };

  const confirmPayment = async (transactionId: string) => {
    setPayment("confirming");
    for (let i = 0; i < 15 && mounted.current; i++) {
      // Paddle needs a moment to create the subscription, and one failed look isn't a failed payment.
      const state = await api<{ state: string }>(`/api/billing/checkout/${transactionId}`, { method: "POST" }).then(r => r.state, () => "open");
      if (state === "done" || state === "review") {
        setPayment(state);
        return refresh();
      }
      await new Promise(r => setTimeout(r, 2000));
    }
    setPayment("late");
  };

  const seatCount = () => {
    const n = Number(wanted);
    if (!Number.isInteger(n) || n < 1) throw new Error("Enter a whole number of seats.");
    if (n < seats.used) throw new Error(`You have ${number(seats.used)} active people, so you need at least ${number(seats.used)} seats.`);
    if (target?.seats && n > target.seats) throw new Error(`${target.name} is for up to ${number(target.seats)} people.`);
    return n;
  };

  const buy = async () => {
    const checkout = await api<{ transactionId: string; token: string; sandbox: boolean }>("/api/billing/checkout", { method: "POST", json: { plan: target!.id, seats: seatCount() } });
    const p = await loadPaddle(checkout.token, checkout.sandbox);
    onPaddleEvent = name => {
      if (name === "checkout.completed") void confirmPayment(checkout.transactionId);
    };
    setPayment(null);
    setTarget(null); // our dialog would keep the keyboard focus from the payment window
    p.Checkout.open({ transactionId: checkout.transactionId, settings: { displayMode: "overlay", theme: document.documentElement.classList.contains("dark") ? "dark" : "light" } });
  };
  const changeSubscription = async () => {
    const n = seatCount();
    await api("/api/billing/seats", { method: "PATCH", json: { plan: target!.id, seats: n } });
    toast({ title: `You’re on ${target!.name} with ${number(n)} ${n === 1 ? "seat" : "seats"}` });
    setTarget(null);
    await refresh();
  };
  const changeByHand = async () => {
    await api("/api/organization", { method: "PATCH", json: { plan: target!.id } });
    toast({ title: `You’re on ${target!.name}` });
    setTarget(null);
    await refresh();
  };

  const lost = target ? plan.features.filter(f => !target.features.includes(f)) : [];
  const lostList = lost.length > 0 && <div>Everyone loses access to these right away. Nothing is deleted.<ul className="mt-2 list-disc pl-5">{lost.map(f => <li key={f}>{featureLabels[f]}</li>)}</ul></div>;
  const total = () => {
    const price = target && priceOf(target), n = Number(wanted);
    return price && Number.isInteger(n) && n > 0 ? `${money(price.amount * n, price.currency)} a month` : null;
  };
  const unchanged = !!live && target?.id === live.plan && Number(wanted) === live.seats;

  const button = (p: Plan) => {
    const current = p.id === plan.id;
    if (live && p.id === "STARTER") return <Button className="mt-4" variant="outline" disabled={!editable || locked || opening} onClick={() => portal("cancel")}>Cancel subscription</Button>;
    if (live) return <Button className="mt-4" variant="outline" disabled={!editable || locked} onClick={() => open(p)}>{current ? "Change seats" : `Switch to ${p.name}`}</Button>;
    return <Button className="mt-4" variant={canBuy && !current ? "default" : "outline"} disabled={current || !editable || payment === "confirming"} onClick={() => open(p)}>{current ? "Current plan" : canBuy ? `Choose ${p.name}` : `Switch to ${p.name}`}</Button>;
  };

  return (
    <div className="space-y-5">
      <div role="status" className="space-y-3 empty:hidden">
        {payment === "confirming" && <Callout title="Confirming your payment"><span className="flex items-center gap-2"><Loader2 aria-hidden className="h-3.5 w-3.5 animate-spin" /> This usually takes a few seconds.</span></Callout>}
        {payment === "done" && <Callout tone="ok" icon={CircleCheck} title="Payment received">Your new plan is on.</Callout>}
        {payment === "late" && <Callout tone="warn" icon={CircleAlert} title="Your payment is taking longer to confirm">You don’t need to pay again. Your plan changes by itself as soon as it’s confirmed.</Callout>}
        {payment === "review" && <Callout tone="warn" icon={CircleAlert} title="We got your payment, but couldn’t change your plan">Don’t pay again. Contact us and we’ll sort it out.</Callout>}
      </div>
      {live?.status === "past_due" && (
        <Callout tone="danger" icon={CircleAlert} title="Your last payment didn’t go through">
          <p>You keep {plan.name} while we try the card again. The plan ends if it keeps failing.</p>
          {editable ? <Button size="sm" className="mt-2" disabled={!billing?.on || opening} onClick={() => portal("card")}>{opening && <Loader2 className="animate-spin" />} Update card</Button> : <p className="mt-1">Ask an admin to update the card.</p>}
        </Callout>
      )}
      {live?.endsAt && (
        <Callout tone="warn" icon={CalendarX} title={`Your subscription ends on ${moment(live.endsAt, "date")}`}>After that you’re on Starter. Nothing is deleted.{editable && " To keep your plan, open billing and undo the cancellation."}</Callout>
      )}
      {sub?.status === "paused" && <Callout tone="warn" icon={CircleAlert} title="Your subscription is paused">You’re on {plan.name} until it starts again.</Callout>}
      <StatGrid>
        <Stat label="Plan" value={plan.name} hint={priceText(plan)} />
        <Stat label="Seats used" value={seats.limit ? `${number(seats.used)} / ${number(seats.limit)}` : number(seats.used)} progress={seats.limit ? (seats.used / seats.limit) * 100 : undefined} hint={seats.limit ? undefined : "No limit"} tone={seats.limit && seats.used >= seats.limit ? "danger" : "default"} />
        {live && (live.endsAt ?? live.currentPeriodEnd) && <Stat label={live.endsAt ? "Ends" : live.status === "trialing" ? "Trial ends" : "Renews"} value={moment((live.endsAt ?? live.currentPeriodEnd)!, "date")} />}
      </StatGrid>
      <Panel
        title="Plans"
        description={!editable ? "Ask an admin to change the plan." : live ? "One seat for each active person. Changes take effect immediately." : canBuy ? "Pay by the month, one seat for each active person. Tax may be added at checkout." : "Moving down takes effect immediately. Contact us to move up."}
        actions={sub && editable && billing?.on && <Button size="sm" variant="outline" disabled={opening} onClick={() => portal("overview")}>{opening && <Loader2 className="animate-spin" />} Invoices and billing</Button>}
      >
        <div className="grid divide-y md:grid-cols-3 md:divide-x md:divide-y-0">
          {plans.map(p => (
            <div key={p.id} className={cn("flex flex-col p-4", p.id === plan.id && "bg-accent/40")}>
              <h3 className="text-[15px] font-semibold">{p.name}</h3>
              <p className="text-[12.5px] text-muted-foreground">{priceText(p)} · {p.seats ? `up to ${number(p.seats)} people` : "any number of people"}</p>
              <p className="mt-2 text-[13px] text-muted-foreground">{p.blurb}</p>
              <ul className="mt-4 flex-1 space-y-1.5 text-[13px]">
                {Object.entries(featureLabels).map(([f, label]) => {
                  const has = p.features.includes(f);
                  return <li key={f} className={cn("flex items-center gap-2", !has && "text-muted-foreground")}>{has ? <Check aria-hidden className="h-3.5 w-3.5 shrink-0 text-success" /> : <Minus aria-hidden className="h-3.5 w-3.5 shrink-0" />}<span className="sr-only">{has ? "Includes" : "Doesn’t include"}</span>{label}</li>;
                })}
              </ul>
              {button(p)}
            </div>
          ))}
        </div>
      </Panel>
      {target && !live && !canBuy && (
        <ConfirmDialog title={`Switch to ${target.name}?`} action={`Switch to ${target.name}`} destructive={lost.length > 0} onClose={() => setTarget(null)} onConfirm={changeByHand}>
          {lostList || "This changes the plan for everyone in the organization."}
        </ConfirmDialog>
      )}
      {target && (live || canBuy) && (
        <ConfirmDialog
          title={!live ? `Choose ${target.name}` : target.id === live.plan ? "Change seats" : `Switch to ${target.name}?`}
          action={!live ? "Continue to payment" : "Confirm change"}
          destructive={lost.length > 0}
          onClose={() => setTarget(null)}
          onConfirm={live ? changeSubscription : buy}
        >
          <div className="space-y-3">
            {lostList}
            <div className="space-y-1.5">
              <FieldLabel htmlFor="plan-seats">Seats</FieldLabel>
              <Input id="plan-seats" type="number" inputMode="numeric" min={Math.max(seats.used, 1)} max={target.seats ?? undefined} step={1} className="max-w-32" value={wanted} onChange={e => setWanted(e.target.value)} />
              <p className="text-[12.5px]">You have {number(seats.used)} active {seats.used === 1 ? "person" : "people"}.</p>
            </div>
            {total() && <p className="font-medium text-foreground">{total()}, before any tax</p>}
            {live && !unchanged && <p>{live.status === "trialing" ? "Nothing is charged during your trial." : "The difference for the rest of this billing period is settled now: anything extra is charged to your card, and anything you no longer use is credited."}</p>}
          </div>
        </ConfirmDialog>
      )}
    </div>
  );
}
