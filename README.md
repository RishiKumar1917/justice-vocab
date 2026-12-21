# Daily Vocab Trainer (`justice-vocab`)

A mobile-friendly vocabulary practice web app (PWA) deployed permanently on Vercel with cross-device cloud sync backed by **Private Vercel Blob**.

**Live URL:** https://justice-vocab.vercel.app

## Features
- **Daily 10-Word Sprint** — prioritizes weak and unseen words
- **Multiple-Choice Quiz** — word → meaning, meaning → word, mixed, and synonym match
- **Flashcards** — flip cards, pronunciation audio, and swipe confidence rating
- **Type-the-Word Recall** — active spelling practice with hints and typo tolerance
- **Word Bank** — search, filter by page/mastery, add new words, and delete custom words
- **Cloud Sync** — progress and custom words sync across devices via Private Vercel Blob (with local `localStorage` caching and flush on tab close / app switch)

## Project Structure
- `public/` — static frontend (`index.html`, `app.js`, `styles.css`, `manifest.json`, `icon.svg`)
- `api/` — Vercel serverless API routes (`health.js`, `progress.js`, `words/index.js`, `words/[id].js`)
- `lib/store.js` — shared Private Vercel Blob storage helper with bundled seed fallback
- `data/` — starter seed data (`words.json` with 118 words, `progress.json`)
- `server.js` — standalone local Node.js server (uses local JSON files for development)

## Local Development
```bash
npm install
npm start
```
Then open `http://localhost:3000`.

## Deployment (Vercel)
Deployed with region `bom1` and a connected Private Vercel Blob store (`BLOB_READ_WRITE_TOKEN`). Connect this repository to the `justice-vocab` project in the Vercel dashboard for automatic deployments on every push to `main`.
