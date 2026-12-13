// Vercel serverless API route: the day's hisab PDF as a file download.
// GET /api/pdf?date=YYYY-MM-DD -> application/pdf attachment.
// The client also fetches this as a blob for the in-app preview and the
// share sheet, so no blob storage is needed.

import { getDb } from "../server/db";
import { generateDayPdf } from "../server/actions-core";

export const config = { runtime: "nodejs" };

export async function GET(req: Request): Promise<Response> {
  const date = new URL(req.url).searchParams.get("date") ?? "";
  try {
    const db = await getDb();
    const { bytes, fileName } = await generateDayPdf(db, date);
    return new Response(bytes as BodyInit, {
      status: 200,
      headers: {
        "content-type": "application/pdf",
        "content-disposition": `attachment; filename="${fileName}"`,
        "content-length": String(bytes.length),
        "cache-control": "no-store",
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "PDF তৈরি হয়নি — আবার চেষ্টা করো।";
    console.error("pdf generation failed:", err);
    return new Response(JSON.stringify({ error: message }), {
      status: 500,
      headers: { "content-type": "application/json; charset=utf-8" },
    });
  }
}
