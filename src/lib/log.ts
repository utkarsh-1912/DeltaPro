type Fields = Record<string, unknown>;

const errorFields = (e: unknown) => (e instanceof Error ? { error: e.message, errorName: e.name, stack: e.stack?.split("\n").slice(0, 6).join("\n") } : { error: String(e) });

/** One JSON object per line, so the host can search by field. Never pass emails, names or tokens. */
export const log = {
    info: (event: string, fields: Fields = {}) => console.log(JSON.stringify({ level: "info", event, at: new Date().toISOString(), ...fields })),
    error: (event: string, error: unknown, fields: Fields = {}) => console.error(JSON.stringify({ level: "error", event, at: new Date().toISOString(), ...fields, ...errorFields(error) })),
};

/**
 * Tells a person something needs attention. ALERT_WEBHOOK_URL takes a Slack-style incoming webhook;
 * without it the alert is only logged. Never throws.
 */
export async function alert(text: string) {
    console.error(JSON.stringify({ level: "alert", event: "alert", at: new Date().toISOString(), text }));
    const url = process.env.ALERT_WEBHOOK_URL;
    if (!url) return;
    await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: `DeltaPro: ${text}` }), signal: AbortSignal.timeout(5000) })
        .catch(e => log.error("alert.failed", e));
}
