# Scanner & ID Gen V5

A phone web app for scanning barcodes and QR codes, giving each item a sequential ID tag, and marking where each item is on a floor or site plan. It works offline, installs like an app, and can sync to a Google Sheet so several phones share one scan log.

- **Works offline.** Once opened, the app loads with no signal. Scans are saved on the phone first and sync to the Sheet when signal returns.
- **Site plans.** Add photos or images of floor plans, then tap the plan to place each scanned item. Export a CSV with positions, a PNG of the plan with pins drawn on, or a PDF of every plan (one A4 page each, with the plan name, date and a device legend with counts).
- **No accounts.** Anyone with the link and the sync key can use it.

```
index.html             the app (one file)
sw.js                  offline support (service worker)
manifest.webmanifest   home-screen app settings
vendor/                libraries kept locally so the app works offline
apps-script/Code.gs    the Google Sheet sync script
PRD.md                 full feature specification
```

---

## 1. Put the app on GitHub Pages

1. In the repository, go to **Settings → Pages**.
2. Under **Build and deployment**, set **Source** to **Deploy from a branch**, choose **main** and **/ (root)**, then **Save**.
3. After a minute or two the page shows your link, for example `https://<your-username>.github.io/<repository>/`.

The app works straight away, saving on the phone only. Set up the Sheet next if you want phones to share data.

> The repository is public, so anyone can read the app's code. Your scan data is not in the repository. It lives on the phone and in your Google Sheet, protected by the sync key. Never commit the sync key.

## 2. Set up the Google Sheet sync

1. Create a new Google Sheet, for example "Scanner data".
2. Open **Extensions → Apps Script**.
3. Delete the starter code, paste in the whole of `apps-script/Code.gs`, and click **Save**.
4. Set the sync key:
   - Click **Project Settings** (the gear on the left).
   - Under **Script properties**, click **Add script property**.
   - Set **Property** to `TOKEN` and **Value** to a long random phrase only you know, for example `harbour-ladder-71-quartz`.
   - Click **Save script properties**.
5. Deploy it:
   - Click **Deploy → New deployment**, then the gear next to "Select type", then **Web app**.
   - Set **Execute as** to **Me** and **Who has access** to **Anyone**.
   - Click **Deploy**, then **Authorize access** and allow it. Google warns that the app isn't verified. Choose **Advanced → Go to (project name)**, because this is your own script.
   - Copy the **Web app URL**. It ends in `/exec`.

"Anyone" means phones can reach the URL without a Google login. Every request still has to carry your sync key, or the script refuses it.

## 3. Connect each phone

1. Open your GitHub Pages link on the phone.
2. Scroll to **Google Sheet sync**.
3. Paste the **Web app URL**, type the **sync key**, then tap **Save and connect**.
4. The status should read "Connected". The Sheet gains these tabs:
   - **Scan Log:** one row per scanned item, with Tag, Device, QR, Barcode, Plan, X %, Y %. The app reads and writes this tab.
   - **Devices:** the device names offered when a pin is dropped, one per row under the **Device** header. Edit, add, remove or reorder them here; phones update within 30 seconds. If the tab is empty, the first phone to connect fills it with its own list. The **Colour** and **Shape** columns set each device's pin (pick from the dropdowns; a `#hex` colour also works). The app's **Options** section is greyed out while connected.
   - **Reference:** the Install No. ↔ Barcode lookup table, shared by every phone. Load it with **Scanner → Load Reference CSV…** in the Sheet, or type or paste into it. Every connected phone uses this tab. The app's own **Load CSV** and **Clear** buttons are greyed out while connected.
   - **Deleted:** a copy of every row removed in the app, with the time it was removed.

Anything scanned before connecting is sent to the Sheet when you connect.

## Loading CSV files from the Sheet

The script adds a **Scanner** menu to the Google Sheet. Reload the Sheet after pasting the script to see it. Google asks for permission the first time you use it.

