# Product Requirements Document: Scanner & ID Gen V5

## Overview

**Scanner & ID Gen** is a browser-based, zero-backend inventory scanning and sequential tagging application. It enables technicians or warehouse staff to scan physical items via a device camera, auto-assign sequential ID tags, look up items in a reference CSV database, place each item on a floor/site-plan image, and export a complete scan log as CSV (plus annotated plan images). All data stays in the browser — no server, no login required.

**Platform:** Single-page application (HTML + vanilla JS + Tailwind CSS)  
**Deployment:** GitHub Pages (static hosting)  
**Source file:** `index.html` (monolithic SPA, ~1,700 lines)

---

## Problem Statement

Field technicians need to rapidly tag physical assets (e.g., equipment with install numbers) with unique sequential IDs, cross-reference them against a known barcode database, and produce a clean CSV for downstream systems. Existing tools require server infrastructure, native apps, or manual spreadsheet entry. This tool runs entirely in the browser with camera access.

---

## User Personas

| Persona | Role | Environment |
|---|---|---|
| Primary | Warehouse / inventory technician | Mobile device on-site, camera available |
| Secondary | Asset tagging specialist | Laptop with webcam, office/field |

---

## Core User Flow

```
Load CSV database → Configure ID format → Start camera → Scan item
→ Auto-generate Tag ID → Look up barcode in CSV → Log row added
→ Tap site plan to place item (optional) → Repeat → Review / reorder log → Export CSV
```

---

## Feature Requirements

### 1. QR / Barcode Scanner

- Real-time camera scanning via HTML5 QrCode library
- **Dual scan-destination modes** (toggle button):
  - **QR Mode (→ Install No):** Scans QR codes or install numbers; auto-looks up matching barcode in loaded CSV. Values **not found in the CSV are rejected** — no row is added and no sequential ID is consumed (orange toast)
  - **Mapped Barcode Mode (→ Mapped Barcode):** Scans barcodes directly; uses an N-consecutive-read confirmation buffer (currently 2 identical reads, format-filtered to CODE 39) before accepting — error-correction against single-frame misreads. A non-matching read resets the buffer
- Manual text input fallback (Enter to submit), with an optional **Tag** override field positioned directly above it (see §2)
- Zoom slider (1×–4×); uses hardware zoom on Android Chrome
- **🔦 Light** button (shown while the camera runs): turns the phone's torch on/off via html5-qrcode's `torchFeature()`; yellow while on. Stopping the camera turns it off; placement (camera paused) leaves it as it is. Where unsupported (iPhone/iPad Safari) a tap shows an explanatory toast
- **Next ID** line under the Scanner heading: the tag the next scan will get (same as the Next ID preview under ID Format)
- **Device** dropdown at the bottom of the Scanner box (shown only while the camera runs): *(none)* + the device list, pre-selecting the last device picked (`qrtag_last_device`, shared with the placement banner). Rows added while the camera runs (scan or manual entry) get that Device; with the camera off new rows have no device
- Haptic feedback (Vibration API) on successful scan
- Audio feedback (Web Audio API): single high-pitched beep on success, low-pitched double-beep on failure. QR mode: Install No found / not found in the loaded CSV. Mapped Barcode mode: 2 identical reads accepted / second read did not match the first (independent of CSV match). Duplicates are silent.
- 1.5–3s cooldown between scan events to prevent duplicate triggers
- Camera auto-stops when tab is hidden (Page Visibility API)
- Dot-progress indicator (filled/empty indigo circles, one per required read) shown during error-correction accumulation; resets if a non-matching read interrupts the buffer or on scan-mode change

### 2. Sequential ID Generation

- Configurable fields:
  - **Prefix** — 0–10 characters, auto-uppercased
  - **Start #** — either an integer ≥ 0 (numeric mode, default: 1) **or** a lowercase letter sequence (alpha mode)
  - **Min Digits** — zero-padding width 1–10 (default: 1); auto-set to 0 and disabled while in alpha mode
  - **Suffix** — optional, 0–10 characters, auto-uppercased; added after the number or letters (`RS001-A`). Empty by default, so IDs are unchanged unless set
  - **DEC** — checkbox justified right of the ID Format heading; when checked, the sequence counts *down* toward its floor instead of up
