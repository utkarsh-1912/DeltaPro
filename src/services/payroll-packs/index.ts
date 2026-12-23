import { genericPack } from "./generic";
import { indiaPack } from "./in";
import type { PayrollPack } from "./types";

/** Countries with their own rules. Add a pack's file, then a line here. */
const PACKS: PayrollPack[] = [indiaPack];

export const packFor = (country: string): PayrollPack => PACKS.find(p => p.country === country) ?? genericPack;

/** What the salary form needs, without the functions. */
export const describePacks = () => [...PACKS, genericPack].map(({ id, country, currency, name, coverage, amount, settings, identifiers }) => ({ id, country, currency, name, coverage, amount, settings, identifiers }));
