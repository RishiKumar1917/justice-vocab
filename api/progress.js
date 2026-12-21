import { metric } from "@vercel/functions";
import { DEFAULT_PROGRESS, getProgress, jsonResponse, saveProgress } from "../lib/store.js";

export async function GET() {
  try {
    const progress = await getProgress();
    return jsonResponse(progress);
  } catch (err) {
    console.error("GET /api/progress failed:", err);
    return jsonResponse({ error: "Failed to load progress." }, 500);
  }
}

export async function POST(request) {
  const startedAt = performance.now();
  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: "Invalid JSON" }, 400);
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    metric("vocab.progress.saved", 1, { outcome: "invalid" });
    return jsonResponse({ error: "Invalid progress payload." }, 400);
  }

  try {
    const current = DEFAULT_PROGRESS();
    const merged = {
      words: body.words && typeof body.words === "object" && !Array.isArray(body.words)
        ? body.words
        : current.words,
      stats:
        body.stats && typeof body.stats === "object" && !Array.isArray(body.stats)
          ? { ...current.stats, ...body.stats }
          : current.stats,
    };

    await saveProgress(merged);
    metric("vocab.progress.saved", 1, { outcome: "success" });
    return jsonResponse({ ok: true });
  } catch (err) {
    console.error("POST /api/progress failed:", err);
    metric("vocab.progress.saved", 1, { outcome: "error" });
    return jsonResponse({ error: "Failed to save progress." }, 500);
  } finally {
    metric("vocab.storage.duration_ms", performance.now() - startedAt, { op: "progress_save" });
  }
}
