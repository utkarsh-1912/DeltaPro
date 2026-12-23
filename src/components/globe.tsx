"use client";

import * as React from "react";
import { Pause, Play } from "lucide-react";
import { LAND } from "@/components/land";
import { localNow } from "@/lib/region";
import { cn } from "@/lib/utils";

type Vec = [number, number, number];
const RAD = Math.PI / 180;
const at = (lat: number, lon: number): Vec => [Math.cos(lat * RAD) * Math.sin(lon * RAD), Math.sin(lat * RAD), Math.cos(lat * RAD) * Math.cos(lon * RAD)];
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** From east to west, the way the working day moves. */
const CITIES = ([
  ["Auckland", -36.8, 174.8, "Pacific/Auckland"], ["Tokyo", 35.7, 139.7, "Asia/Tokyo"], ["Singapore", 1.3, 103.8, "Asia/Singapore"], ["Mumbai", 19.1, 72.9, "Asia/Kolkata"],
  ["Nairobi", -1.3, 36.8, "Africa/Nairobi"], ["Berlin", 52.5, 13.4, "Europe/Berlin"], ["São Paulo", -23.5, -46.6, "America/Sao_Paulo"], ["New York", 40.7, -74, "America/New_York"], ["San Francisco", 37.8, -122.4, "America/Los_Angeles"],
] as const).map(([name, lat, lon, zone]) => ({ name, zone, v: at(lat, lon) }));
const atWork = (zone: string, now: Date) => { const { minute } = localNow(zone, now); return minute >= 540 && minute < 1080; };

/** Evenly spread dots, kept where there is land. */
function landDots(): Vec[] {
  const bits = Uint8Array.from(atob(LAND), c => c.charCodeAt(0));
  const out: Vec[] = [];
  for (let lat = 82; lat > -58; lat -= 2.2) {
    const n = Math.round((360 * Math.cos(lat * RAD)) / 2.2);
    for (let k = 0; k < n; k++) {
      const lon = -180 + (k * 360) / n, i = Math.floor((84 - lat) / 2.5) * 144 + Math.floor((lon + 180) / 2.5);
      if ((bits[i >> 3] >> (i & 7)) & 1) out.push(at(lat, lon));
    }
  }
  return out;
}

/** Where the sun is overhead, to within a few degrees. */
function sunAt(now: Date): Vec {
  const day = (Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) - Date.UTC(now.getUTCFullYear(), 0, 1)) / 86_400_000;
  return at(-23.44 * Math.cos(((day + 10) / 365) * 2 * Math.PI), (12 - now.getUTCHours() - now.getUTCMinutes() / 60) * 15);
}

