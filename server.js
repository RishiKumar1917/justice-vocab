import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const PORT = Number(process.env.PORT) || 3000;
const HOST = "0.0.0.0";

const ROOT_DIR = __dirname;
const PUBLIC_DIR = path.join(ROOT_DIR, "public");
const DATA_DIR = path.join(ROOT_DIR, "data");
const WORDS_FILE = path.join(DATA_DIR, "words.json");
const PROGRESS_FILE = path.join(DATA_DIR, "progress.json");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

const DEFAULT_PROGRESS = () => ({
  words: {},
  stats: {
    sessions: 0,
    totalCorrect: 0,
    totalAnswered: 0,
    dailyStreak: 0,
    lastActiveDate: null,
  },
});

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function readJsonFile(filePath, fallback) {
  try {
    if (!fs.existsSync(filePath)) return fallback();
    const raw = fs.readFileSync(filePath, "utf8");
    return JSON.parse(raw);
  } catch (err) {
    console.error(`Failed to read ${filePath}:`, err.message);
    return fallback();
  }
}

function writeJsonAtomic(filePath, data) {
  ensureDataDir();
  const tmpPath = `${filePath}.${process.pid}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2) + "\n", "utf8");
  fs.renameSync(tmpPath, filePath);
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(body);
}

function readRequestBody(req, maxBytes = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error("Payload too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        const text = Buffer.concat(chunks).toString("utf8");
        resolve(text ? JSON.parse(text) : {});
      } catch {
        reject(new Error("Invalid JSON"));
      }
    });
    req.on("error", reject);
  });
}

function normalizeWordInput(body, existingWords) {
  const word = typeof body.word === "string" ? body.word.trim() : "";
  const meaning = typeof body.meaning === "string" ? body.meaning.trim() : "";
  if (!word || !meaning) {
    return { error: "Both 'word' and 'meaning' are required." };
  }

  let synonyms = [];
  if (Array.isArray(body.synonyms)) {
    synonyms = body.synonyms
      .map((s) => String(s).trim())
      .filter(Boolean);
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

function serveStatic(reqPath, res) {
  const cleanPath = reqPath === "/" ? "/index.html" : reqPath;
  const resolved = path.resolve(PUBLIC_DIR, "." + cleanPath);
  const publicPrefix = path.resolve(PUBLIC_DIR) + path.sep;

  if (resolved !== path.resolve(PUBLIC_DIR) && !resolved.startsWith(publicPrefix)) {
    res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Forbidden");
    return;
  }

  fs.stat(resolved, (err, stats) => {
    if (err || !stats.isFile()) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Not Found");
      return;
    }

    const ext = path.extname(resolved).toLowerCase();
    const contentType = MIME_TYPES[ext] || "application/octet-stream";
    res.writeHead(200, { "Content-Type": contentType });
    fs.createReadStream(resolved).pipe(res);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
  const pathname = url.pathname;
  const method = (req.method || "GET").toUpperCase();

  try {
    if (pathname === "/api/health" && method === "GET") {
      const words = readJsonFile(WORDS_FILE, () => []);
      sendJson(res, 200, { ok: true, count: words.length });
      return;
    }

    if (pathname === "/api/words" && method === "GET") {
      const words = readJsonFile(WORDS_FILE, () => []);
      sendJson(res, 200, words);
      return;
    }

    if (pathname === "/api/words" && method === "POST") {
      const body = await readRequestBody(req);
      const words = readJsonFile(WORDS_FILE, () => []);
      const { item, error } = normalizeWordInput(body, words);
      if (error) {
        sendJson(res, 400, { error });
        return;
      }
      words.push(item);
      writeJsonAtomic(WORDS_FILE, words);
      sendJson(res, 201, item);
      return;
    }

    if (pathname.startsWith("/api/words/") && method === "DELETE") {
      const id = Number(pathname.slice("/api/words/".length));
      if (!Number.isInteger(id) || id <= 0) {
        sendJson(res, 400, { error: "Invalid word ID." });
        return;
      }
      const words = readJsonFile(WORDS_FILE, () => []);
      const nextWords = words.filter((item) => Number(item.id) !== id);
      if (nextWords.length === words.length) {
        sendJson(res, 404, { error: "Word not found." });
        return;
      }
      writeJsonAtomic(WORDS_FILE, nextWords);
      sendJson(res, 200, { ok: true });
      return;
    }

    if (pathname === "/api/progress" && method === "GET") {
      const progress = readJsonFile(PROGRESS_FILE, DEFAULT_PROGRESS);
      sendJson(res, 200, progress);
      return;
    }

    if (pathname === "/api/progress" && method === "POST") {
      const body = await readRequestBody(req);
      if (!body || typeof body !== "object" || Array.isArray(body)) {
        sendJson(res, 400, { error: "Invalid progress payload." });
        return;
      }
      const current = DEFAULT_PROGRESS();
      const merged = {
        words: body.words && typeof body.words === "object" ? body.words : current.words,
        stats:
          body.stats && typeof body.stats === "object"
            ? { ...current.stats, ...body.stats }
            : current.stats,
      };
      writeJsonAtomic(PROGRESS_FILE, merged);
      sendJson(res, 200, { ok: true });
      return;
    }

    if (method === "GET" || method === "HEAD") {
      serveStatic(pathname, res);
      return;
    }

    sendJson(res, 405, { error: "Method not allowed" });
  } catch (err) {
    const status = err.message === "Invalid JSON" || err.message === "Payload too large" ? 400 : 500;
    sendJson(res, status, { error: err.message });
  }
});

function getLanUrls(port) {
  const urls = [];
  const interfaces = os.networkInterfaces();
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name] || []) {
      if (iface.family === "IPv4" && !iface.internal) {
        urls.push(`http://${iface.address}:${port}`);
      }
    }
  }
  return urls;
}

server.listen(PORT, HOST, () => {
  console.log(`Vocab Trainer server listening on http://localhost:${PORT}`);
  const lanUrls = getLanUrls(PORT);
  if (lanUrls.length > 0) {
    console.log("LAN URLs (same Wi-Fi):");
    for (const url of lanUrls) {
      console.log(`  ${url}`);
    }
  }
});
