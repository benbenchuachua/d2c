---
name: D2C download site
description: A store page's version picker on white. The demo video proves it, one choice and one ink button get it installed, and three slow orange rings of light mark the frame, the choice and the action.
colors:
  swirl: "#D9622B"
  choice-wash: "#FFFCFA"
  ink: "#16181B"
  ink-2: "#4B4F57"
  ink-3: "#6A6E76"
  radio-ring: "#8A8D93"
  rule: "#E6E6E3"
  rule-2: "#CFCFCB"
  wash: "#F6F6F4"
  white: "#FFFFFF"
  marker-red: "#D93A3A"
  marker-blue: "#2F5BD3"
  marker-green: "#23845A"
typography:
  display:
    fontFamily: "Schibsted Grotesk, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif"
    fontSize: "clamp(44px, 5.2vw, 64px)"
    fontWeight: 750
    lineHeight: 1
    letterSpacing: "-0.035em"
  headline:
    fontFamily: "Schibsted Grotesk, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif"
    fontSize: "40px"
    fontWeight: 700
    lineHeight: 1.1
    letterSpacing: "-0.03em"
  picker-title:
    fontFamily: "Schibsted Grotesk, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif"
    fontSize: "22px"
    fontWeight: 650
    lineHeight: 1.2
    letterSpacing: "-0.02em"
  title:
    fontFamily: "Schibsted Grotesk, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif"
    fontSize: "19px"
    fontWeight: 650
    lineHeight: 1.3
    letterSpacing: "-0.015em"
  lead:
    fontFamily: "Schibsted Grotesk, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif"
    fontSize: "19px"
    fontWeight: 400
    lineHeight: 1.45
  body:
    fontFamily: "Schibsted Grotesk, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif"
    fontSize: "16px"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "Schibsted Grotesk, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif"
    fontSize: "15px"
    fontWeight: 600
    lineHeight: 1.5
    letterSpacing: "0em"
  small:
    fontFamily: "Schibsted Grotesk, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif"
    fontSize: "14.5px"
    fontWeight: 400
    lineHeight: 1.5
  caption:
    fontFamily: "Schibsted Grotesk, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif"
    fontSize: "13.5px"
    fontWeight: 400
    lineHeight: 1.5
  code:
    fontFamily: "ui-monospace, Menlo, monospace"
    fontSize: "13px"
    fontWeight: 400
rounded:
  sm: "4px"
  md: "6px"
  lg: "10px"
  full: "50%"
spacing:
  xs: "6px"
  sm: "10px"
  md: "16px"
  lg: "24px"
  xl: "64px"
  section: "88px"
components:
  button-primary:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.white}"
    typography: "{typography.label}"
    rounded: "{rounded.lg}"
    height: "54px"
    width: "100%"
  button-primary-hover:
    backgroundColor: "#000000"
    textColor: "{colors.white}"
  version-row:
    backgroundColor: "{colors.white}"
    textColor: "{colors.ink}"
    typography: "{typography.title}"
    rounded: "{rounded.lg}"
    padding: "18px 18px 18px 52px"
  version-row-selected:
    backgroundColor: "{colors.choice-wash}"
    textColor: "{colors.ink}"
    rounded: "{rounded.lg}"
  chip:
    backgroundColor: "{colors.wash}"
    textColor: "{colors.ink-2}"
    rounded: "{rounded.md}"
    padding: "3px 8px"
  chip-on-selected:
    backgroundColor: "rgba(255, 255, 255, 0.85)"
    textColor: "{colors.ink-2}"
    rounded: "{rounded.md}"
    padding: "3px 8px"
  step-number:
    backgroundColor: "{colors.wash}"
    textColor: "{colors.ink-2}"
    rounded: "{rounded.sm}"
    size: "18px"
  marker-badge-red:
    backgroundColor: "{colors.marker-red}"
    textColor: "{colors.white}"
    rounded: "{rounded.full}"
    size: "19px"
  marker-badge-blue:
    backgroundColor: "{colors.marker-blue}"
    textColor: "{colors.white}"
    rounded: "{rounded.full}"
    size: "19px"
  marker-badge-green:
    backgroundColor: "{colors.marker-green}"
    textColor: "{colors.white}"
    rounded: "{rounded.full}"
    size: "19px"
  keycap:
    backgroundColor: "{colors.wash}"
    textColor: "{colors.ink}"
    rounded: "{rounded.sm}"
    padding: "2px 5px"
  code-inline:
    backgroundColor: "{colors.wash}"
    textColor: "{colors.ink}"
    typography: "{typography.code}"
    rounded: "{rounded.sm}"
    padding: "1px 4px"
  nav-link:
    textColor: "{colors.ink-2}"
    typography: "{typography.label}"
  nav-link-hover:
    textColor: "{colors.ink}"