- Live preview of next ID to be generated (e.g., `RS001`)
- **Numeric vs. alpha mode:** if Start # is a lowercase letter, IDs increment alphabetically Excel-style (`a → b → … → z → aa → ab …`); any letters typed into Start # are forced lowercase. Otherwise IDs increment numerically with zero-padding
- **Descending (DEC):** when enabled, the sequence decrements toward its floor — `1` in numeric mode, `'a'` in alpha mode — and stays at the floor once reached
- Auto-increments (or decrements) on each accepted scan
- Skips any number (or letter run) already used in the log under the current Prefix, whatever its suffix, so changing the Suffix carries on the count (`RS009-AL` → `RS010-AK`); `RS1` and `RS001` count as the same number (no duplicates)
- **Manual Tag override:** an optional Tag input (shown above the manual value input). When a value is entered, it is used as the Tag for the next entry instead of an auto-generated ID, and **no sequential number is consumed** (the next-ID preview is unaffected, so the following normal entry still gets the expected sequential ID). Applies to manual Add **and** live camera scans in both QR and Mapped Barcode modes. The field is cleared after each entry; a typed Tag that duplicates an existing one is rejected (orange toast)

### 3. CSV Database Integration

- Load reference data via **local file picker** (native `<input type="file">`)
- Required CSV columns: `Install No.` and `Barcode` (case-insensitive, handles trailing commas and BOM)
- On QR scan: looks up Install No → retrieves Barcode
- On Barcode scan: looks up Barcode → retrieves Install No
- Status badge shows: `Loaded: X Records (filename)` or error description
- CSV data persisted to `localStorage` and auto-restored on reload

### 4. Activity Log (Scan Results Table)

**Columns:** Tag (ID) · Device · QR (Install No) · Mapped Barcode · 📍 Place · Delete

- **Device** shows the device assigned when the pin was dropped (`—` when blank). Tapping it opens a dropdown of the device list plus *(none)* (and the row's current value if it's no longer in the list). It's sortable but not part of duplicate checks

- 📍 button (dimmed when unplaced) starts placement for that row on the plan, to place or move it (see §9)

- Rows prepended (newest first)
- All data cells are **inline-editable** (`contenteditable`)
- **Duplicate validation on edit:**
  - Tag ID: must be unique; reverts if duplicate detected
  - Mapped Barcode: must be unique (except `NOT FOUND` placeholder)
- **Drag-and-drop reordering** (mouse on desktop, touch on mobile)
- **Column sorting:** click header to sort ascending/descending; numeric-aware comparison
- **Soft delete:** inline "Sure?" confirmation, auto-cancels after 3 seconds
- In **Mapped Barcode mode**, items with no CSV match are logged with QR `NF` (older rows used `NOT FOUND`, read as `NF`); in **QR mode** a value with no CSV match is rejected instead (no row added — see §1)
- Empty state: "No items scanned yet." sentinel row
- All changes auto-saved to `localStorage`

### 5. Export

- "Download" button — exports the current scan log as a CSV in a single click (no dialog)
- Default filename: `scan_log_YYYY-MM-DD.csv`
- Modern browsers (Chrome/Edge): native Save dialog via File System Access API (`showSaveFilePicker`)
- Fallback: standard anchor download (Firefox/Safari/mobile)
- CSV format: quoted fields, comma-separated, header row (`Tag,Device,QR,Barcode,Plan,X,Y`). Plan is the plan name; X/Y are percentages (2 decimals) of the image width/height; blank for unplaced rows
- **Import Log** button: loads an exported CSV (V5 with or without the Device column, or V4.5 without plan columns; columns are matched by header name, a missing Device column loads as blank) and, when the log isn't empty, asks **Append** or **Replace** (skipped when the log is empty: it just loads). **Replace** replaces the current log. **Append** adds the file's rows below the current ones in file order, skipping rows whose Tag, QR or Barcode is already in the log (counted in the skipped toast). Headers are case-insensitive/BOM-tolerant; only `Tag` is required. Rows with a blank or duplicate Tag, or a duplicate QR/Barcode, are skipped (orange toast with count). Plan names and positions are imported as-is; if a plan of that name isn't loaded on this phone, an orange toast lists it (pins appear once it is added). Imported rows have a blank `time`. When syncing, the import replaces the shared log on the Sheet too

### 6. Data Persistence

| Key | Contents |
|---|---|
| `qrtag_log` | JSON array of scan log rows |
| `qrtag_csv_text` | Raw CSV text of loaded database |
| `qrtag_csv_name` | Filename of loaded CSV |
| `qrtag_active_plan` | Id of the plan shown in the viewer |
| `qrtag_place_after_scan` | `'1'`/`'0'` — Place-after-scan toggle (default on) |
| `qrtag_sync` | `{ url, token }` — Google Sheet sync settings (§10) |
| `qrtag_outbox` | Changes not yet confirmed by the Sheet, keyed by path (§10) |
| `qrtag_ref_hash` | Hash of the Sheet's Reference tab last applied (§10) |

