# Chrome Web Store Listing: D2C

> Last Updated: 2026-12-09 (0.2.2: clipboard only on failure, focus restored on close, Whiteboard button)

Not part of the extension package. Leave this file (and the `dev/` folder) out of the ZIP you upload.

## Store Listing

**Extension Name** [REQUIRED]

D2C

**Short Description** [REQUIRED]
<!-- Matches manifest.json "description" (100 of 132 characters). The dashboard reads it from the manifest. -->

Draw on any web page or a blank board while you talk, then send the sketch and your words to Claude.

**Detailed Description** [REQUIRED]
<!-- "Claude" appears 4 times: the listing policy treats repeating a keyword more than 5 times as stuffing. -->

D2C lets you point at things on a web page the way you would on a whiteboard, then hand the sketch and your spoken note to Claude.

What it does
- Draw on the page you're looking at, or open a blank board. Pen, highlighter, arrow, box and eraser, in four marker colours.
- Every mark gets a small numbered badge.
- Talk while you draw. Hold Space and say what you want. D2C writes down your words and puts each mark's number where you said it, so "make this bigger" becomes "make this [1] bigger".
- Review before sending. Edit the text, and choose whether to crop the image to the part you drew on.
- Send. D2C switches to your open claude.ai tab (or opens a new chat), attaches the image and fills in your text. It never presses send: you check the message and send it yourself.
- Or copy the image and paste it anywhere.

How to use it
1. Click the D2C toolbar button, or press Alt+Shift+D, to draw on the current page. Press Alt+Shift+B for a blank board.
2. Pick a marker (1 to 4) and a tool.
3. Hold Space to talk while you draw.
4. Press Return to review, then Cmd+Return (Ctrl+Return on Windows) to send.
Press ? at any time to see every shortcut.

Privacy
D2C only sees a page when you open it on that page. The screenshot, your drawing and your note stay in your browser until you choose Send, and then they go only to claude.ai, into your own message box. Send and Copy image also put the image on your clipboard. Speech is turned into text by Chrome's built-in speech recognition, which may send your voice to Google. The microphone permission belongs to D2C, never to the site you draw on: the first time you talk, D2C opens its own tab where Chrome asks for it. D2C has no account, no analytics and no server of its own.

D2C is an independent project. It is not made by, endorsed by or affiliated with Anthropic. Claude is a trademark of Anthropic.

**Category** [REQUIRED]

Workflow & Planning (the old "Productivity" category no longer exists; Tools is the alternative).

**Single Purpose** [REQUIRED]

D2C lets the user draw on the current web page or a blank board while speaking, then puts the drawing and the spoken note into the user's own claude.ai message box (or on the clipboard). It never sends the message itself.

**Primary Language** [REQUIRED]

English

## Graphics & Assets

| Asset | Dimensions | Status | Filename |
|-------|-----------|--------|----------|
| Store Icon [REQUIRED] | 128×128 PNG | ✅ Ready (orange swirl, made by `mac-notch-app/scripts/make_icon.swift chrome icons`) | `icons/icon128.png` |
| Screenshot 1 [REQUIRED] | 1280×800 | ✅ Ready | `../store-assets/1-draw-while-you-talk.png` |
| Screenshot 2 [RECOMMENDED] | 1280×800 | ✅ Ready | `../store-assets/2-review-and-send.png` |
| Screenshot 3 [RECOMMENDED] | 1280×800 | ✅ Ready | `../store-assets/3-shortcuts.png` |
| Screenshot 4 | 1280×800 | ✅ Ready | `../store-assets/4-sketch-on-a-blank-board.png` |
| Screenshot 5 | 1280×800 | ⬜ Skipped | |
| Small Promo Tile [RECOMMENDED] | 440×280 | ✅ Ready | `../store-assets/promo-small-440x280.png` |
| Marquee Promo Tile | 1400×560 | ⬜ Not created (only used if Google features it) | |
| Promo video (YouTube URL) | any | ⬜ Upload `../store-assets/d2c-promo-video.mp4` to YouTube, then paste the link (see Promo video below) | |