---

# Design System: D2C download site

## Overview

**Creative North Star: "The Edition Picker on White"**

The site is a store page's edition picker with everything else taken away. White ground, near-black ink, hairline grey edges, one grotesk family. The demo video does the persuading on the left; the right column turns "which one do I want?" into one choice and one button. Nothing scrolls past the fold to sell harder. The page ends where the decision ends.

Colour is held back so it can carry meaning. The swirl orange from the logo has three jobs: the logo, the version you picked, and a thin layer of light. That light is three slow conic rings: one travels the video frame, one travels the chosen version row, and one shines around the download button only while you hover or focus it. Orange is the only full-strength hue in them; marker red, blue and green join at 25 to 60% alpha and red never meets blue, so the rings never blend to violet. The download button itself is solid ink, so the choice and the action never compete. The red, blue and green marker badges appear at full strength only where they stand for numbered marks in a spoken sentence, because that numbered link is the product.

Surfaces stay flat. Edges are 1px rings drawn with box-shadow, the chosen row gets a warm wash and an orange ring, and the only soft light is a blurred halo of the ring colours sitting a little low under the video. Motion is slow and stepped: rings turn in 1 degree steps, pause off-screen, and hold still under reduced motion or without `@property` support. The privacy page reuses the same header, footer and ink ramp in a single 680px reading column.

**Key Characteristics:**
- White page, ink text in three strengths, hairline rules in warm grey.
- One accent (swirl orange) for the logo, the selected state and the ring light.
- Three slow gradient rings at most: video frame, chosen row, download hover.
- One solid ink action that names exactly what it downloads.
- Marker colours at full strength only as numbered badges inside a sentence.
- Flat surfaces with 1px ring edges; no drop shadows.
- Choices swap content in place with no page jump.

## Colors

A near-monochrome palette of ink on white, one warm accent kept to three jobs, and three marker colours that mean "this numbered mark".

### Primary
- **Swirl Orange** (swirl): The logo's stroke, the selected radio fill, the chosen row's ring (a 1.5px base ring at 42% under the turning sweep), and the lead hue of all three gradient rings. Also tints text selection at 18% and is the page's `accent-color`. Nowhere else.
- **Choice Wash** (choice-wash): The warm white under the chosen row, with an 8% orange radial glow rising from the radio side (`radial-gradient(120% 140% at 0% 50%, #D9622B14, transparent 62%)`). Chips on it switch to white 85% with an orange 16% hairline.

### Tertiary
- **Marker Red** (marker-red), **Marker Blue** (marker-blue), **Marker Green** (marker-green): Numbered badges inside the quoted sentence, in mark order 1, 2, 3, matching the marker colours in the products. Inside the gradient rings they appear only as faint tints (red 50 to 60%, green 33%, blue 25%).

### Neutral
- **Ink** (ink): Headings, body copy, the picker title, the download button fill, focus outlines, keycap and code text.
- **Ink 2** (ink-2): Secondary text: the description line, row meta, chips, install steps and their numbers, header nav, prose paragraphs. 8.3:1 on white.
- **Ink 3** (ink-3): Tertiary text: footer, the line under the button, the attribution after the quote. 5.2:1 on white.
- **Radio Ring** (radio-ring): The empty radio's 1.5px outline, dark enough for 3:1 against white.
- **Rule** (rule): Every hairline: section dividers, the video frame ring, unselected row rings, keycap rings.
- **Rule 2** (rule-2): The unselected row's ring on hover.
- **Wash** (wash): Quiet fills: chips, keycaps, inline code, step-number squares, the video's background before it loads.
- **White** (white): The page, unselected rows, text on the ink button.

Greys used once each and not promoted to tokens: facts-row dot separators #B9BAB6, link underline #C4C5C1, file size on the button #A9ACB2.

### Named Rules
**The Three Jobs Rule.** Swirl orange marks the logo, the current selection and the ring light, and nothing else. If a new element wants orange, it is either the current selection or it does not get orange.

