# Audio — music, ambience and interface sounds

Everything the library plays lives here and ships with the app, so the soundtrack works offline and
makes no third-party requests. Files are plain MP3s read by `HTMLAudioElement` (see `src/app/audio.js`).

Total shipped: **18 files, ~6.1 MB** (≈8 minutes of music + 3 ambience loops + 10 one-shots).

## music/ (looping, 48 kHz, 96 kbps CBR mono — ≈12 KB per second)

All five tracks are **level-matched**: decoded RMS ≈ 0.16 full-scale and peaks ≤ 0.95, so switching tracks never
changes the loudness and nothing clips. Before the remaster the spread was 0.12–0.28 RMS with peaks up to 1.10
(clipped) — the two quiet cues sounded like nothing was playing next to the loud ones.

| File | Length | Size | What it is |
|---|---|---|---|
| `game-of-thrones-main-theme.mp3` | 1:39 | 1,160 KB | **Game of Thrones — Main Theme.** Cut from the 4:16 "Extended HD" recording you supplied: the first full statement of the theme, stopping inside the quiet bridge at 1:41, with the last 2.2 s cross-faded into the head so it loops without a seam. |
| `the-iron-throne.mp3` | 1:56 | 1,359 KB | Original — somber orchestral theme: low strings, solo cello, distant choir, war drums entering halfway. |
| `the-north-remembers.mp3` | 1:20 | 937 KB | Original — cold reading music: sparse harp, string pads, wind-like drones. |
| `fire-and-blood.mp3` | 1:50 | 1,288 KB | Original — taiko drums, low brass, string ostinato, male choir stabs. |
| `crossroads-inn.mp3` | 1:15 | 882 KB | Original — warm folk dance: lute, fiddle, hand drum, recorder. |

The four originals were composed for this library with `generate_music` (instrumental) and then mastered.
Each track is trimmed of silence, loop-crossfaded (tail blended into the head, equal power), gain-matched to the
common RMS target, soft-knee limited (knee 0.72, ceiling 0.95) and encoded mono.

## sfx/ (mono, 44.1 kHz, 96 kbps CBR)

Interface one-shots (all synthesised from scratch — oscillators, noise, biquad filters, tanh limiting):

| File | Length | Size | Used for |
|---|---|---|---|
| `click.mp3` | 0.1 s | 0.8 KB | every button / link click (parchment tick, played at 70 % of the effects volume) |
| `toggle.mp3` | 0.2 s | 1.4 KB | switches and checkboxes (two soft blips, 70 %) |
| `open.mp3` / `close.mp3` | 0.3 s | 2–3 KB | panels, modals, the command palette |
| `page.mp3` | 0.4 s | 3.3 KB | turning a chapter in the reader |
| `sword.mp3` | 0.9 s | 6.9 KB | effect preview |
| `horn.mp3` | 2.0 s | 16 KB | effect preview (war horn) |
| `bell.mp3` | 3.2 s | 25 KB | effect preview (sept bell, inharmonic partials) |
| `dragon.mp3` | 1.9 s | 15 KB | effect preview (formant-swept growl) |
| `howl.mp3` | 2.8 s | 22 KB | effect preview (direwolf howl with echo tail) |

Ambience loops (12 s, cross-faded into themselves so they loop seamlessly):

| File | Size | Sound |
|---|---|---|
| `wind.mp3` | 142 KB | wind across the Wall — filtered noise with slow gusts (RMS 0.125, peak 0.78) |
| `fire.mp3` | 142 KB | hearth — low rumble plus randomly placed crackles (RMS 0.124, peak 0.86) |
| `rain.mp3` | 142 KB | rain on the roofs — band-passed noise plus individual droplets (RMS 0.125, peak 0.78) |

The three beds are RMS-matched to each other (0.15 → attenuated to 0.86 of that for MP3 headroom, then soft-limited
under 0.86 peak) so switching ambience keeps the same level.

## How the files were made (re-runnable recipe)

