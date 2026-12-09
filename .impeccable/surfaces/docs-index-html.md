---
version: 1
slug: "docs-index-html"
primary_target: "docs/index.html"
related_targets: []
---

# Surface: D2C download page (docs/index.html)

Scope: the GitHub Pages home of D2C. Mode: Persuade. Audience: anyone using Claude, arriving to see what D2C does and install it. Action: pick Chrome extension or Mac app and download it. Proof: the real 20-second demo video. Constraints: white background, minimal, plain HTML/CSS, no invented claims; allowed claims are free, open source (MIT), no account or tracking, never auto-sends.

## Direction contract

THESIS: A store page's edition picker, stripped to white: the video proves what D2C does, the picker turns "which one?" into one decision and one button. Refuses the scrolling marketing landing page (hero, feature grid, testimonials).

OWN-WORLD: White ground, near-black ink, hairline grey rules, one self-hosted grotesk (Schibsted Grotesk). One orange (the swirl's) for the logo, the selected state and the gradient layer; the download button is solid ink. Numbered marker badges (red, blue, green) are the only other full-strength colour; inside the gradient layer the marker hues appear only at 25-50% alpha.

STORY: The visitor watches D2C circle a diagram and turn speech into "Why does the job queue [1]…", understands the numbered link, picks their version, downloads, and sees the two or three install steps for exactly that version.

FIRST VIEWPORT: Two columns at desktop. Left (about 62%): the demo video in a hairline frame, under it the title "D2C", a one-line description and the badge sentence. Right (about 38%): "Choose your version" with two full-width selectable rows (Chrome extension, Mac notch app), each listing what it includes and where it sends, one selected by default; below them a full-width download button that names the chosen version, then that version's install steps. Mobile stacks video, title, picker.

FORM: Store edition picker (user's reference). seed: none (pinned) — "Make the site minimalistic, like this format, where on the right you choose which version you want to install, and the left side shows a video of it in action... minimalistic, white background". Signature interaction: choosing a row swaps the button label, link and install steps in place, with no page jump; a Mac visitor in Safari or Firefox gets the Mac row preselected; a Mac visitor already in a Chromium browser (Chrome, Edge, Arc, Brave) keeps the Chrome extension, because it installs right there in the browser they are using and needs no unsigned-app step.

GRADIENT LAYER (phase 3, 2026-12-08): at most three slow rings, the page stays white. One registered angle `@property --a { syntax: "<angle>"; initial-value: 200deg; inherits: false }`; each ring is a pseudo-element cut to a thin band with `mask-composite: exclude` (`-webkit-mask-composite: xor`) and painted `conic-gradient(from var(--a), <stops>)` on that element. Stops live in `:root` (`--sweep`, `--sweep-warm`, `--sweep-shine`); orange is the only full-strength hue, nothing near violet.
- A. Video frame: `.film::after`, 1px ring (radius 11 over the 10px video), `--sweep` = orange 50deg, red 50% 95deg, clear 135deg, green 33% 175deg, blue 25% 235deg, transparent 300-360deg (red never meets blue, so no violet blend); 18s a turn in 1deg steps. Halo `.film::before`: static conic of the same stops, blur 28px (18px on phones), nudged 14px down, opacity breathing .10 to .20 over 9s alternate (opacity only).
- B. Chosen version: `.choice::after`, 1.5px ring, `--sweep-warm` (orange 70deg, red 60% 125deg, orange 170deg, transparent from 250deg); 12s a turn in 1deg steps, over a 1.5px base ring of swirl at 42% so the choice reads at every angle. Wash `.choice::before`: `radial-gradient(120% 140% at 0% 50%, #D9622B14, transparent 62%)` over #FFFCFA, faded in with opacity. Chips on it: white 85% with an orange 16% hairline.
- C. Download: `.get::before`, 1.5px ring, `--sweep-shine` (orange shine with a red 50% middle, plus a fainter orange follower); 3.5s a turn, hidden and paused at rest, shown and running on hover or keyboard focus.
- Motion gate: an inline head script adds `.ap` to `<html>` only when `CSS.registerProperty` exists; rings animate only under `.ap` and `prefers-reduced-motion: no-preference`. Otherwise every ring holds still at 200deg (hover ring still appears, without motion). An IntersectionObserver adds `.rest` to `.film` and `.picker` off-screen, pausing their rings.

PICKER POLISH (phase 3): heading "Choose your version" is 22px/650 (20px on phones) so it reads as the column's title; the whole row takes the 2px ink focus ring when its radio has keyboard focus; install steps number in 18px wash squares; the facts row uses small grey dot separators (dropped on phones); a #chrome/#mac hash change on the same page also switches the choice.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
