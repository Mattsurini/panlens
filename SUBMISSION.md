# [App Submission] PanLens

## App Name

PanLens — ชี้กล้อง ได้สูตรทำอาหาร

## App Description

Mobile-first camera cooking assistant. Point at a dish or ingredients, get a recipe with
checkable ingredients and step-by-step instructions, then listen to the steps hands-free.
Follow-up questions keep the recipe context. Built on Pollinations vision/text models and
TTS, with Pollinations Pay (BYOP) so every user spends from their own Pollen balance.

## App URL

<!-- PUBLIC APP URL, e.g. https://<user>.github.io/<repo>/ -->

## GitHub Repository URL

<!-- PUBLIC REPO URL, e.g. https://github.com/<user>/<repo> -->

## Screenshot

<!-- attach a mobile screenshot showing the camera/result -->

## App Category

learn

## Platform

web

## App Language

th

## Discord Username

<!-- your Discord username -->

## Quest

#20023

## Notes

- Static site (HTML/CSS/JS, no build), calls `gen.pollinations.ai` directly from the browser.
- Sign-in uses the official `<polli-connect>` widget (Pollinations Pay / BYOP); the user's
  key is scoped, budgeted, and revocable.
- Models used: `openai/gpt-5.4-nano` (vision/text) and `openai/tts-1` (audio).
- No backend; images are processed in the browser and sent to Pollinations for the request.