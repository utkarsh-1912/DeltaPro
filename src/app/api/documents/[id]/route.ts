import { route } from "@/lib/api";
import { deleteDocument, openDocument } from "@/services/documents";

export const dynamic = "force-dynamic";

/** Sends the file, or on to a one-minute link when files are in storage. ?download=1 forces a download instead of opening inline. */
export const GET = route<{ id: string }>(async ({ req, user, params }) => {
    const doc = await openDocument(user, params.id, !!new URL(req.url).searchParams.get("download"));
    if (doc.link !== undefined) return new Response(null, { status: 302, headers: { Location: doc.link, "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" } });
    return new Response(Buffer.from(doc.content), {
        headers: {
            "Content-Type": doc.mimeType,
            "Content-Disposition": doc.disposition,
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
        },
    });
});

export const DELETE = route<{ id: string }>(async ({ user, params }) => {
    await deleteDocument(user, params.id);
    return { ok: true };
});
