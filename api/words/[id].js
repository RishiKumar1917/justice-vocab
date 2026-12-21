import { metric } from "@vercel/functions";
import { getWords, jsonResponse, saveWords } from "../../lib/store.js";

function extractId(request) {
  const url = new URL(request.url);
  const queryId = url.searchParams.get("id");
  if (queryId !== null && queryId !== "") {
    return Number(queryId);
  }
  const segments = url.pathname.split("/").filter(Boolean);
  const last = segments[segments.length - 1];
  return Number(last);
}

export async function DELETE(request) {
  const startedAt = performance.now();
  const id = extractId(request);
  if (!Number.isInteger(id) || id <= 0) {
    metric("vocab.words.mutated", 1, { action: "delete", outcome: "invalid" });
    return jsonResponse({ error: "Invalid word ID." }, 400);
  }

  try {
    const words = await getWords();
    const nextWords = words.filter((item) => Number(item.id) !== id);
    if (nextWords.length === words.length) {
      metric("vocab.words.mutated", 1, { action: "delete", outcome: "not_found" });
      return jsonResponse({ error: "Word not found." }, 404);
    }

    await saveWords(nextWords);
    metric("vocab.words.mutated", 1, { action: "delete", outcome: "success" });
    return jsonResponse({ ok: true });
  } catch (err) {
    console.error(`DELETE /api/words/${id} failed:`, err);
    metric("vocab.words.mutated", 1, { action: "delete", outcome: "error" });
    return jsonResponse({ error: "Failed to delete word." }, 500);
  } finally {
    metric("vocab.storage.duration_ms", performance.now() - startedAt, { op: "words_delete" });
  }
}
