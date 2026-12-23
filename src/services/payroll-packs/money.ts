import { HttpError } from "@/lib/errors";
import { isCurrency } from "@/lib/region";

const digits = new Map<string, number>();
/** Decimal places a currency uses: JPY 0, EUR 2, KWD 3. */
export function minorUnits(currency: string): number {
    let d = digits.get(currency);
    if (d === undefined) {
        d = new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2;
        digits.set(currency, d);
    }
    return d;
}

/** Half up, in the currency's minor units. toPrecision drops binary noise first, so 1.005 rounds to 1.01. */
export function roundMoney(amount: number, currency: string): number {
    const f = 10 ** Math.min(2, minorUnits(currency));
    return Math.round(Number((amount * f).toPrecision(15))) / f;
}

/** Amounts are stored with two decimals, so a currency with three can't be kept exactly. */
export function assertCurrency(currency: string) {
    if (!isCurrency(currency)) throw new HttpError(400, `${currency} is not a currency code. Use three letters, such as EUR.`);
    if (minorUnits(currency) > 2) throw new HttpError(400, `${currency} amounts have ${minorUnits(currency)} decimals and DeltaPro keeps 2, so they would be wrong. Use another currency.`);
}

export function assertAmount(amount: number, currency: string) {
    assertCurrency(currency);
    if (!Number.isFinite(amount) || amount >= 1e12) throw new HttpError(400, "That amount is too large.");
    if (roundMoney(amount, currency) !== amount) {
        const d = minorUnits(currency);
        throw new HttpError(400, d === 0 ? `${currency} has no decimals. Enter a whole amount.` : `${currency} amounts have at most ${d} decimals.`);
    }
}
