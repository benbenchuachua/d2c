# Chrome Web Store Listing: D2C

> Last Updated: 2026-12-08 (overlay redesign; screenshots, promo tile and video re-made)

Not part of the extension package. Leave this file (and the `dev/` folder) out of the ZIP you upload.

## Store Listing

**Extension Name** [REQUIRED]

D2C

**Short Description** [REQUIRED]
<!-- Matches manifest.json "description" (114 of 132 characters). -->

Draw to Claude. Draw on any page or a blank canvas while you talk, then send the sketch and your words to Claude.

**Detailed Description** [REQUIRED]

D2C lets you point at things on a web page the way you would on a whiteboard, then hand the result to Claude.

Draw on top of the page you're looking at, or open a blank board. Circle a button, draw an arrow to where it should go, box a section. Every mark gets a small numbered badge.
Talk while you draw. Hold Space and say what you want, like "make this bigger and move this up here". D2C writes down your words and puts each mark's number in the sentence at the moment you drew it, so your note reads "make this [1] bigger and move this [2] up here".
Review before sending. You see the image and the text side by side, can edit the text, and choose whether to crop the image to just the part you drew on.
Send to Claude. D2C opens claude.ai (or switches to the claude.ai tab you already have open), attaches the image and fills in your text. Nothing is sent until you press send in Claude yourself.
Or copy the image and paste it anywhere.

How to use it
1. Click the D2C button in the toolbar, or press Alt+Shift+D, to draw on the current page. Press Alt+Shift+B for a blank board.
2. Pick a marker colour (1 to 4) and a tool: pen, highlighter, arrow, box or eraser.
3. Hold Space to talk while you draw.
4. Press Return to review, then Cmd+Return (Ctrl+Return on Windows) to send to Claude.
Press ? at any time to see every shortcut.

Privacy
D2C only sees a page when you open it on that page. The screenshot of the page and your drawing stay on your computer until you choose Send to Claude, and then they go only to claude.ai, into your own message box. D2C has no account, no analytics and no server of its own. Speech is turned into text by Chrome's built-in speech recognition, which may send your voice to Google to process it.

D2C is an independent project and is not made by or affiliated with Anthropic. Claude is a trademark of Anthropic.

**Category** [REQUIRED]

Productivity

**Single Purpose** [REQUIRED]

Draw on the current web page or a blank board while speaking, then send the drawing and the spoken note to Claude.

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
| Promo video (YouTube URL) | any | ⬜ Upload `../docs/media/d2c-demo.mp4` to YouTube, then paste the link | |

Screenshots are made by `node tools/store-shots.mjs` (real overlay, made-up "Fieldnote" page, scripted speech). The video (20 seconds, architecture diagram in Chrome, backend sketch from the Mac notch) is `node tools/demo-video.mjs`. The promo tile is `dev/promo-tile.html` (render it at 440x280 with headless Chrome `--screenshot`).

All four screenshots, the promo tile and the video were re-made on 2026-12-08 from the redesigned overlay ("Ledge" tray, status pill with level bars). Upload these instead of the 0.1.0 set when the redesign ships.

**Package to upload:** `../dist/d2c-chrome-extension-v0.1.0.zip`, built by `tools/package.sh`. It has only manifest.json, the scripts, canvas.html and icons.

### Screenshot Notes

1. Drawing on a real-looking web page: a circle, an arrow and a box with numbered badges, the tray at the bottom, and the line of spoken text above it with coloured numbers.
2. The review sheet: cropped image on the left, "make this [1] bigger…" text on the right, Send to Claude button.
3. The result in claude.ai: image attached and the text in the message box, before sending.
4. The shortcut sheet (press ?).
5. The blank board with the grid background, sketching a simple system diagram.

Use made-up page content (no real names, emails or accounts) in every shot.

## Permissions Justification

| Permission | Type | Justification |
|------------|------|---------------|
| `activeTab` | permissions | When the user clicks the D2C toolbar button or presses its shortcut, D2C takes a screenshot of the visible part of that tab to draw on, and adds the drawing layer to that tab. It only gets access to the tab the user acted on, and only at that moment. |
| `scripting` | permissions | Adds the drawing layer to the current tab when the user opens D2C. When the user clicks Send to Claude, it attaches the finished image and text to the message box on claude.ai. |
| `storage` | permissions | Remembers that the user has already seen the shortcut sheet, so it only opens by itself the first time. Briefly holds the screenshot when a page can't be drawn on (for example Chrome's own pages), so the blank-board page can show it; it is deleted as soon as that page opens. Keeps the result of the last send until the browser closes, for troubleshooting. Nothing is synced. |
| `clipboardWrite` | permissions | The Copy image button puts the finished drawing on the clipboard so the user can paste it anywhere. Send to Claude also copies it, so the user can paste it by hand if attaching fails. |
| `https://claude.ai/*` | host_permissions | Send to Claude needs to find an open claude.ai tab (or open one) and attach the drawing and the user's text to the message box. D2C does not read conversations or anything else on claude.ai, and never presses send. |

