import { createRequire } from "node:module";
import { BlobNotFoundError, get, put } from "@vercel/blob";

const require = createRequire(import.meta.url);
const seedWords = require("../data/words.json");
const seedProgress = require("../data/progress.json");

const WORDS_BLOB_PATH = "vocab/words.json";
const PROGRESS_BLOB_PATH = "vocab/progress.json";

export function DEFAULT_PROGRESS() {
  return {
    words: {},
    stats: {
      sessions: 0,
      totalCorrect: 0,
      totalAnswered: 0,
      dailyStreak: 0,
      lastActiveDate: null,
    },
  };
}

export function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

async function readBlobJson(pathname, fallback) {
  try {
    const result = await get(pathname, {
      access: "private",
      useCache: false,
    });
    if (!result || result.statusCode !== 200 || !result.stream) {
      return structuredClone(fallback);
    }
    const text = await new Response(result.stream).text();
    if (!text) return structuredClone(fallback);
    return JSON.parse(text);
  } catch (err) {
    if (
      err instanceof BlobNotFoundError ||
      err?.name === "BlobNotFoundError" ||
      err?.statusCode === 404 ||
      err?.status === 404
    ) {
      return structuredClone(fallback);
    }
    console.error(`Failed to read blob "${pathname}":`, err);
    throw err;
  }
}

async function writeBlobJson(pathname, data) {
  await put(pathname, JSON.stringify(data, null, 2) + "\n", {
    access: "private",
    allowOverwrite: true,
    addRandomSuffix: false,
    contentType: "application/json",
  });
}

export async function getWords() {
  const words = await readBlobJson(WORDS_BLOB_PATH, seedWords);
  return Array.isArray(words) ? words : structuredClone(seedWords);
}

export async function saveWords(words) {
  await writeBlobJson(WORDS_BLOB_PATH, words);
}

export async function getProgress() {
  const fallback = seedProgress && typeof seedProgress === "object" ? seedProgress : DEFAULT_PROGRESS();
  const progress = await readBlobJson(PROGRESS_BLOB_PATH, fallback);
  const base = DEFAULT_PROGRESS();
  return {
    words: progress?.words && typeof progress.words === "object" ? progress.words : base.words,
    stats:
      progress?.stats && typeof progress.stats === "object"
        ? { ...base.stats, ...progress.stats }
        : base.stats,
  };
}

export async function saveProgress(progress) {
  await writeBlobJson(PROGRESS_BLOB_PATH, progress);
}

export function normalizeWordInput(body, existingWords) {
  const word = typeof body?.word === "string" ? body.word.trim() : "";
  const meaning = typeof body?.meaning === "string" ? body.meaning.trim() : "";
  if (!word || !meaning) {
    return { error: "Both 'word' and 'meaning' are required." };
  }

  let synonyms = [];
  if (Array.isArray(body.synonyms)) {
    synonyms = body.synonyms.map((s) => String(s).trim()).filter(Boolean);
  } else if (typeof body.synonyms === "string") {
    synonyms = body.synonyms
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
  }

  const parsedPage = Number(body.page);
  const page = Number.isInteger(parsedPage) && parsedPage > 0 ? parsedPage : 10;

  const maxId = existingWords.reduce((max, item) => Math.max(max, Number(item.id) || 0), 0);
  return {
    item: {
      id: maxId + 1,
      word,
      meaning,
      synonyms,
      page,
    },
  };
}
