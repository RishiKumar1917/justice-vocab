import { metric } from "@vercel/functions";
import { getWords, jsonResponse, normalizeWordInput, saveWords } from "../../lib/store.js";

export async function GET() {
  try {
    const words = await getWords();
    return jsonResponse(words);
  } catch (err) {
    console.error("GET /api/words failed:", err);
    return jsonResponse({ error: "Failed to load words." }, 500);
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

  try {
    const words = await getWords();
    const { item, error } = normalizeWordInput(body, words);
    if (error) {
      metric("vocab.words.mutated", 1, { action: "add", outcome: "invalid" });
      return jsonResponse({ error }, 400);
    }

    words.push(item);
    await saveWords(words);
    metric("vocab.words.mutated", 1, { action: "add", outcome: "success" });
    return jsonResponse(item, 201);
  } catch (err) {
    console.error("POST /api/words failed:", err);
    metric("vocab.words.mutated", 1, { action: "add", outcome: "error" });
    return jsonResponse({ error: "Failed to save word." }, 500);
  } finally {
    metric("vocab.storage.duration_ms", performance.now() - startedAt, { op: "words_add" });
  }
}
