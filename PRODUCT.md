# Product

<!-- impeccable:product-schema 1 -->

## Platform

web (this record covers the D2C website in `docs/`; the products themselves are a Chrome extension and a native macOS app)

## Stack

Static HTML and CSS, no build step, served by GitHub Pages from `docs/`. The privacy page is Markdown rendered by Pages' Jekyll through `docs/_layouts/default.html`.

## Users

Anyone who uses Claude and would rather point at something than describe it: designers giving feedback on a page, PMs marking up a flow, engineers explaining a UI bug or a system diagram, students asking about a figure. They arrive from the GitHub repo, the Chrome Web Store listing, or a shared link, and want to know what D2C does and get the right version installed.

## Product Purpose

D2C lets you draw on any web page or a blank board while you talk, then sends the drawing and your words to Claude. Every mark gets a number, and the matching `[n]` lands in your sentence where you said "this", so Claude knows which "this" you meant. Success for the site: a visitor understands that in seconds and downloads the version that fits them.

## Positioning

The numbered link between a mark and a word in your spoken sentence. Screenshot tools give Claude a picture; D2C gives it the picture plus which part of it each phrase was about.

## Operating Context

- Two versions: the Chrome extension (Chrome, Edge, Arc, Brave; sends to claude.ai) and the Mac notch app (macOS 14 or later, Apple silicon and Intel; sends to the Claude app).
- Chrome extension: installed by hand from a ZIP until the Chrome Web Store listing is approved. Shortcut Alt+Shift+D.
- Mac app: a ZIP from GitHub Releases, not notarized yet, so first launch needs right-click → Open (or Open Anyway in System Settings). Opens by hovering the notch or ⌃⌥D.
- Flow in both: draw, hold Space to talk, Return to review, ⌘Return to send. D2C never presses send in Claude; the user does.

## Capabilities and Constraints

- Free. Open source under MIT. No account, no analytics, no tracking (confirmed by the user, matches `docs/privacy.md`).
- Voice in the extension uses Chrome's speech recognition, which may send audio to Google. On the Mac, transcription happens on-device where supported.
- D2C is independent and not affiliated with Anthropic; Claude is Anthropic's trademark. Never use Anthropic's or Claude's logo.
- Undecided: the Chrome Web Store URL (pending review), the GitHub owner name in download links.

## Brand Commitments

- Name: D2C (Draw to Claude).
- Logo: an orange swirl (`brand/d2c-logo.svg`, #D9622B), one and a third turns tightening inward.
- Marker colours used for numbered marks: red #D93A3A, blue #2F5BD3, green #23845A, black #1C2024.
- Website: minimal, white background; the user pinned this.

## Evidence on Hand

- 20-second demo video and poster: `docs/media/d2c-demo.mp4`, `docs/media/d2c-demo-poster.jpg` (made-up pages, scripted speech, real app).
- Store screenshots in `store-assets/`.
- No testimonials, user counts, ratings, or press. Never invent them.

## Product Principles

1. Show the mechanism, don't describe it: the numbered mark linked to the spoken word is the product.
2. The user stays in control: nothing is sent to Claude without their own press of send.
3. Be plain about trade-offs: unsigned app steps, speech going to Google, not affiliated with Anthropic.
4. Minimal: one job per screen, no extra chrome.

## Accessibility & Inclusion

Respect reduced motion (the demo video does not autoplay under it). Keyboard-operable version picker and download action. WCAG AA contrast.
