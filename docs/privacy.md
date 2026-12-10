---
title: D2C privacy policy
layout: default
---

# Privacy policy for D2C

Last updated: 2026-12-09

This covers the D2C Chrome extension and the D2C Mac app. D2C is an independent project and isn't made by, endorsed by or affiliated with Anthropic.

## What D2C handles

- A screenshot of the visible part of the page (or, on the Mac, the screen), taken only when you open D2C.
- Your drawing on top of it.
- The text of what you say while drawing, if the microphone is on, and anything you type in the review step.

## Where it goes

Apart from speech (see below), all of this stays on your computer while you draw. It leaves only when you choose Send to Claude: D2C then attaches the image and puts the text in the message box in your own Claude account (claude.ai, or the Claude app on the Mac). D2C never presses send. Your message is only posted when you send it yourself, though Claude may upload the attached image as soon as it is added to the message box.

## Clipboard

- **Copy image** puts the image on your clipboard, like any copy (on the Mac it can sync to your other devices through Universal Clipboard).
- **Chrome extension:** Send to Claude leaves your clipboard alone when the image attaches. Only if attaching fails, or D2C can't tell that it worked, does it put the image on your clipboard, replacing what was there, so you can paste it by hand.
- **Mac app:** Send to Claude puts the image, and then your words, on your clipboard so they can be pasted into Claude. These copies stay on this Mac (no Universal Clipboard) and are marked so clipboard managers skip them. After D2C pastes into the Claude app for you, it puts your previous clipboard back a couple of seconds later, or empties the clipboard if it can't put it back: when macOS doesn't let it read the clipboard without asking (the default on recent macOS), when the old contents were a password or another private or temporary copy, or when they were very large. If D2C can't paste for you (for example when sending to claude.ai in a browser), the image or words stay on the clipboard so you can paste them yourself.

## Speech and the microphone

- **Chrome extension:** speech is turned into text by Chrome's built-in speech recognition. Chrome may send the audio to Google to do this. The microphone permission belongs to D2C itself, not to the site you are drawing on: the first time you talk, D2C opens one of its own tabs where Chrome asks whether D2C may use the microphone. Sites never get microphone access through D2C. This works on web pages and on local files (if you allow D2C to access file URLs); a page that blocks the microphone for embedded frames can't use it, and D2C asks you to type instead. On D2C's blank board page, Chrome asks for D2C in the address bar.
- **Mac app:** speech is turned into text by macOS. Where the Mac supports it, this happens on the Mac itself; otherwise macOS may send the audio to Apple.

D2C only listens while you hold Space or have the mic turned on. It doesn't record or keep the audio.

## What D2C keeps

- **Chrome extension:** one setting, whether you've seen the shortcut sheet. When D2C can't draw on a page (Chrome's own pages) it holds the screenshot in the browser's memory for a moment so its blank board page can show it, and deletes it as soon as that page opens. If that page never opens, the copy is removed the next time D2C needs one, or when you close the browser. Removing D2C deletes everything.
- **Mac app:** your settings (send target, auto-paste, show over full-screen apps, whether you've seen the welcome message and the shortcut sheet). The screenshot, drawing and words are cleared from memory when you close the drawing. If D2C couldn't paste your words for you, it keeps them in memory until you paste them with ⌃⌥V or quit the app. Deleting the app and its preferences removes the settings.

## Who D2C shares data with

D2C never sells your data and shares it only as described here: with Claude (claude.ai or the Claude app, run by Anthropic) when you choose Send to Claude, and with Google (Chrome) or Apple (macOS) when they turn your speech into text.

## What D2C doesn't do

No account, no analytics, no tracking, no server of its own. D2C doesn't collect, store or send anything from your Claude conversations. To check that the image was attached, it looks only at attachment elements around the message box and at labels that carry the image's file name, and it checks whether the message box already has a draft (so your words start on a new line), without keeping or sending what the draft says.

While D2C is open on a page, that page's own scripts can't read your spoken words, the screenshot or the image you send, and can't see or change what you type in the review step, which runs in a separate D2C frame. If a page keeps D2C's frame from loading, the review step shows your words read-only instead, still out of the page's reach, and you can edit the text in Claude after sending. Like any page, it can still see where you move the pointer, so it could work out the rough shapes you draw, but not the screenshot, the colours or your words.

## Chrome Web Store User Data Policy

D2C's use of information complies with the [Chrome Web Store User Data Policy](https://developer.chrome.com/docs/webstore/program-policies/), including the Limited Use requirements.

## Changes

If this changes, this page will be updated and the date above changed.

## Contact

Open an issue at <https://github.com/benbenchuachua/d2c/issues>.
