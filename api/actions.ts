// Vercel serverless API route: JSON action dispatch.
// POST /api/actions  { "action": "getDay", "args": { "date": "2026-12-13" } }
// -> { "result": ... } or { "error": "message" }.
// The PDF download lives in api/pdf.ts.

import { ZodError } from "zod";
import { getDb } from "../server/db";
import { actions, type ActionName } from "../server/actions-core";

export const config = { runtime: "nodejs" };

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

export async function POST(req: Request): Promise<Response> {
  let payload: { action?: unknown; args?: unknown };
  try {
    payload = (await req.json()) as { action?: unknown; args?: unknown };
  } catch {
    return json({ error: "খারাপ অনুরোধ — আবার চেষ্টা করো।" }, 400);
  }
  const name = payload.action;
  if (typeof name !== "string" || !(name in actions)) {
    return json({ error: "অজানা অ্যাকশন।" }, 400);
  }
  try {
    const db = await getDb();
    const result = await actions[name as ActionName](db, payload.args ?? {});
    return json({ result });
  } catch (err) {
    if (err instanceof ZodError) {
      const first = err.issues[0];
      return json({ error: first?.message ?? "তথ্য ঠিক নেই।" }, 400);
    }
    const message = err instanceof Error ? err.message : "কাজটা হয়নি — আবার চেষ্টা করো।";
    console.error(`action ${name} failed:`, err);
    return json({ error: message }, 500);
  }
}
