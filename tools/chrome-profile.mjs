// Temp Chrome profiles for the headless tools, with downloads kept inside.
//
// The tools start the real Chrome app with a throwaway --user-data-dir. A
// fresh profile still saves downloads to ~/Downloads, so a check that clicked
// the site's download button left release zips in the user's Downloads
// folder (ten of them in December 2026). A profile made here sends every
// download to <profile>/downloads, which is deleted with the profile, and
// watchDownloads() lets a run notice if anything reaches ~/Downloads anyway.
//
// Any new script that starts Chrome should use makeProfile() or seedProfile().

import { mkdtempSync, mkdirSync, writeFileSync, readdirSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';

// Writes Default/Preferences before Chrome's first start, so it applies to
// every launch style (port or pipe) without any CDP call.
export function seedProfile(dir) {
  const downloads = join(dir, 'downloads');
  mkdirSync(join(dir, 'Default'), { recursive: true });
  mkdirSync(downloads, { recursive: true });
  writeFileSync(join(dir, 'Default', 'Preferences'), JSON.stringify({
    download: { default_directory: downloads, prompt_for_download: false, directory_upgrade: true },
    savefile: { default_directory: downloads }
  }));
  return dir;
}

export function makeProfile(prefix) {
  return seedProfile(mkdtempSync(join(tmpdir(), prefix)));
}

export const profileDownloads = (dir) => join(dir, 'downloads');

// Call before Chrome starts; the returned function lists names that are new
// in ~/Downloads since then, or null if the folder can't be read.
export function watchDownloads() {
  const dir = join(homedir(), 'Downloads');
  const list = () => { try { return new Set(readdirSync(dir)); } catch { return null; } };
  const before = list();
  return () => {
    const after = list();
    if (!before || !after) return null;
    return [...after].filter((name) => !before.has(name) && name !== '.DS_Store');
  };
}