**The Ink Action Rule.** The primary action is a solid ink button, never orange. It names what it does in plain words ("Download Chrome extension", "Download for Mac") and carries its size in lighter weight. Its orange shine is an edge on hover, never a fill.

**The Markers Mean Something Rule.** Red, blue and green at full strength appear only as numbered badges standing for marks. Inside the ring light they are faint tints behind orange; never decoration, status colours or category colours on their own.

**The No Violet Rule.** In any sweep, red and blue are kept apart by a clear stop or green, so no stop ever blends to purple.

## Typography

**Display Font:** Schibsted Grotesk (self-hosted variable, weights 400 to 900, with -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif fallback)
**Body Font:** Schibsted Grotesk (same family)
**Label/Mono Font:** ui-monospace, Menlo, monospace, for literal code such as `chrome://extensions` only

**Character:** One sturdy grotesk does everything, from the tight heavy title to 12.5px keycaps. Hierarchy comes from weight and ink strength more than from many sizes.

### Hierarchy
- **Display** (750, clamp(44px, 5.2vw, 64px), line-height 1, -0.035em): The product name under the video. One per page.
- **Headline** (700, 40px, 1.1, -0.03em): Text page titles, such as the privacy policy. Prose section heads step down to 21px.
- **Picker Title** (650, 22px, 1.2, -0.02em): "Choose your version", the right column's title. 20px on phones.
- **Title** (650, 19px, 1.3, -0.015em): Version names in the picker. The header wordmark uses the same size at 700.
- **Lead** (400, 19px, 1.45, ink-2): The one-line description under the title, max 46ch, `text-wrap: pretty`. 16.5px on phones.
- **Body** (400, 16px, 1.5): Default text and the quoted sentence, max 60ch.
- **Label** (600, 15px): The "Install" heading; header nav at 400. The download button label sits one step up at 16px/600.
- **Small** (400, 14.5px, ink-2): Row meta, install steps, the facts row (14px on phones).
- **Caption** (400, 13.5px, ink-3): Line under the button, footer. Chips sit at 13px.

### Named Rules
**The One Family Rule.** Schibsted Grotesk for everything; monospace only for strings the visitor will literally type or see. Keycaps and step numbers use the sans at 600, not mono.

**The Ink Strength Rule.** Reach for ink-2 or ink-3 before reaching for a new font size. Bold inline text inside grey copy switches back to full ink (install steps, prose strong).

## Layout

A single centred container, `min(1200px, 100% - 48px)` (100% minus 32px on phones). The header is 72px tall (60px on phones) with the wordmark left and a short text nav right.

The product block is a two-column grid: a flexible left column (video, then title and description 32px below, then the quote and facts) and a fixed 392px right column holding the picker, with a 64px gap. The picker spans all three left rows and is sticky 24px from the top, so it stays beside the video while the left side is read. Padding is 16px above and 88px below.

At 980px and below the grid becomes one column in the order video, intro, picker, more; the picker stops being sticky and sits 36px below the intro (28px on phones), and bottom padding drops to 64px. At 560px and below, row padding tightens to 14px vertically, the feature chips and the facts-row dots are hidden, and the halo blur shrinks to 18px, so both versions and the button fit the first screen.

Vertical rhythm: 10px between related items (rows, button to caption, install steps), 16px from the picker title to the rows, 18px from rows to button, 24 to 28px before a new block, which opens with a 1px rule and 18 to 22px of padding above its content.

Text pages use the same header and footer with a single 680px column.

## Elevation & Depth

No drop shadows. Box-shadow draws edges only: 1px rings around the video and the version rows, a 1.5px orange ring at 42% on the chosen row, a 6px inset ring that becomes the filled radio dot, and a 1.5px inner bottom shade that gives marker badges a pressed-coin feel. Selection is shown by a tinted fill, a ring and light travelling that ring, not by lifting.

The one soft light on the page is the video halo: a static conic of the ring colours behind the frame, inset 6% 3% -3%, blurred 28px, nudged 14px down so it reads as light under the frame, breathing between 10% and 20% opacity.