## Privacy & Data Use

### Data Collection

**Does the extension collect user data?** Yes, but only to do what the user asks, and only at the moment they use it.

| Data Type | Collected? | Transmitted Off-Device? | Purpose | Shared with Third Parties? |
|-----------|-----------|------------------------|---------|---------------------------|
| Personally identifiable info | No | No | | No |
| Health info | No | No | | No |
| Financial info | No | No | | No |
| Authentication info | No | No | | No |
| Personal communications | Yes: the user's spoken note, as text | Only when the user clicks Send to Claude, to claude.ai. Speech-to-text is done by Chrome's built-in speech recognition, which may process audio on Google's servers. | Writing the note that goes with the drawing | No (D2C itself doesn't share it) |
| Location | No | No | | No |
| Web history | No | No | | No |
| User activity | No | No | | No |
| Website content | Yes: a screenshot of the visible page, when the user opens D2C on it | Only when the user clicks Send to Claude, to claude.ai, as part of the drawing | The background the user draws on | No |

Notes for the disclosure form:
- The screenshot, drawing and text live in the open tab's memory and are gone when the user closes D2C, unless they send or copy them.
- D2C has no server, no account, no analytics and no tracking.
- The only data kept between sessions is a yes/no flag for "has seen the shortcut sheet".

### Data Use Certification
- [x] Data is NOT sold to third parties
- [x] Data is NOT used for purposes unrelated to the extension's core functionality
- [x] Data is NOT used for creditworthiness or lending purposes

## Privacy Policy

**Privacy Policy URL** [REQUIRED]

✅ https://benbenchuachua.github.io/d2c/privacy.html (live) (source: `../docs/privacy.md`, served by GitHub Pages). The text below is the extension part of it.

```
Privacy Policy for D2C

Last updated: 2026-12-07

What D2C handles
- A screenshot of the visible part of the page, taken only when you open D2C on that page.
- Your drawing on top of it.
- The text of what you say while drawing, if you turn on the microphone.

Where it goes
All of this stays in your browser while you draw. It leaves your computer only when
you click Send to Claude: D2C then attaches the image and puts the text in the message
box on claude.ai, in your own Claude account. Nothing is sent to Claude until you
press send there yourself. Copy image puts the image on your clipboard.

Speech
Speech is turned into text by Chrome's built-in speech recognition. Chrome may send
the audio to Google to do this. D2C does not record or keep the audio.

What D2C keeps
One setting: whether you've already seen the shortcut sheet. The result of your last
send is kept until you close the browser, to help with troubleshooting. Removing D2C
deletes both.

What D2C doesn't do
No account, no analytics, no tracking, no server of its own. D2C never sells or shares
your data, and never reads your Claude conversations.

Changes
If this changes, this page will be updated and the date above changed.

Contact
Open an issue at https://github.com/benbenchuachua/d2c/issues
```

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
| 0.1.0 | 2026-12-07 | First version: draw on a page or blank board, numbered marks, talk while drawing, review sheet, Send to Claude, Copy image, shortcut sheet. | Draft |
| next (suggest 0.2.0) | 2026-12-08 | Overlay redesign: new tray (three groups, one Review button), markers that lift with a dot, tooltips with shortcut keys, a status pill with level bars while listening, restyled shortcut sheet, review sheet and toasts, blank board dot grid. No new permissions, no change to what is sent. manifest.json is still 0.1.0; when releasing, bump it (and the Mac Info.plist) and update the file names in `docs/index.html` to match what `tools/package.sh` builds. | Unreleased |

## Review Notes

### Known Issues / Limitations

- **The "Claude" name.** The extension's name is D2C, but the description and buttons say "Draw to Claude" and "Send to Claude". That describes what it works with, and the listing says D2C isn't affiliated with Anthropic. Don't use Anthropic's logo or the Claude logo in the icon or screenshots.
- **Speech.** It uses Chrome's built-in speech recognition, which needs an internet connection and may not work in every language. Without it, D2C still works; you type the note in the review sheet instead.
- **Pages D2C can't draw on.** Chrome doesn't let extensions draw on its own pages (chrome://, the Web Store, the new tab page). D2C opens a blank board instead.
- **Attaching depends on claude.ai's page.** If claude.ai changes its message box, attaching may fail; D2C then says so and the image is already on the clipboard to paste.
- **Pages that grab keys or focus.** Fixed on 2026-12-07 for sites whose own shortcuts or focus handling stopped typing in the review box.

### Rejection History

None yet.