/** The world as it is right now: lit where the sun is up, with a glow where people are at work. Drag to turn it. */
export function Globe({ className }: { className?: string }) {
  const canvas = React.useRef<HTMLCanvasElement>(null);
  const [playing, setPlaying] = React.useState(false);
  const play = React.useRef(false);
  const redraw = React.useRef(() => {});
  const [working, setWorking] = React.useState<string[]>([]);

  React.useEffect(() => { play.current = playing; redraw.current(); }, [playing]);
  React.useEffect(() => { if (!matchMedia("(prefers-reduced-motion: reduce)").matches) setPlaying(true); }, []);

  React.useEffect(() => {
    const el = canvas.current!, ctx = el.getContext("2d");
    if (!ctx) return;
    const dots = landDots();
    let turn = -20 * RAD, travel = 0, last = 0, frame = 0, seen = true, size = 0, drag: number | null = null;
    let sun = sunAt(new Date()), open = new Set<string>(), ink = { fg: "", primary: "", beam: "" };
    const tilt = 16 * RAD, ct = Math.cos(tilt), st = Math.sin(tilt);

    const read = () => {
      const css = getComputedStyle(document.documentElement), v = (n: string) => css.getPropertyValue(n).trim().split(/\s+/).join(", ");
      ink = { fg: v("--foreground"), primary: v("--primary"), beam: v("--beam") };
    };
    const tell = () => {
      const now = new Date(), names = CITIES.filter(c => atWork(c.zone, now)).map(c => c.name);
      sun = sunAt(now);
      open = new Set(names);
      setWorking(names);
    };
    const paint = () => {
      const R = size * 0.43, c = size / 2, cr = Math.cos(turn), sr = Math.sin(turn);
      const spin = ([x, y, z]: Vec): Vec => { const X = x * cr + z * sr, Z = z * cr - x * sr; return [X, y * ct - Z * st, y * st + Z * ct]; };
      const color = (hsl: string, a: number) => `hsla(${hsl}, ${a})`;
      ctx.clearRect(0, 0, size, size);

      const light = spin(sun);
      const body = ctx.createRadialGradient(c + light[0] * R * 0.7, c - light[1] * R * 0.7, R * 0.05, c, c, R);
      const facing = Math.max(0, light[2]);
      body.addColorStop(0, color(ink.primary, 0.1 + 0.16 * facing));
      body.addColorStop(1, color(ink.primary, 0.05));
      ctx.fillStyle = body;
      ctx.beginPath(); ctx.arc(c, c, R, 0, 7); ctx.fill();
      ctx.strokeStyle = color(ink.beam, 0.35);
      ctx.lineWidth = 1;
      ctx.stroke();

      // Dots of similar brightness are drawn together, which keeps a frame cheap.
      const levels: [number, number, number][][] = Array.from({ length: 8 }, () => []);
      for (const d of dots) {
        const [x, y, z] = spin(d);
        if (z < 0.02) continue;
        const day = Math.min(1, Math.max(0, dot(d, sun) * 4 + 0.5));
        levels[(day > 0.5 ? 4 : 0) + Math.min(3, Math.floor(z * 4))].push([x, y, 0.5 + z * 0.5]);
      }
      const unit = Math.max(1, R / 170);
      levels.forEach((group, i) => {
        const day = i > 3, depth = ((i % 4) + 1) / 4;
        ctx.fillStyle = color(day ? ink.fg : ink.primary, (day ? 0.85 : 0.5) * depth);
        ctx.beginPath();
        for (const [x, y, s] of group) { const w = unit * s * (day ? 2 : 1.6); ctx.rect(c + x * R - w / 2, c - y * R - w / 2, w, w); }
        ctx.fill();
      });

      // Work handed from each city to the next one west.
      CITIES.forEach((from, i) => {
        const to = CITIES[(i + 1) % CITIES.length], angle = Math.acos(dot(from.v, to.v)), head = (travel + i / CITIES.length) % 1;
        const place = (t: number) => {
          const a = Math.sin((1 - t) * angle) / Math.sin(angle), b = Math.sin(t * angle) / Math.sin(angle), up = 1 + 0.16 * Math.sin(Math.PI * t);
          return spin([0, 1, 2].map(k => (from.v[k] * a + to.v[k] * b) * up) as Vec);
        };
        for (let s = 0; s < 32; s++) {
          const t = s / 32, p = place(t), q = place(t + 1 / 32);
          if (p[2] < 0 || q[2] < 0) continue;
          const trail = head - t, bright = trail >= 0 && trail < 0.3 ? 1 - trail / 0.3 : 0;
          ctx.strokeStyle = color(ink.beam, 0.16 + 0.84 * bright);
          ctx.lineWidth = unit * (0.8 + bright * 1.2);
          ctx.beginPath(); ctx.moveTo(c + p[0] * R, c - p[1] * R); ctx.lineTo(c + q[0] * R, c - q[1] * R); ctx.stroke();
        }
      });

      ctx.font = `500 ${Math.round(Math.max(10.5, unit * 8.5))}px ${getComputedStyle(el).fontFamily}`;
      for (const city of CITIES) {
        const [x, y, z] = spin(city.v);
        if (z < 0.12) continue;
        const px = c + x * R, py = c - y * R, on = open.has(city.name);
        if (on) { ctx.fillStyle = color(ink.beam, 0.22 * z); ctx.beginPath(); ctx.arc(px, py, unit * 8, 0, 7); ctx.fill(); }
        ctx.fillStyle = color(on ? ink.beam : ink.fg, on ? 1 : 0.6);
        ctx.beginPath(); ctx.arc(px, py, unit * (on ? 3 : 2.2), 0, 7); ctx.fill();
        if (z > 0.45) { ctx.fillStyle = color(ink.fg, on ? 0.95 : 0.55); ctx.fillText(city.name, px + unit * 6, py - unit * 5); }
      }
    };
    const step = (t: number) => {
      frame = 0;
      const dt = Math.min(50, t - (last || t));
      last = t;
      if (play.current && drag === null) { turn += dt * 0.00007; travel = (travel + dt * 0.00016) % 1; }
      paint();
      if (play.current && seen && !document.hidden) frame = requestAnimationFrame(step); else last = 0;
    };
    const ask = () => { if (!frame && size) frame = requestAnimationFrame(step); };
    redraw.current = ask;

    const resize = new ResizeObserver(([e]) => {
      size = e.contentRect.width;
      const ratio = Math.min(2, devicePixelRatio);
      el.width = el.height = Math.round(size * ratio);
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ask();
    });
    const look = new IntersectionObserver(([e]) => { seen = e.isIntersecting; if (seen) ask(); });
    const theme = new MutationObserver(() => { read(); ask(); });
    const down = (e: PointerEvent) => { drag = e.clientX; el.setPointerCapture(e.pointerId); };
    const move = (e: PointerEvent) => { if (drag === null) return; turn += (e.clientX - drag) / (size * 0.43); drag = e.clientX; ask(); };
    const up = () => { drag = null; };
    read(); tell();
    resize.observe(el); look.observe(el); theme.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    const clock = setInterval(() => { tell(); ask(); }, 60_000);
    document.addEventListener("visibilitychange", ask);
    el.addEventListener("pointerdown", down); el.addEventListener("pointermove", move); el.addEventListener("pointerup", up); el.addEventListener("pointercancel", up);
    return () => {
      cancelAnimationFrame(frame); clearInterval(clock); resize.disconnect(); look.disconnect(); theme.disconnect();
      redraw.current = () => {};
      document.removeEventListener("visibilitychange", ask);
      el.removeEventListener("pointerdown", down); el.removeEventListener("pointermove", move); el.removeEventListener("pointerup", up); el.removeEventListener("pointercancel", up);
    };
  }, []);

  return (
    <div className={cn("relative aspect-square", className)}>
      <div aria-hidden className="absolute inset-[7%] rounded-full bg-[radial-gradient(circle,hsl(var(--primary)/.28),hsl(var(--beam)/.12)_55%,transparent_70%)] blur-2xl" />
      <canvas ref={canvas} role="img" aria-label={`A globe showing daylight now. ${working.length ? `It is working hours in ${working.join(", ")}.` : "Office hours are over in the cities shown."}`} className="relative h-full w-full cursor-grab touch-pan-y active:cursor-grabbing" />
      <button type="button" onClick={() => setPlaying(p => !p)} aria-label={playing ? "Pause the globe" : "Turn the globe"} className="absolute bottom-[7%] right-[7%] flex h-8 w-8 items-center justify-center rounded-full border bg-background/80 text-muted-foreground backdrop-blur transition-colors hover:text-foreground">
        {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
      </button>
    </div>
  );
}