### Shadow Vocabulary
- **Hairline frame** (`box-shadow: 0 0 0 1px #E6E6E3`): The video frame, under its turning ring.
- **Row ring** (`box-shadow: inset 0 0 0 1px #E6E6E3`): Unselected version rows; rule-2 on hover.
- **Selected base ring** (`box-shadow: inset 0 0 0 1.5px rgba(217, 98, 43, .42)`): The chosen row, so it reads at every angle of its sweep.
- **Radio checked** (`box-shadow: inset 0 0 0 6px #D9622B`): Fills the selected radio to a dot.
- **Marker shade** (`box-shadow: inset 0 -1.5px 0 rgba(0, 0, 0, .2)`): Numbered badges only.

### The Ring Light
One registered angle, `@property --a` (`<angle>`, initial 200deg, not inherited). Each ring is a pseudo-element cut to a thin band with `mask-composite: exclude` (`-webkit-mask-composite: xor`) and painted `conic-gradient(from var(--a), <stops>)` on that element; the stops live in `:root` as `--sweep`, `--sweep-warm` and `--sweep-shine`.
- **Frame ring** (video, 1px, radius 11 over the 10px video): `--sweep`, orange at 50deg, red 50% at 95deg, clear at 135deg, green 33% at 175deg, blue 25% at 235deg, clear from 300deg. One turn every 18s in 360 steps of 1deg.
- **Choice ring** (chosen row, 1.5px): `--sweep-warm`, orange at 70deg, red 60% at 125deg, orange at 170deg, clear from 250deg. One turn every 12s in 1deg steps. Fades in with the selection over 0.26s.
- **Shine ring** (download button, 1.5px): `--sweep-shine`, an orange shine with a red 50% middle plus a fainter orange follower. One turn every 3.5s, linear. Hidden and paused at rest; shown and running on hover or keyboard focus (0.3s fade).

### Fallbacks
- **Gate:** an inline head script adds `.ap` to `<html>` only when `CSS.registerProperty` exists. Rings animate only under `.ap` and `prefers-reduced-motion: no-preference`; the halo's breathing is under the same gate.
- **No `@property` or reduced motion:** every ring holds still at 200deg, the halo holds at 14%, and the shine ring still appears on hover, without motion.
- **Off-screen:** an IntersectionObserver adds `.rest` to the video frame and the picker when they leave the viewport, pausing their rings and the halo.

### Named Rules
**The Hairline Rule.** Edges are 1px rings in the rule grey, drawn with box-shadow so they never shift layout. If something needs more separation, give it a wash fill or a rule line, not a shadow.

**The Three Rings Rule.** The light layer is at most three thin rings plus the one halo under the video. Rings animate only their registered angle, on thin bands, in 1deg steps where slow; the halo animates opacity only. Nothing fills, floods or follows the pointer.

## Shapes

Gentle, consistent rounding. Large surfaces (video, version rows, the download button) share a 10px radius so the right column reads as one stack; the frame ring sits at 11px, 1px outside the video. Chips are 6px; keycaps, inline code, step-number squares and the focus outline are 4px. Radio buttons, marker badges and the facts-row dots are full circles. Section breaks are straight 1px rules running the column width. The logo's swirl stroke is the only curve that is not a corner.

## Components

### Buttons
Solid, quiet and specific.
- **Shape:** gently rounded (10px), full width of the picker, 54px tall, 18px below the rows.
- **Primary:** ink fill, white 16px label at 600, an 18px download arrow drawn as a 2px stroke icon, then the file size at 400 in #A9ACB2.
- **Hover / Focus:** fill deepens to pure black over 0.2s, the arrow nudges down 1.5px, and the shine ring appears and turns. Press scales to 0.99. Keyboard focus shows the site-wide 2px ink outline offset 3px plus the shine ring.
- **Secondary:** none. Other actions are text links.

### Chips
- **Style:** wash fill, ink-2 text at 13px, 6px radius, 3px by 8px padding, 6px gaps. They list what a version includes.
- **State:** inside the chosen row they turn white 85% with an orange 16% hairline so they stay chips on the warm wash. Hidden at 560px and below.

