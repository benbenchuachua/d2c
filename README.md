<img src="brand/d2c-logo.svg" width="72" alt="D2C logo, an orange swirl">

# D2C (Draw to Claude)

Draw on any page (or a blank canvas) while you talk, then send the drawing and your words to Claude. Every mark gets a number, and the matching `[n]` lands in your sentence where you said "this", so Claude knows which "this" you meant.

[![D2C demo: asking Claude about an architecture diagram in Chrome, then sketching a backend on a blank board from the Mac notch](docs/media/d2c-demo-poster.jpg)](docs/media/d2c-demo.mp4)

▶ [Watch the 20-second demo](docs/media/d2c-demo.mp4)

## Download

| | Get it |
| --- | --- |
| **Chrome extension** | Chrome Web Store (link coming once it's approved). Until then, load it unpacked, see [Install](#install). |
| **Mac app** | [D2C-mac-v0.2.2.zip](https://github.com/benbenchuachua/d2c/releases/latest) from Releases. macOS 14 or later, Apple silicon and Intel. |

**Opening the Mac app the first time.** The app isn't signed with an Apple Developer ID yet, so macOS will say it can't check it for malware. To open it anyway:

1. Unzip it and drag **Draw to Claude.app** to Applications.
2. Right-click (or Control-click) the app and choose **Open**, then **Open** again.
3. If there's no Open button (macOS 15 and later): try to open it once, then go to **System Settings → Privacy & Security**, scroll down, and click **Open Anyway** next to Draw to Claude.

You only do this once. To check the download, compare it with `SHA256SUMS.txt` from the same release: `shasum -a 256 D2C-mac-v0.2.2.zip`.

D2C is an independent project, not made by or affiliated with Anthropic. Privacy: [what D2C handles and where it goes](docs/privacy.md).

Two versions:

| Folder | What it is | Sends to |
| --- | --- | --- |
| `chrome-extension/` | D2C, the Chrome extension (also Edge, Arc, Brave) | A claude.ai chat, attached directly |
| `mac-notch-app/` | Mac menu bar app that lives in the notch | The Claude app (or claude.ai) by paste |


---

## Chrome extension (D2C)

The extension's name is **D2C**, short for Draw to Claude (a nod to B2B and B2C).

### Install

1. Open `chrome://extensions` in Chrome.
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked** and pick the `chrome-extension` folder.
4. Optional: pin it from the puzzle-piece menu.

### Use

| Action | How |
| --- | --- |
| Draw on the current page | Click the toolbar icon, or **Alt+Shift+D** |
| Blank canvas | **Alt+Shift+B** |
| Talk while drawing | Hold **Space** (or press **M** to toggle) |
| Tools | **P** pen · **H** highlighter · **A** arrow · **B** box · **E** eraser · **1–4** colors · **G** whiteboard (blank, grid, dots or off) · **N** numbers on/off |
| Undo / redo | **⌘Z** / **⇧⌘Z** |
| Review and send | **Enter**, then **Send to Claude** (or **⌘Enter**) |
| Cancel | **Esc** |

Sending switches to your open claude.ai tab (or opens a new chat), attaches the image, and adds your words after anything you'd already typed. It never presses send for you. Your clipboard is left alone. Only if attaching fails, or D2C can't tell that it worked, does it copy the image so you can press ⌘V.

Change shortcuts at `chrome://extensions/shortcuts`.

### Notes

- Voice uses Chrome's built-in speech recognition, which sends audio to Google. The first time you talk, D2C opens its own tab where Chrome asks for mic access for D2C. The site you're drawing on never gets the mic.
- Chrome blocks extensions on its own pages (new tab, `chrome://`, the Web Store). There the extension opens its own canvas tab instead.
- `chrome-extension/dev/harness.html` is a test page that runs the overlay without installing anything. Serve the repo folder (`python3 -m http.server`) and open it.

---

## Mac notch app

Needs macOS 14 or later. Builds with Xcode or just the Command Line Tools.

### Build and run

```bash
cd mac-notch-app && ./scripts/build-app.sh
```

```bash
open "mac-notch-app/build/Draw to Claude.app"
```

Drag the app to Applications if you want to keep it. There's no Dock icon. It lives in the notch and the menu bar (pencil icon).

### Use

| Action | How |
| --- | --- |
| Open the island | Hover the notch (no notch: hover the black pill in the menu bar) |
| Mark up the screen | **⌃⌥D**, or **Mark up screen** in the island |
| Blank canvas | **⌃⌥B** |
| Talk, tools, undo, review | Same keys as the extension, **Return** to review, **⌘Return** to send |
| Paste your words (manual mode) | **⌃⌥V**, then **⌘V** |

### Permissions macOS will ask for

| Permission | Why | Without it |
| --- | --- | --- |
| Screen Recording | To capture the screen you're marking up | Opens a blank canvas instead |
| Microphone + Speech Recognition | Voice while drawing (transcribed on the Mac when supported) | Draw and type instead |
| Accessibility (optional) | To press ⌘V in Claude for you | You press ⌘V yourself; ⌃⌥V copies your words next |

The build is signed ad hoc, so macOS may ask for these again after a rebuild.

### Send target

The menu bar icon lets you choose **Claude app** (default) or **claude.ai in the browser**, and turn auto-paste on or off. Auto-paste only works with the Claude app: D2C checks that Claude is in front before it pastes, and for claude.ai it leaves the drawing on your clipboard for you to paste. **Show over full-screen apps** (off by default) decides whether the notch shows while a full-screen app is in front; the shortcuts work either way.

### Self-test

```bash
"mac-notch-app/build/Draw to Claude.app/Contents/MacOS/DrawToClaude" --selftest /tmp/dtc-selftest
```

This draws a scripted sketch with speech, writes PNGs of the overlay, review sheet, export and island, prints the transcript, and quits. It needs no permissions.

---

## License

MIT, see [LICENSE](LICENSE).
