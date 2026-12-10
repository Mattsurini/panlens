# PanLens — ชี้กล้อง ได้สูตรทำอาหาร

[![Made with pollinations.ai](https://raw.githubusercontent.com/pollinations/pollinations/main/packages/ui/src/brand/badge-made-with.svg)](https://pollinations.ai/?ref=badge)

PanLens is a mobile-first web app that reads what your camera sees and turns it into a
cooking recipe, then reads the steps aloud so your hands stay busy. Point it at a dish,
a plate, or your ingredients; it suggests a recipe you can make with what is in front of you.

Built on Pollinations: vision/text for analysis, text for follow-up questions, and TTS for
the audio guide. Payments use Pollinations Pay (BYOP) — each user signs in and spends from
their own Pollen balance, with their own budget and expiry. The app has no backend and
stores no images.

## Run locally

```bash
cd panlens
python3 -m http.server 8787
```

Open http://localhost:8787. Camera requires HTTPS or localhost; otherwise use “อัปโหลด”.

## Deploy

Any static host works. For GitHub Pages:

1. Push this folder to a public repository (e.g. `panlens`).
2. Repo → Settings → Pages → Source: `Deploy from a branch`, branch `main`, folder `/`.
3. The app URL is `https://<user>.github.io/<repo>/`.

The App URL must be added as a Redirect URI if you create an App Key.

## Pollinations App Key (recommended)

1. Open https://enter.pollinations.ai/keys → Apps → Create.
2. Name it (shown on the consent screen). Add the exact page URL (no query) as a Redirect URI.
3. Put the returned `pk_...` value in `index.html`:

```html
window.PANLENS_APP_KEY = "pk_...";
```

Without an app key the sign-in widget still works but shows the redirect hostname and
traffic is not attributed to the app.

## How it works

- `index.html` / `styles.css` / `app.js` — no build step, no frameworks.
- Camera (`getUserMedia`) or file upload; images are resized to max 1400 px JPEG client-side.
- Analysis: `POST https://gen.pollinations.ai/v1/chat/completions` with
  `openai/gpt-5.4-nano` (vision + text), strict JSON, one retry if the model misses the schema.
- Audio: `POST https://gen.pollinations.ai/v1/audio/speech` with `openai/tts-1`, chunked and
  played sequentially; a watchdog recovers from a stalled stream.
- Sign-in: the official `<polli-connect>` web component
  (`@pollinations/ui@0.1.0-alpha.20`) with budget 10, expiry 7 days, models text/image/audio.
  The returned `sk_...` key is used as `Authorization: Bearer` for both APIs and kept in memory
  by the widget (sessionStorage).
- Follow-up questions keep the recipe as JSON context; no image resend.

## Notes

- The model can be wrong or uncertain; the receipt shows a `CHECK` stamp when confidence is low.
- Do not use it as the only safety/health advice for food.
- Images are sent to Pollinations for the request and are not stored by this app.

## Submission for quest #20023

See `SUBMISSION.md` for the app-submission issue body. Required: public App URL, public repo,
screenshot, category `learn`, platform `web`, language `th`, Discord username, Quest `#20023`.