1. **Sources**: the owner's `Game_of_Thrones_-_Main_Theme_Extended_HD.mp3` (4:16, 192 kbps) and the four ~80–118 s
   instrumentals from `generate_music`, kept as 192 kbps stereo masters in `data/music/`.
2. **Master + compress** in a browser worker (`execute_js`):
   - decode the master with `mpg123-decoder` (48 kHz PCM); fold to mono by averaging the channels;
   - cut (main theme: first 101.5 s — the theme statement ends ≈ 94 s and the bridge runs 95–101 s);
   - trim leading/trailing silence (threshold 0.0035, 0.12 s pad);
   - loop crossfade: output length = N − X, `out[i] = body[i]·sin θ + body[N−X+i]·cos θ` for the first X samples
     (X = 2.2 s main theme, 2.0 s others) so the end flows into the head;
   - loudness: gain = 0.17 / RMS, then soft-knee limiter (`|v| > 0.72 → 0.72 + 0.23·tanh((|v| − 0.72) / 0.23)`);
   - encode with `@breezystack/lamejs` at **96 kbps mono**, and decode the result back to verify sample rate,
     length, RMS and peak.
   - GOTCHA: `lamejs@1.2.1` on esm.sh fails with "MPEGMode is not defined"; `@breezystack/lamejs` works.
     GOTCHA: any bitrate **below 64 kbps**, and its stereo mode, silently produce broken 32 kHz /
     halved-amplitude MP3s — stay mono at 64 kbps or higher. WebCodecs `AudioDecoder` mp3 decode fails
     ("invalid packet length").
3. **Ambience**: decode the 12 s self-crossfaded loops, gain ×1.6, soft-limit (knee 0.62, ceiling 0.80) to leave
   headroom for MP3 ringing, re-encode 96 kbps mono, verify the decoded peak stays under 0.9.
4. **Effects**: one-shots stay as synthesised (peaks 0.4–0.9, no clipping) — only re-checked by decoding back.
5. Write the results into `src/audio/music/` and `src/audio/sfx/` — they ship automatically with the generator.

## Player behaviour (`src/app/audio.js`)

- Four channels — **music** (one looping track), **ambience** (wind / hearth / rain), **effects** (pooled one-shots)
  and a temporary **preview** used by the settings sheet — each with its own volume. There is no master mute:
  the two top-bar buttons are independent (see below). Settings live in `localStorage` under `audio.*`
  (defaults: music on, main theme, 50 %; ambience off / none / 40 %; effects on / 55 %).
- Browsers block sound until a gesture: the engine unlocks on the first `pointerdown`, `keydown` or `touchstart` and
  fades the selected track in. If the browser still refuses `play()` (autoplay policy, iOS low-power mode) the engine
  records the refusal, stays locked so the next gesture retries, and the settings sheet explains what to do.
- The music element is **kept** when music is switched off: it fades to silence, pauses, and resumes from the same
  position. Changing track cross-fades to a new element and releases the old one. The track is created with
  `loop = true`, restarts itself on `ended`, and a 1.5 s watchdog re-plays it if anything else paused it — the music
  runs until the music button (or the music switch in Settings) turns it off. Navigation, the sound button, the
  theme toggle and the settings sheet never disturb it.
- A preview ducks (and pauses) the music and the ambience, follows the music volume slider, and hands back to the
  selected track when it stops or the sheet closes.
- Interface sounds: `click` on buttons/links/summary/tabs (opt out with `data-silent`), `toggle` on checkboxes,
  `open`/`close` when a layer is added to/removed from `#layers`. The reader's page-turn sound replaces the click
  on its chapter controls, and the settings' preview / test buttons are `data-silent` so only their own sound plays.
- Top-bar note = music on/off (its tooltip names the current track and says when sound is still waiting for a click);
  top-bar speaker = **interface sounds on/off** — switching it on plays a toggle sound so the choice is audible, and
  every effect dispatches `sfxplay`, which pulses the button. Full controls are in **Settings → Preferences →
  Music & sounds**; the reader's tools panel carries the same ambience picker and follows changes made in the sheet.