- **Scanner → Load Reference CSV…** replaces the **Reference** tab. The file needs **Install No.** and **Barcode** columns.
- **Scanner → Load Scan Log CSV…** loads a scan log in the format the app exports (Tag, Device, QR, Barcode, Plan, X, Y). Only **Tag** is required; files without a Device column (older exports) load with Device blank. Choose:
  - **Add:** adds the file's rows below the existing ones. Rows whose Tag, QR or Barcode is already in the log are skipped.
  - **Replace:** the file becomes the whole log. The old rows are copied to the **Deleted** tab first.

Connected phones pick up the change within about 30 seconds. Load files while the phones are online and synced. A phone holding unsent changes can re-add an old row after a Replace.

## 4. Add it to the home screen

- **iPhone (Safari):** open the link, tap **Share**, then **Add to Home Screen**.
- **Android (Chrome):** open the link, tap **⋮**, then **Install app** or **Add to Home screen**.

Open it once with signal after installing, so the offline copy is saved.

---

## Things to know

- **Give each phone its own ID range.** A phone only sees another phone's newest scans when it next syncs, which it does every 30 seconds and after each of its own scans, or not at all with no signal. If both are making IDs from the same Prefix and Start #, they can hand out the same tag. Use a different **Prefix** per phone (for example `A`, `B`), or separate **Start #** ranges. A different **Suffix** also prevents clashes, but phones with the same Prefix share one number sequence (numbers carry on across suffixes), so each phone's numbers will have gaps. If a clash happens anyway, both rows are highlighted red and a warning appears. Fix it by editing one tag.
- **Plan images stay on each phone.** Only the plan *name* and the pin position sync. Load the same plan image on each phone, with the same name, to see everyone's pins. Deleting a plan from one phone keeps the positions. To update a drawing, tap **Add Plan → Replace**: the plan keeps its name and pins. If the new image is a different shape you get a warning first, because the pins would be stretched.
- **Edit in the app, not the Scan Log tab.** The app owns that tab and rewrites it on every change. You can edit the Reference tab, and add your own tabs and formulas.
- **Sharing with a colleague:** give them the Pages link, the Web app URL and the sync key. You all work in the same log.
- **Changing the sync key:** update `TOKEN` in Script properties, then re-enter the new key on each phone.
- **Updating the app:** after changing `index.html`, bump `CACHE` in `sw.js`, so installed phones pick up the new version the next time they open with signal.
- **Plan mode:** tick **Plan mode** in Site Plans to add items without scanning. Each tap on the plan adds a row with the next ID (or the tag you type in the banner) and the selected device; QR and Barcode are left blank.
- **Device while scanning:** once the camera is started, pick a **Device** at the bottom of the Scanner box and each scan is recorded with it. The next tag ID shows under the Scanner heading.
- **Drop mode:** tick **Drop mode** in Site Plans to place rows already in the Scan Log. The first row without a pin is shown in a green banner; tap the plan to place it (choose the device if needed) and the next one is readied. **Skip** moves on to the next row.
- **Lock rotation:** on Android tablets, tap **Lock rotation** in Site Plans to stop the screen turning (in a browser tab it goes fullscreen; tap again or swipe back to unlock). iPads don't allow this for web apps: use Control Centre → Orientation Lock.
- **Device names:** when not connected, edit them in the app's **Options** section. When connected, edit the Sheet's **Devices** tab. When you drop a pin, pick the device in the yellow banner (or *(none)*); the next pin drop starts with the same device.
- **Pin colours and shapes:** each device has its own pin colour and shape, set under its name in **Options** (or in the Devices tab when connected). Rows with no device show just their tag on the plan, with no pin. The PNG export uses the same colours and shapes.
- **Updating the script:** after editing `Code.gs`, go to **Deploy → Manage deployments**, edit the deployment, choose **New version**, and deploy. The URL stays the same.
- **Starting a new job:** **Clear History** and **Import Log** are greyed out while a phone is connected to a Sheet, so one phone can't wipe or replace everyone's log. Use a new Sheet and script for each job, or make a copy of the Sheet to keep a record and then delete the rows in its **Scan Log** tab by hand. To use the buttons, tap **Disconnect this phone** first.

## Developing

Open the folder in VS Code and use **Live Server** ("Go Live"). The camera works at `http://127.0.0.1:5500` on a desktop. Phones need HTTPS, so test the camera on phones via GitHub Pages.
