---
name: D2C download site
description: A store page's version picker on white. The demo video proves it, one choice and one ink button get it installed.
colors:
  swirl: "#D9622B"
  swirl-wash: "#FDF4EF"
  ink: "#16181B"
  ink-2: "#4B4F57"
  ink-3: "#6A6E76"
  rule: "#E6E6E3"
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
  xl: "56px"
  section: "72px"
components:
  button-primary:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.white}"
    typography: "{typography.label}"
    rounded: "{rounded.lg}"
    height: "52px"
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
    backgroundColor: "{colors.swirl-wash}"
    textColor: "{colors.ink}"
    rounded: "{rounded.lg}"
  chip:
    backgroundColor: "{colors.wash}"
    textColor: "{colors.ink-2}"
    rounded: "{rounded.md}"
    padding: "3px 8px"
  chip-on-selected:
    backgroundColor: "rgba(255, 255, 255, 0.8)"
    textColor: "{colors.ink-2}"
    rounded: "{rounded.md}"
    padding: "3px 8px"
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

Colour is held back so it can carry meaning. The swirl orange from the logo shows up in exactly two places: the logo and the version you picked. The download button is solid ink, not orange, so the selection and the action never compete. The red, blue and green marker badges appear only where they stand for numbered marks in a spoken sentence, because that numbered link is the product.

Depth is almost nil. Edges are 1px rings drawn with box-shadow, the selected row gets a warm wash and a slightly heavier orange ring, and motion is a short settle when content swaps in place. The privacy page reuses the same header, footer and ink ramp in a single 680px reading column.

**Key Characteristics:**
- White page, ink text in three strengths, hairline rules in warm grey.
- One accent (swirl orange) reserved for the logo and the selected state.
- One solid ink action that names exactly what it downloads.
- Marker colours only as numbered badges inside a sentence.
- Flat surfaces with 1px ring edges; no drop shadows.
- Choices swap content in place with no page jump.

## Colors

A near-monochrome palette of ink on white, one warm accent kept rare, and three marker colours that mean "this numbered mark".

### Primary
- **Swirl Orange** (swirl): The logo's stroke and the selected version: the radio fill and the 1.5px ring around the chosen row. Also tints text selection at 18% opacity. Nowhere else.
- **Swirl Wash** (swirl-wash): Background of the selected version row only. Chips inside it switch to translucent white so they still read as chips.

### Tertiary
- **Marker Red** (marker-red), **Marker Blue** (marker-blue), **Marker Green** (marker-green): Numbered badges inside the quoted sentence, in mark order 1, 2, 3. They match the marker colours in the products themselves.

### Neutral
- **Ink** (ink): Headings, body copy, the download button fill, focus outlines, keycap and code text.
- **Ink 2** (ink-2): Secondary text: the description line, row meta, chips, install steps, header nav, prose paragraphs. 8.3:1 on white.
- **Ink 3** (ink-3): Tertiary text: footer, the line under the button, step numbers, the attribution after the quote. 5.2:1 on white.
- **Rule** (rule): Every hairline: section dividers, the video frame ring, unselected row rings, keycap rings.
- **Wash** (wash): Quiet fills: chips, keycaps, inline code, the video's background before it loads.
- **White** (white): The page, unselected rows, text on the ink button.

Interaction greys used once each and not promoted to tokens: row hover ring #CFCFCB, empty radio ring #B9BAB6, link underline #C4C5C1, file size on the button #A9ACB2.

### Named Rules
**The Two Places Rule.** Swirl orange appears in the logo and the selected state, and nowhere else. If a new element wants orange, it is either the current selection or it does not get orange.

**The Ink Action Rule.** The primary action is a solid ink button, never orange. It names what it does in plain words ("Download Chrome extension", "Download for Mac") and carries its size in lighter weight.

**The Markers Mean Something Rule.** Red, blue and green appear only as numbered badges standing for marks. Never as decoration, status colours or category colours.

## Typography