Plan images are stored in **IndexedDB** (database `qrtag`, store `plans`: `{ id, name, blob, w, h, created }`) since they exceed localStorage limits. `navigator.storage.persist()` is requested when the first plan is added.

- Data restored automatically on page reload
- Order of rows (including drag-and-drop sequence) preserved

### 7. Clear History

- Button with confirmation modal
- Clears all log rows, in-memory tracking sets, and `localStorage` log entry
- Preserves loaded CSV database, ID settings and site plans

### 8. Offline Support (PWA)

- Installable as a Progressive Web App ("Add to Home screen") on Android Chrome
- A service worker (`sw.js`) precaches the full app shell on first visit:
  `index.html`, the manifest, the three vendored libraries, and the app icons
- After install, the app launches and runs **fully offline** — including the
  camera, because the installed PWA keeps the `https://` origin (a secure
  context required by `getUserMedia`)
- The offline-critical libraries (Tailwind, PapaParse, html5-qrcode) are
  **vendored under `vendor/`** rather than loaded from a CDN, so the cache is
  same-origin and the install fails loudly rather than caching broken assets
- Google Fonts remain on CDN; offline they degrade gracefully to system fonts
- Cache is versioned (`scanner-id-v5-1`; distinct from V4.5's names so both can be installed); bump the version to ship a shell update

### 9. Site Plans (Map)

- **Add Plan** accepts one or more PNG/JPG images (file picker, `multiple`). Images larger than 4096 px on the longest side are downscaled on import. The plan name defaults to the filename (without extension) and is made unique (`Name (2)`). When a plan is already showing, Add Plan first asks **Add new plan** or **Replace "<current>"**. Replace takes one image and swaps it in for the current plan, keeping its id and name, so its pins stay (positions are 0–1 fractions). If the new image has a different aspect ratio (over 1%), a warning shows both sizes and the pin count (*the pins will be stretched*) with **Replace anyway** / **Cancel** before anything is saved. Replacing is local to the phone (plan images don’t sync)
- A **plan picker** (dropdown) switches the active plan; **Rename** (modal, names unique case-insensitively) and **Delete** (confirmation modal) act on the active plan. Renaming a plan renames the Plan on every row placed on it. Deleting a plan removes only the image from this phone: positions are kept (they're shared with other phones) and show again if a plan with the same name is added; the counter reports `N on plans not on this phone`
- **Viewer:** pan by dragging, pinch-zoom on touch, wheel-zoom on desktop, **Fit** button. Pins are red dots with the Tag label, constant on-screen size at any zoom
- **Place after scan** (checkbox, default on): when a scan or manual entry is accepted and a plan is loaded, a yellow banner asks to *Tap the plan to place <Tag>*; the viewer is outlined and scrolled into view, the camera is **paused** (html5-qrcode `pause`) and the Code 39 buffer reset. The banner also has a **Device** dropdown (*(none)* + the device list); it pre-selects the row's own device if it has one, otherwise the last device picked (`qrtag_last_device`). Tapping inside the image places the pin and sets the row's Device to the dropdown's value (blank allowed), remembered for the next drop; **Skip** leaves the row unplaced and its Device unchanged. The 📍 button on a row uses the same banner. Either way the camera resumes and the page scrolls back to the scanner
- **Plan mode** (checkbox, default off, `qrtag_plan_mode`): adds items without scanning. While on and a plan is loaded, the yellow banner stays up showing *Tap the plan to place <next ID>*, an optional **Tag** box and the **Device** dropdown. Each tap inside the image creates a new row at that spot with the typed tag (or the next ID from ID Format), the chosen device, and **blank QR and Barcode**; the tag box then clears and the banner shows the next ID. A typed tag that's already in the log is rejected (orange toast). In plan mode every tap adds a pin (tapping a pin doesn't select it). A scan accepted while plan mode is on still gets its own placement banner (with Skip); plan mode resumes afterwards. Blank QR/Barcode stay blank through sync, export and import (NF / NOT FOUND are only written by scans with no match)
- **Drop mode** (checkbox, default off, `qrtag_drop_mode`; ticking it unticks Plan mode and vice versa): places rows that are already in the Scan Log. The first row, top to bottom in the log as displayed, with no position is readied in a **green** banner (*Tap the plan to place <Tag>*, the **Device** dropdown and **Skip**, no tag box) and the viewer gets a green outline; the row flashes in the log. Tapping the plan places it (and sets its Device), then the next unplaced row is readied. **Skip** moves on; skipped rows come back when Drop mode is ticked again. When none are left the banner reads *All rows are placed*, and new rows are picked up as they arrive. The camera is not paused in Drop mode. A scan with Place after scan on takes over with the usual yellow banner, then Drop mode resumes
- A tap is a single-pointer press that moved < 8 px; a tap outside the image while placing is rejected (orange toast)
- Outside placement, tapping a pin highlights it and scrolls/flashes its log row
- An `N unplaced` / `All placed` counter sits next to the toggle
- **Options section (device names):** a list of device names with Edit (rename), ↑/↓ (reorder), × (remove) and an Add field, ported from device-tracker's Options page. Names are unique case-insensitively. Renaming updates every row using the old name; removing doesn't change existing rows. Stored in `qrtag_devices` (defaults: T-Rex Connect, DualAutogate, Radar X Connect, LP Protecta, Lumnia Fly Light, Gateway). While connected to a Google Sheet the list comes from the Sheet's **Devices** tab and the section is greyed out (§10)
- **Pin colour and shape per device:** under each device in Options, 10 colour swatches (Red, Orange, Yellow, Green, Teal, Blue, Purple, Pink, Brown, Black) and a Shape dropdown (Circle, Square, Triangle, Diamond, Star), with a preview. Pins on the plan (map markers are drawn at half the icon size; tag labels and legend icons are full size), the PNG export and a small icon in the log's Device cell all use the row's device style (the same SVG paths on screen and on the canvas). Rows with **no device** show only their Tag label, centred on the spot (no marker; a selected one gets an amber label), on screen and in the PNG. Rows whose device has no style or was removed show a **red circle**. New devices get the next unused colour; the defaults start with distinct styles. Stored in `qrtag_device_styles` (keyed by device name; renaming moves the style). The selected pin gets an amber ring. While connected, styles come from the Devices tab's Colour/Shape columns and the controls are greyed out
- **Download PNG** renders the active plan at full stored resolution with pins (in each device's colour and shape) and Tag labels drawn on at the size they appear on screen at the current zoom (zoomed out = larger pins relative to the plan, zoomed in = smaller), saved as `plan_<name>_YYYY-MM-DD.png` (same save-dialog/fallback mechanism as §5)
- **Download PDF** (shown when any plan is stored) saves every plan on this phone as `site_plans_YYYY-MM-DD.pdf`, one **A4** page per plan (landscape when the plan is wider than tall). Each page has the plan name and the date at the top, the plan fitted below, pins and tags at a fixed print size (about 2 mm pins), and a **legend** in the bottom-right corner of the plan: each device used on that plan with its pin icon and count, e.g. *Radar X Connect (10)*, in Options order. Rows with no device are drawn as tag-only text and aren't in the legend; a plan with no device pins has no legend. Pages are rendered to canvas at 200 dpi and embedded as JPEG in a hand-written PDF (no library)
- **Lock rotation** (toolbar button, always shown): holds the screen in its current orientation via `screen.orientation.lock()`. In an installed app it locks directly and is restored on the next start (`qrtag_rotation_lock`); in a browser tab it enters fullscreen first (leaving fullscreen unlocks it). Tapping again unlocks. iOS/iPadOS don't allow web apps to lock rotation, so there the button shows a tip to use the device's own rotation lock (Control Centre → Orientation Lock)

### 10. Google Sheet sync (optional)

Ported from the Device Tracker app. Backend: `apps-script/Code.gs`, deployed by the user as an Apps Script Web app (Execute as: Me, Who has access: Anyone) bound to their Google Sheet; a `TOKEN` script property is the shared **sync key**. Setup steps are in `README.md`.

- **Settings section** "Google Sheet sync": Web app URL (must start `https://script.google.com/` or `script.googleusercontent.com`), sync key, **Save and connect**, **Sync now**, **Disconnect this phone**
- **Shared log:** all phones connected to the same Sheet share one scan log. Duplicate checks and next-ID generation cover every row the phone has received
- **Offline-first:** every change is applied locally, then queued in an **outbox** (`rows/<id>` → row or `null` for delete; `reference` → pairs). The outbox is pushed 800 ms after a change; an entry is dropped only once the Sheet confirms it and it hasn't changed since. Failed syncs retry after 10–15 s; the app also syncs on `online`, when brought back to the foreground, and every 30 s while visible
- **Transport:** POST `{token, ops, refHash}` as `text/plain` (no CORS preflight) when there are changes, else GET `?token=&refHash=`. Every response carries the Sheet's full Scan Log; unsent local changes are laid on top. A pull is held back while a log cell is being edited or a row dragged, and applied afterwards
- **Connecting** uploads every row already on the phone (also when switching to a different Sheet). Disconnecting discards unsent changes for the Sheet (the rows stay on the phone)
- **Edits that sync:** scan, cell edit, placement, drag-reorder (only the moved row's `order` changes unless the list was column-sorted), delete, plan rename
- **Clear History and Import Log are disabled** (greyed out) while the phone is connected to a Sheet, including when offline, because they would wipe or replace the shared log for every phone. Disconnect to use them; removed rows still go to the **Deleted** tab
- **Conflicts:** rows sharing a Tag, QR or Barcode (possible when phones scan between syncs) are highlighted red with one orange toast; they are never auto-renamed. Users are advised to give each phone its own Prefix or Start # range
- **Reference tab:** the Sheet's Reference tab (headers matched loosely: `Install No.`/`Install No`/`Install Number`, `Barcode`) replaces the reference CSV on every phone. It's sent only when its MD5 hash differs from the phone's; connecting (or disconnecting) resets the phone's hash, so connecting always pulls the tab. An empty tab clears the phone's reference. While connected, the app's **Load CSV** and **Clear** buttons are disabled; the reference is changed only in the Sheet. Status reads `From Google Sheet: N records`
- **Status line:** when synced, the green line at the top reads `Synced with Google Sheet` followed by the Sheet's title in bold (sent as `sheetName` with every response, so renames show on the next sync)
- **Devices tab:** `Device`, `Colour`, `Shape` columns (older one-column tabs get the two headers added; Colour/Shape have dropdowns that still allow other values, such as a `#hex` colour). Every response carries the names (`devices`) and the styles (`deviceStyles`, `{name: {color, shape}}`, only devices with a Colour or Shape set; unknown values show as red / circle). While connected they replace the phone's device list and the Options section is disabled. If the tab is empty, the phone sends its list once (`config/devices`); the script only fills an empty tab, so names edited in the Sheet are never overwritten by a phone. It sends its colours and shapes with it (`config/deviceStyles`), which only fill blank Colour/Shape cells. The same happens when the tab has names but no Colour or Shape set anywhere (a tab made before pin styles): the phone sends its styles for the names it knows
- **Device column:** the Scan Log and Deleted tabs have `Device` after `Tag`. Sheets made before this are migrated on the script's next run: a column is inserted after Tag so existing data stays in place. The Sheet's **Load Scan Log CSV…** reads an optional Device column
- **Loading CSV files in the Sheet:** the script adds a **Scanner** menu to the Sheet. **Load Reference CSV…** replaces the Reference tab (needs `Install No.` and `Barcode`). **Load Scan Log CSV…** takes the app's export format (`Tag` required; `QR`, `Barcode`, `Plan`, `X`, `Y` optional) and either **adds** to the Scan Log (rows whose Tag, QR or Barcode is already there are skipped, new rows go below) or **replaces** it (old rows are copied to the **Deleted** tab). Duplicate and blank-Tag rows in the file are skipped. Phones pick up the change on their next sync
- **Status line** under the header: `Synced with Google Sheet`, `Syncing N changes…`, `No signal: N changes saved on this phone, will sync automatically`, or the error (wrong key, unreachable script, not this script)
- **Sheet tabs** (created on first use, all cells plain text so `00123` and `14:32:01` are kept as typed): **Scan Log** (`Tag, QR (Install No), Barcode, Plan, X %, Y %, Time, Updated, Row ID, Order`, newest first), **Reference**, **Deleted**. Values starting `= + - @` are stored with a leading `'` and unescaped on read
- **CSP / service worker:** `connect-src` allows `https://script.google.com https://script.googleusercontent.com`; `sw.js` never intercepts those hosts

---

## Validation Rules

| Field | Rule |
|---|---|
| Tag ID (edit) | Must not already exist in log |
| Tag override (manual) | Must be unique; rejected if already in `tagSet` |
| Mapped Barcode (edit) | Must not already exist in log (except `NOT FOUND`) |
| QR scan | Rejected if already in `scannedSet`, or if the value is not found in the loaded CSV (no row, no ID) |
| Barcode scan | Rejected if already in `mappedBarcodeSet` |
| Prefix | Max 10 characters |
| Suffix | Max 10 characters (optional) |
| Start # | Integer ≥ 0 (numeric mode) or lowercase letters a–z (alpha mode) |
| Min Digits | 1–10 (forced to 0 and disabled in alpha mode) |
| CSV columns | Must contain `install no.` and `barcode` headers |
| Plan name | 1–60 characters, unique (case-insensitive) |
| Placement tap | Must fall inside the plan image |
| Log import | Must contain a `tag` header; rows with blank/duplicate Tag or duplicate QR/Barcode skipped |

---

## User Feedback / Toast Notifications

| Color | Trigger |
|---|---|
| Blue | Successful QR-mode scan with CSV match |
| Purple | Mapped Barcode mode scan accepted |
| Orange | Warn-and-reject: duplicate scan, duplicate Tag, or QR value not found in CSV |
| Red | Error (camera permission, CSV parse failure) |
| Green | Successful export |

Most toasts auto-dismiss after 3 seconds; warn-and-reject (orange) toasts persist for 9 seconds for visibility. (Note: the vendored Tailwind build lacks `bg-orange-500`, so the orange background is supplied by a rule in the inline stylesheet.)

---

## Data Model

```json
// Log row (stored in localStorage array)
{
  "id": "rm4x2k9q3ab",   // stable row id (tags are editable); used for sync
  "order": 1733412345678, // display order, newest (highest) first
  "time": "14:32:01",
  "tag": "RS001",
  "device": "T-Rex Connect", // optional — blank when none assigned
  "qr": "12345",
  "barcode": "ABC-789",
  "plan": "Ground",    // optional — plan *name*; absent when unplaced
  "x": 0.41235,        // optional — 0–1 fraction of image width
  "y": 0.70412         // optional — 0–1 fraction of image height
}
```

**In-memory tracking sets** (rebuilt from log on reload):
- `scannedSet` — QR/Install No values already logged
- `mappedBarcodeSet` — Barcode values already logged
- `tagSet` — Tag IDs in use

---

## Security Requirements

- **XSS:** All user-controlled values HTML-escaped via `escHtml()` before DOM insertion; editable cells read via `innerText` not `innerHTML`
- **CSP:** Meta tag restricts scripts/styles/connections to approved CDNs; no `unsafe-eval`
- **Referrer policy:** `strict-origin-when-cross-origin`
- **Secret scanning:** gitleaks pre-commit hook configured locally; GitHub secret scanning enabled

---

## External Dependencies

| Library | Purpose | Source |
|---|---|---|
| Tailwind CSS | Responsive utility-first styling | Vendored (`vendor/`) |
| html5-qrcode | Camera QR/barcode scanning | Vendored (`vendor/`) |
| PapaParse | CSV parsing | Vendored (`vendor/`) |
| Google Fonts (Inter, JetBrains Mono) | Typography | CDN (system-font fallback offline) |

The three offline-critical libraries are vendored locally so the app works
offline and the service-worker cache stays same-origin (see §8).

**Built-in browser APIs used:** Camera, Fetch, File System Access, localStorage, Vibration, Web Audio, Page Visibility, Service Worker, Cache Storage

---

## Known Issues

No open issues. All six issues from the V2 code review were resolved in the V3 implementation:

| Severity | Issue (V2) | Resolution (V3) |
|---|---|---|
| Medium | `visibilitychange` stopped the camera without resetting the Start/Stop button UI | `stopScanner()` always calls `setStartButtonState(false)`; the `visibilitychange` handler routes through it |
| Medium | Append export mode unreachable — modal existed but Save button bypassed it | Append + Save As modal removed entirely; export is a single Download button (see §5) |
| Medium | `scannedSet` not updated on cell edit — duplicate check bypassed for manual edits | `commitEdit()` calls `rebuildSets()` after every committed edit |
| Low | Sort state lost on page reload | Sort state persisted to `localStorage` under `qrtag_sort` |
| Low | `getCSVBarcodes()` was dead code | Function omitted entirely |
| Low | `deleteTimer` stored as a `dataset` string | Stored in a `WeakMap` keyed by the row element |

---

## Out of Scope

- No backend server or user accounts (the optional Google Sheet sync is the user's own Apps Script)
- No real-time collaboration (phones sync every 30 s; see §10)
- No sharing of plan images between phones (only plan names and positions sync)
- No native mobile app
- No barcode printing or label generation