Screenshots are made by `node tools/store-shots.mjs` (real overlay, made-up "Fieldnote" page, scripted speech). The video (20 seconds, architecture diagram in Chrome, backend sketch from the Mac notch) is `node tools/demo-video.mjs`. The promo tile is `dev/promo-tile.html` (render it at 440x280 with headless Chrome `--screenshot`).

All four screenshots, the promo tile and the video were re-made on 2026-12-08 from the redesigned overlay ("Ledge" tray, status pill with level bars). Upload these with 0.2.0.

**Package to upload:** `../dist/d2c-chrome-extension-v<version>.zip`, built by `tools/package.sh`. It has only manifest.json, background.js, overlay.js, canvas.html/js, mic.html/js, review.html/js, grant.html/js and icons. Upload the 0.2.2 build: 0.2.0 predates the security fixes and 0.2.1 the clipboard and focus fixes.

### Promo video
- File: `store-assets/d2c-promo-video.mp4` (same as `docs/media/d2c-demo.mp4`): 20 s, 1280x800, 30 fps, H.264 with AAC stereo audio, about 5.9 MB.
- The store takes a YouTube URL, not a file. Upload it to YouTube (Public or Unlisted), then paste the link in the listing's promo video field.
- Sound: soft synthesized effects only (click, pen scratch, key ticks, mic blip, whoosh, send chime, end swell), made in code by `tools/demo-sfx.mjs`. No music, no voice, no third-party samples, so nothing to license. Mixed to about -18 LUFS, true peak under -4 dBTP.
- About half of it shows the Mac app, which the extension doesn't include. A Chrome-only cut would match the listing more closely.
- Rebuild with `node tools/demo-video.mjs` (writes the site video, the poster and this copy).

### Screenshot Notes

1. `1-draw-while-you-talk.png`: drawing on a made-up web page, numbered marks, the tray, and the spoken line above it with coloured numbers.
2. `2-review-and-send.png`: the review sheet, cropped image on the left, the note on the right, Send to Claude.
3. `3-shortcuts.png`: the shortcut sheet (press ?).
4. `4-sketch-on-a-blank-board.png`: the blank board with the grid background and a simple system sketch.

Use made-up page content (no real names, emails or accounts) in every shot. Optional polish: the shots have a thin grey frame; the best-listing guide prefers full bleed with square corners.

## Permissions Justification
<!-- Must match the uploaded manifest: permissions activeTab, scripting, storage, clipboardWrite; host_permissions https://claude.ai/*; web_accessible_resources mic.html + review.html (use_dynamic_url). -->

| Permission | Type | Justification (paste into the Privacy practices tab) |
|------------|------|---------------|
| `activeTab` | permissions | When the user clicks the D2C button or presses its shortcut, D2C takes a screenshot of the visible part of that tab to draw on and adds its drawing layer to that tab. Access is limited to the tab the user acted on, at that moment. |
| `scripting` | permissions | Injects D2C's own bundled drawing layer (overlay.js) into the current tab when the user opens D2C. When the user clicks Send to Claude, it runs a bundled function in the claude.ai tab that attaches the image and inserts the user's text into the message box. |
| `storage` | permissions | chrome.storage.local keeps one yes/no flag (has the user seen the shortcut sheet). chrome.storage.session briefly holds the screenshot when a page can't be drawn on (Chrome's own pages) so D2C's blank board page can show it; it is deleted as soon as that page opens (leftovers are removed the next time, and session storage is cleared when the browser closes). Nothing is synced. |
| `clipboardWrite` | permissions | The Copy image button writes the finished drawing to the clipboard so the user can paste it. Send to Claude does the same only when attaching to claude.ai fails, so the user can paste by hand; a successful attach leaves the clipboard alone. |
| `https://claude.ai/*` | host_permissions | Send to Claude finds the user's open claude.ai tab (or opens one), then attaches the drawing and inserts the user's text into the message box. D2C does not collect, store or send anything from claude.ai and never presses send. No other sites are requested. |

`web_accessible_resources` (not a permission, no install warning): `mic.html` and `review.html` for http, https and file pages, with `use_dynamic_url`. The speech frame runs at D2C's own origin, which makes the microphone permission D2C's instead of the visited site's. The review frame keeps the user's note out of the page's reach (page scripts can't search, read or edit it). The URL changes every browser session, so pages can't use it to detect D2C.