**Display Font:** Schibsted Grotesk (self-hosted variable, weights 400 to 900, with -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif fallback)
**Body Font:** Schibsted Grotesk (same family)
**Label/Mono Font:** ui-monospace, Menlo, monospace, for literal code such as `chrome://extensions` only

**Character:** One sturdy grotesk does everything, from the tight heavy wordmark-sized title to 13px captions. Hierarchy comes from weight and ink strength more than from many sizes. The direction contract called for a system sans; the build settled on self-hosted Schibsted Grotesk, which is the rule now.

### Hierarchy
- **Display** (750, clamp(44px, 5.2vw, 64px), line-height 1, -0.035em): The product name under the video. One per page.
- **Headline** (700, 40px, 1.1, -0.03em): Text page titles, such as the privacy policy. Prose section heads step down to 21px.
- **Title** (650, 19px, 1.3, -0.015em): Version names in the picker. The header wordmark uses the same size at 700.
- **Lead** (400, 19px, 1.45, ink-2): The one-line description under the title, max 46ch, `text-wrap: pretty`. 16.5px on phones.
- **Body** (400, 16px, 1.5): Default text and the quoted sentence, max 60ch.
- **Label** (600, 15px): Small headings that name a block ("Choose your version", "Install"), header nav at 400.
- **Small** (400, 14.5px, ink-2): Row meta, install steps, the facts row.
- **Caption** (400, 13.5px, ink-3): Line under the button, footer. Chips sit at 13px.

### Named Rules
**The One Family Rule.** Schibsted Grotesk for everything; monospace only for strings the visitor will literally type or see. Keycaps use the sans at 600, not mono.

**The Ink Strength Rule.** Reach for ink-2 or ink-3 before reaching for a new font size. Bold inline text inside grey copy switches back to full ink (install steps, prose strong).

## Layout

A single centred container, `min(1200px, 100% - 48px)` (100% minus 32px on phones). The header is 72px tall (60px on phones) with the wordmark left and a short text nav right.

The product block is a two-column grid: a flexible left column (video, then title and description, then the quote and facts) and a fixed 392px right column holding the picker, with a 56px gap. The picker spans all three left rows and is sticky 20px from the top, so it stays beside the video while the left side is read. Bottom padding is 72px.

At 980px and below the grid becomes one column in the order video, intro, picker, more, and the picker stops being sticky. At 560px and below, row padding tightens and the feature chips are hidden so both versions and the button fit the first screen.

Vertical rhythm is loose but consistent: 10px between related items (rows, button to caption), 16px from rows to button, 22 to 28px before a new block, which opens with a 1px rule and 18 to 20px of padding above its content.

Text pages use the same header and footer with a single 680px column.

## Elevation & Depth

Flat. There are no drop shadows anywhere. Box-shadow is used only to draw edges: 1px rings around the video and the version rows, a 1.5px orange ring on the selected row, a 6px inset ring that becomes the filled radio dot, and a 1.5px inner bottom shade that gives marker badges a slight pressed-coin feel. Selection is shown by a tinted fill and a ring, not by lifting.

### Shadow Vocabulary
- **Hairline frame** (`box-shadow: 0 0 0 1px #E6E6E3`): The video frame.
- **Row ring** (`box-shadow: inset 0 0 0 1px #E6E6E3`): Unselected version rows; #CFCFCB on hover.
- **Selected ring** (`box-shadow: inset 0 0 0 1.5px #D9622B`): The chosen version row.
- **Marker shade** (`box-shadow: inset 0 -1.5px 0 rgba(0, 0, 0, .2)`): Numbered badges only.

### Named Rules
**The Hairline Rule.** Edges are 1px rings in the rule grey, drawn with box-shadow so they never shift layout. If something needs more separation, give it a wash fill or a rule line, not a shadow.

## Shapes

Gentle, consistent rounding. Large surfaces (video, version rows, the download button) share a 10px radius so the right column reads as one stack. Chips are 6px; keycaps, inline code and the focus outline are 4px. Radio buttons and marker badges are full circles. Section breaks are straight 1px rules running the column width. The logo's swirl stroke is the only curve that is not a corner.

