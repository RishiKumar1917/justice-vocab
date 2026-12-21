import { getWords, jsonResponse } from "../lib/store.js";

export async function GET() {
  try {
    const words = await getWords();
    return jsonResponse({ ok: true, count: words.length, storage: "vercel-blob" });
  } catch (err) {
    console.error("GET /api/health failed:", err);
    return jsonResponse({ ok: false, error: err?.message || "Health check failed" }, 500);
  }
}