## Privacy & Data Use

### Data usage (Privacy practices tab)

| Data type | Tick? | Why |
|-----------|-------|-----|
| Personally identifiable info | No | |
| Health info | No | |
| Financial and payment info | No | |
| Authentication info | No | |
| Personal communications | Yes | The user's spoken or typed note to Claude. Leaves the browser only on Send, to claude.ai. Chrome's speech recognition may process the audio on Google's servers. |
| Location | No | |
| Web history | No | No URLs are stored (the old "last send" record with the claude.ai URL was removed). |
| User activity | No | Pointer and keys are used only inside D2C's own drawing layer to make the drawing; no monitoring or logging. |
| Website content | Yes | A screenshot of the visible page, taken when the user opens D2C, is the drawing background and goes to claude.ai only when the user clicks Send. |

Notes for the disclosure form:
- The screenshot, drawing and text live in the open tab's memory and are released when the user closes D2C, unless they send or copy them.
- D2C has no server, no account, no analytics and no tracking.
- The only data kept between sessions is a yes/no flag for "has seen the shortcut sheet".

### Certifications
- [x] I do not sell or transfer user data to third parties, outside of the approved use cases
- [x] I do not use or transfer user data for purposes that are unrelated to my item's single purpose
- [x] I do not use or transfer user data to determine creditworthiness or for lending purposes

**Remote code:** No, I am not using remote code. All JavaScript ships in the package. The function run in claude.ai is bundled code passed to chrome.scripting.executeScript with arguments, never a code string.

## Privacy Policy

**Privacy Policy URL** [REQUIRED]

https://benbenchuachua.github.io/d2c/privacy.html (source: `../docs/privacy.md`, served by GitHub Pages). It covers both apps and includes the Limited Use statement. The page goes live when `docs/privacy.md` is pushed: push it before submitting, so the live policy matches the code you upload.

## Distribution

**Visibility**: Public
**Regions**: All regions

## Developer Info

**Publisher Name** [REQUIRED]

⬜ To fill in.

**Contact Email** [REQUIRED]

⬜ To fill in. Shown publicly on the listing, so use an address you check.

**Support URL / Email** [RECOMMENDED]

https://github.com/benbenchuachua/d2c/issues

**Homepage URL** [RECOMMENDED]

https://benbenchuachua.github.io/d2c/

## Version History

