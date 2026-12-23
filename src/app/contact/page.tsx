"use client";

import * as React from "react";
import { Globe, Mail } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { FieldLabel } from "@/components/page";

const EMAIL = "go.fixpert@gmail.com";

export default function ContactPage() {
  const [f, setF] = React.useState({ name: "", subject: "", message: "" });
  const [opened, setOpened] = React.useState(false);
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    window.location.href = `mailto:${EMAIL}?subject=${encodeURIComponent(f.subject)}&body=${encodeURIComponent(`${f.message}\n\n${f.name}`)}`;
    setOpened(true);
  };
  return (
    <div className="mx-auto grid max-w-6xl gap-12 px-5 py-20 lg:grid-cols-[1fr_1.2fr]">
      <div>
        <p className="text-[13px] font-medium text-primary">Contact</p>
        <h1 className="mt-2 text-[36px] font-semibold leading-tight tracking-[-0.03em]">Talk to the people who build it</h1>
        <p className="mt-4 max-w-md text-[15px] text-muted-foreground">Ask for a demo, a move to a bigger plan, or help with a rota that won’t balance. It helps to say how many people and shifts you have.</p>
        <ul className="mt-8 space-y-3 text-[14px]">
          <li><a href={`mailto:${EMAIL}`} className="inline-flex items-center gap-2.5 hover:underline"><Mail className="h-4 w-4 text-muted-foreground" />{EMAIL}</a></li>
          <li><a href="https://utkristi-io.netlify.app" target="_blank" rel="noreferrer" className="inline-flex items-center gap-2.5 hover:underline"><Globe className="h-4 w-4 text-muted-foreground" />utkristi-io.netlify.app</a></li>
        </ul>
      </div>
      <form onSubmit={submit} className="surface space-y-4 p-6">
        <div className="space-y-1.5"><FieldLabel htmlFor="c-name">Your name</FieldLabel><Input id="c-name" required autoComplete="name" value={f.name} onChange={e => setF({ ...f, name: e.target.value })} /></div>
        <div className="space-y-1.5"><FieldLabel htmlFor="c-subject">Subject</FieldLabel><Input id="c-subject" required value={f.subject} onChange={e => setF({ ...f, subject: e.target.value })} /></div>
        <div className="space-y-1.5"><FieldLabel htmlFor="c-message">Message</FieldLabel><Textarea id="c-message" required rows={6} value={f.message} onChange={e => setF({ ...f, message: e.target.value })} /></div>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" size="lg"><Mail /> Open in your email app</Button>
          <p role="status" className="text-[13px] text-muted-foreground">{opened ? `Send it from your email app. Nothing opened? Write to ${EMAIL}.` : "You send it from your own address."}</p>
        </div>
      </form>
    </div>
  );
}