### Version Rows (signature component)
The heart of the page: two full-width radio rows under a 22px "Choose your version" title that turn the choice into one click.
- **Shape:** 10px radius, 18px padding with 52px on the left for the radio, 10px between rows.
- **Content:** version name (Title), one meta line naming browsers or OS and where it sends (Small, ink-2), then chips.
- **Unselected:** white with a 1px rule ring (rule-2 on hover) and an empty 20px radio outlined 1.5px in radio-ring.
- **Selected:** choice wash with its orange radial glow, a 1.5px orange base ring at 42%, the choice ring turning over it, and the radio filled by a 6px inset swirl ring. Wash, ring and radio change over 0.26s on the shared ease-out.
- **Focus:** when the radio has keyboard focus, the whole row takes the 2px ink outline offset 3px; the radio itself shows none.
- **Behaviour:** choosing a row swaps the button label, link, size, the line under it and the install steps in place, and writes `#chrome` or `#mac` to the URL. A link with that hash preselects it, and a hash change on the same page switches in place. Otherwise a Mac visitor in a non-Chromium browser starts on the Mac app; everyone else, including Mac visitors in Chromium browsers, starts on the Chrome extension.

### Install Steps
- **Style:** a block under the button opened by a 1px rule and 22px of padding, a 15px "Install" heading, then a list at 14.5px ink-2 with 10px between steps. Each step number sits in an 18px wash square (4px radius) as ink-2 12.5px at 600 tabular figures, with the text indented 26px. Key terms switch to ink at 600.
- **Motion:** the newly shown steps settle in over 0.32s (4px rise, opacity and a 2px blur clearing). Off under reduced motion.

### Facts Row
Four short claims under the quote, opened by a 1px rule: Small, ink-2, separated by 3px #B9BAB6 dots with 12px either side. On phones the dots drop and the items wrap with an 18px gap.

### Keycaps and Inline Code
- **Keycaps:** sans 12.5px at 600, wash fill, 1px rule ring plus a 1px rule lip at the bottom, 4px radius, kept on one line per shortcut.
- **Inline code:** 13px monospace, wash fill, 4px radius.

### Marker Badges
19px circles in marker red, blue or green with a white 11px bold tabular numeral, set inline in a sentence right after the word they point at.

### Video Frame
The demo video at 16:10 on a wash background with a 10px radius, the hairline frame, the frame ring and the halo behind it. Autoplays muted and looped; under reduced motion it shows its first frame with controls instead.

### Navigation
- **Header:** wordmark (26px logo plus "D2C" at 19px/700) left; 15px ink-2 text links right, no underline, turning ink on hover. The privacy page's header swaps "Privacy" for "Download", which links to the picker.
- **Footer:** a 1px rule, then the independence notice left and Privacy, Source and MIT License right, 13.5px ink-3.
- **Links in text:** inherit colour, 1px underline offset 3px in #C4C5C1, turning to the text colour on hover.

### Share Card
The page carries Open Graph and Twitter tags so a shared link unfurls as the product: `og:title` matches the page title, `og:description` is one plain line ("Numbered marks plus your voice, sent to Claude."), `og:url` and `og:image` are absolute, the image is the demo poster frame, and `twitter:card` is `summary_large_image`.

## Do's and Don'ts

### Do:
- **Do** keep the page white (#FFFFFF) with ink (#16181B) text and #E6E6E3 hairlines.
- **Do** keep swirl orange (#D9622B) to the logo, the selected state and the ring light (The Three Jobs Rule).
- **Do** make the single primary action a solid ink button that names what it downloads.
- **Do** show differences between versions by swapping content in place, with no page jump.
- **Do** use ink-2 (#4B4F57) and ink-3 (#6A6E76) for hierarchy before adding sizes or weights.
- **Do** draw edges as 1px box-shadow rings and keep surfaces flat.
- **Do** build any ring as a masked pseudo-element painting `conic-gradient(from var(--a), ...)` on that element, gated by `.ap` and `prefers-reduced-motion: no-preference`, still at 200deg otherwise, and paused off-screen.
- **Do** respect reduced motion: rings hold still, no settle animation, no transitions, and the demo video shows its first frame with controls instead of autoplaying.

### Don't:
- **Don't** colour the download button fill, links or headings orange.
- **Don't** use marker red, blue or green at full strength for anything except numbered mark badges.
- **Don't** add drop shadows, filled gradients, background washes or glows beyond the three rings and the one video halo.
- **Don't** let red meet blue in a sweep, or add any violet or blue-purple glow.
- **Don't** animate a gradient across a large area; animate the angle on thin rings only, and opacity on the halo.
- **Don't** add a second typeface beyond Schibsted Grotesk and monospace for code.
- **Don't** grow the page into a scrolling marketing landing page with a hero banner, feature grid or testimonials.
- **Don't** use Anthropic's or Claude's logo anywhere; D2C's swirl is the only mark.