| Version | Date | Changes | Status |
|---------|------|---------|--------|
| 0.2.2 | 2026-12-09 | Closing the overlay puts the cursor back in the field you were typing in. Send to Claude no longer replaces the clipboard: it copies the image only if attaching fails or can't be confirmed. The G button is now called Whiteboard. No new permissions, no change to what is sent. | Released on GitHub 2026-12-09; this is the build to upload to the store |
| 0.1.0 | 2026-12-07 | First version: draw on a page or blank board, numbered marks, talk while drawing, review sheet, Send to Claude, Copy image, shortcut sheet. | Released on GitHub only, not uploaded to the store |
| 0.2.1 | 2026-12-09 | Security hardening (mic frame also works on file:// pages and COEP pages): speech runs in a D2C frame so the microphone permission belongs to D2C, not the visited site (new grant page); page scripts can't drive D2C with fake key or pointer events; page CSS can't hide or click through the overlay; stricter message checks; claude.ai attach checks its origin and checks for the attachment by element and label only (it only reads whether the message box has a draft, not what it says), with at most one fallback so the image isn't attached twice; the review note and live words are out of the page's reach (review frame, non-searchable live words); no "last send" record; canvas memory released on close; one PNG encode on send; no backdrop blur while drawing. Manifest description no longer starts with "Draw to Claude." | Released on GitHub 2026-12-09; store upload pending |
| 0.2.0 | 2026-12-08 | Overlay redesign: new tray (three groups, one Review button), markers that lift with a dot, tooltips with shortcut keys, a status pill with level bars while listening, restyled shortcut sheet, review sheet and toasts, blank board dot grid. No new permissions, no change to what is sent. | Released on GitHub; store upload pending |

## Review Notes

### Known Issues / Limitations

- **The "Claude" name.** The extension's name is D2C. The description and buttons say "Send to Claude"; the manifest description no longer starts with "Draw to Claude." (the Mac app is still called Draw to Claude). That describes what it works with, and the listing says D2C isn't affiliated with Anthropic. Don't use Anthropic's logo or the Claude logo in the icon or screenshots.
- **Speech.** It uses Chrome's built-in speech recognition, which needs an internet connection and may not work in every language. Without it, D2C still works; you type the note in the review sheet instead.
- **Microphone permission.** The first time the user talks on a web page, D2C opens its own "Microphone for D2C" tab so Chrome's prompt names D2C. Pages that restrict the microphone with `Permissions-Policy` can't host the speech frame; D2C then says to type in the review step. Pages with COEP require-corp get a credentialless frame and work.
- **Page access.** The spoken words, screenshot, finished image and review text are out of the page's reach: closed shadow root, the live words drawn as CSS generated content (not searchable with window.find), and the review box in a D2C frame. If a page keeps the review frame out (refuses it twice, or keeps moving D2C's layer), the review step shows the words read-only, as generated content, with the note "Editing isn't available on this page. Edit the text in Claude after sending." Nothing editable or searchable is put in the page, and the next review tries the frame again. Pages can see pointer movement, as with any page, so a page could work out the rough shapes drawn (not the screenshot, colours or words). Accepted: a page could also draw its own look-alike box over D2C, as any page can fake UI.
- **Pages D2C can't draw on.** Chrome doesn't let extensions draw on its own pages (chrome://, the Web Store, the new tab page). D2C opens a blank board instead.
- **Attaching depends on claude.ai's page.** If claude.ai changes its message box, attaching may fail; D2C then says so and copies the image to the clipboard to paste.
- **Pages that grab keys or focus.** Fixed on 2026-12-07 for sites whose own shortcuts or focus handling stopped typing in the review box.

### Rejection History

None yet.

## Submission checklist

Checked against the official docs on 2026-12-08. Dashboard: https://chrome.google.com/webstore/devconsole

### 0. Before you start
- [x] Bump `manifest.json` (and the Mac Info.plist if you ship it too) to 0.2.2, update the site's pinned download links and the CSP hash of the picker script in `docs/index.html`, then build with `tools/package.sh`. Done 2026-12-09. Upload 0.2.2: 0.2.0 lacks the security fixes and 0.2.1 lacks the clipboard and focus fixes.
- [x] Push `docs/privacy.md` so the live policy matches the build (live since 2026-12-09). https://developer.chrome.com/docs/webstore/program-policies/privacy
- [ ] Load the built zip unpacked in a separate Chrome profile and try every feature by hand, especially the first mic use: the "Microphone for D2C" tab should open, Chrome's prompt should name D2C, and after Allow, holding Space on the page should show your words. https://developer.chrome.com/docs/webstore/prepare
- [ ] Turn on 2-Step Verification for the publishing Google account (required to publish or update). https://developer.chrome.com/docs/webstore/program-policies/two-step-verification

### 1. Account setup and fee
- [ ] Sign in to the dashboard with a Google account you'll keep. The account email can't be changed later; Google suggests a dedicated account. https://developer.chrome.com/docs/webstore/register
- [ ] Accept the developer agreement and pay the one-time registration fee (shown at sign-up; historically US$5). https://developer.chrome.com/docs/webstore/register
- [ ] Account page: Publisher name (shown as "Offered by"), for example "D2C". https://developer.chrome.com/docs/webstore/set-up-account
- [ ] Account page: add and verify the contact email. It is shown on the listing. https://developer.chrome.com/docs/webstore/set-up-account
- [ ] Physical address: not needed, because D2C sells nothing. https://developer.chrome.com/docs/webstore/set-up-account

### 2. Trader / non-trader declaration (EU)
- [ ] Every developer declares one. This is your own legal call. A free personal project with no business purpose is usually "Non-trader". A trader must publish a legal name, address and SMS-verified phone number on the listing. https://developer.chrome.com/docs/webstore/program-policies/trader-disclosure , https://developer.chrome.com/docs/webstore/program-policies/trader-verification-faq

### 3. Upload
- [ ] Add new item, Choose file, `dist/d2c-chrome-extension-v0.2.2.zip` (manifest at the zip root), Upload. https://developer.chrome.com/docs/webstore/publish
- [ ] Name, summary, version and icon come from manifest.json and can't be edited in the dashboard. https://developer.chrome.com/docs/webstore/prepare

### 4. Store listing tab (https://developer.chrome.com/docs/webstore/cws-dashboard-listing)
- [ ] Description: paste "Detailed Description" from the top of this file. It starts with what the item does and doesn't stuff keywords. https://developer.chrome.com/docs/webstore/program-policies/listing-requirements
- [ ] Category: Workflow & Planning. https://developer.chrome.com/docs/webstore/best-practices
- [ ] Language: English.
- [ ] Store icon: `chrome-extension/icons/icon128.png` (128x128). https://developer.chrome.com/docs/webstore/images
- [ ] Screenshots: the four 1280x800 files in `store-assets/`, in the order of "Screenshot Notes". https://developer.chrome.com/docs/webstore/best-listing
- [ ] Small promo tile: `store-assets/promo-small-440x280.png`. Marquee: skip.
- [ ] Promo video: optional. Upload `store-assets/d2c-promo-video.mp4` to YouTube and paste the link, or skip it (it is half Mac app; a Chrome-only cut fits the listing better).
- [ ] Official URL: skip (needs a Google Search Console verified site).
- [ ] Homepage URL: https://benbenchuachua.github.io/d2c/
- [ ] Support URL: https://github.com/benbenchuachua/d2c/issues
- [ ] Mature content: off.

### 5. Privacy practices tab (https://developer.chrome.com/docs/webstore/cws-dashboard-privacy)
- [ ] Single purpose: paste "Single Purpose" from the top of this file. https://developer.chrome.com/docs/webstore/program-policies/quality-guidelines
- [ ] Permission justifications: paste one per row of "Permissions Justification" (activeTab, scripting, storage, clipboardWrite, host permission https://claude.ai/*). https://developer.chrome.com/docs/extensions/reference/permissions-list
- [ ] Remote code: "No, I am not using remote code". https://developer.chrome.com/docs/extensions/develop/migrate/remote-hosted-code
- [ ] Data usage: tick Personal communications and Website content only, as in "Data usage (Privacy practices tab)". Local-only handling still counts. https://developer.chrome.com/docs/webstore/program-policies/user-data-faq
- [ ] Tick all three certifications. https://developer.chrome.com/docs/webstore/program-policies/limited-use
- [ ] Privacy policy URL: https://benbenchuachua.github.io/d2c/privacy.html

### 6. Test instructions tab (optional) (https://developer.chrome.com/docs/webstore/cws-dashboard-test-instructions)
- [ ] Paste: "No D2C account is needed. On any https page, click the D2C button (or Alt+Shift+D), draw, press Return, then Copy image. Send to Claude needs a signed-in claude.ai account; without one, claude.ai shows its sign-in page, D2C says it couldn't find the message box and copies the image to the clipboard. The first time you hold Space, D2C opens a tab asking for microphone access for D2C itself. You can type the note in the review step instead of talking."

### 7. Distribution tab (https://developer.chrome.com/docs/webstore/cws-dashboard-distribution)
- [ ] Visibility: Public (or Unlisted first; both go through the same review).
- [ ] Regions: All regions.
- [ ] Free; no in-app purchases.

### 8. Submit and review
- [ ] Submit for review. Optionally turn off automatic publishing; after approval you then have 30 days to publish. https://developer.chrome.com/docs/webstore/publish
- [ ] Review usually takes a few days and can take a few weeks; new developers get closer review. If it is still pending after 3 weeks, contact One Stop Support. https://developer.chrome.com/docs/webstore/review-process
- [ ] If rejected, the email gives a code (Purple Potassium: excessive permissions; Blue Argon: remote code; Red Titanium: obfuscation; Purple Lithium: privacy policy; Purple Nickel: prominent disclosure; Yellow Magnesium: functionality not working; Yellow Argon: keyword stuffing; Red Nickel/Potassium/Silicon: deceptive or impersonation). Fix and resubmit, or appeal. https://developer.chrome.com/docs/webstore/troubleshooting
- [ ] Every later update needs a higher manifest version and goes through review again. https://developer.chrome.com/docs/webstore/update