## Components

### Buttons
Solid, quiet and specific.
- **Shape:** gently rounded (10px), full width of the picker, 52px tall.
- **Primary:** ink fill, white 16px label at 600, a 18px download arrow drawn as a 2px stroke icon, then the file size at 400 in #A9ACB2.
- **Hover / Focus:** fill deepens to pure black over 0.2s; press scales to 0.99; focus shows the site-wide 2px ink outline offset 3px.
- **Secondary:** none. Other actions are text links.

### Chips
- **Style:** wash fill, ink-2 text at 13px, 6px radius, 3px by 8px padding, 6px gaps. They list what a version includes.
- **State:** inside the selected row they turn translucent white (80%) so they stay visible on the orange wash. Hidden at 560px and below.

### Version Rows (signature component)
The heart of the page: two full-width radio rows that turn the choice into one click.
- **Shape:** 10px radius, 18px padding with 52px on the left for the radio, 10px between rows.
- **Content:** version name (Title), one meta line naming browsers or OS and where it sends (Small, ink-2), then chips.
- **Unselected:** white with a 1px rule ring and an empty 20px radio ringed in #B9BAB6.
- **Selected:** swirl wash fill, 1.5px swirl ring, radio filled by a 6px inset swirl ring. Transitions run 0.26s on the shared ease-out.
- **Behaviour:** choosing a row swaps the button label, link, size, the line under it and the install steps in place, and writes `#chrome` or `#mac` to the URL. A link with that hash preselects it. Otherwise a Mac visitor in a non-Chromium browser starts on the Mac app; everyone else, including Mac visitors in Chromium browsers, starts on the Chrome extension.

### Install Steps
- **Style:** a block under the button opened by a 1px rule, a 15px Label heading, then a numbered list at 14.5px ink-2 with step numbers in ink-3 tabular figures and key terms in ink at 600.
- **Motion:** the newly shown steps settle in over 0.32s (4px rise, opacity and a 2px blur clearing). Off under reduced motion.

### Keycaps and Inline Code
- **Keycaps:** sans 12.5px at 600, wash fill, 1px rule ring, 4px radius, kept on one line per shortcut.
- **Inline code:** 13px monospace, wash fill, 4px radius.

### Marker Badges
19px circles in marker red, blue or green with a white 11px bold tabular numeral, set inline in a sentence right after the word they point at.

### Navigation
- **Header:** wordmark (26px logo plus "D2C" at 19px/700) left; 15px ink-2 text links right, no underline, turning ink on hover. The privacy page's header swaps "Privacy" for "Download", which links to the picker.
- **Footer:** a 1px rule, then the independence notice left and Privacy, Source and MIT License right, 13.5px ink-3.
- **Links in text:** inherit colour, 1px underline offset 3px in #C4C5C1, turning to the text colour on hover.

## Do's and Don'ts

### Do:
- **Do** keep the page white (#FFFFFF) with ink (#16181B) text and #E6E6E3 hairlines.
- **Do** keep swirl orange (#D9622B) to the logo and the selected state (The Two Places Rule).
- **Do** make the single primary action a solid ink button that names what it downloads.
- **Do** show differences between versions by swapping content in place, with no page jump.
- **Do** use ink-2 (#4B4F57) and ink-3 (#6A6E76) for hierarchy before adding sizes or weights.
- **Do** draw edges as 1px box-shadow rings and keep surfaces flat.
- **Do** respect reduced motion: no settle animation, no transitions, and the demo video shows its first frame with controls instead of autoplaying.

### Don't:
- **Don't** colour the download button, links or headings orange.
- **Don't** use marker red, blue or green for anything except numbered mark badges.
- **Don't** add drop shadows, gradients or glows to page UI.
- **Don't** add a second typeface beyond Schibsted Grotesk and monospace for code.
- **Don't** grow the page into a scrolling marketing landing page with a hero banner, feature grid or testimonials.
- **Don't** use Anthropic's or Claude's logo anywhere; D2C's swirl is the only mark.
