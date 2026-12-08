/**
 * Scanner & ID Gen V5 – Google Sheet sync backend.
 * Adapted from the Device Tracker sync script (github.com/Kelleco/device-tracker).
 *
 * Paste this into Extensions > Apps Script of the Google Sheet you want to use,
 * set a TOKEN in Project Settings > Script properties, then deploy as a Web app
 * (Execute as: Me, Who has access: Anyone). See README.md for the full steps.
 *
 * Tabs it creates and uses:
 *   Scan Log   – one row per scanned item (the app reads and writes this one)
 *   Reference  – Install No. / Barcode lookup table shared by every phone.
 *                Edit it here, or use Scanner > Load Reference CSV.
 *   Devices    – the device names offered when a pin is dropped (one per row,
 *                under a "Device" header), with each device's pin Colour
 *                (Red, Orange, Yellow, Green, Teal, Blue, Purple, Pink, Brown,
 *                Black, or a #hex code) and Shape (Circle, Square, Triangle,
 *                Diamond, Star). Edit them here; phones update on their next
 *                sync. An empty tab is filled from the first phone.
 *   Deleted    – a copy of every row removed in the app, with the time it was removed
 *
 * All cells are written as plain text so Sheets doesn't turn 00123 into 123
 * or 14:32:01 into a time.
 */

var LOG_HEADERS = ['Tag', 'Device', 'QR (Install No)', 'Barcode', 'Plan', 'X %', 'Y %', 'Time', 'Updated', 'Row ID', 'Order'];
var REF_HEADERS = ['Install No.', 'Barcode'];
var C = { tag: 0, device: 1, qr: 2, barcode: 3, plan: 4, x: 5, y: 6, time: 7, updated: 8, id: 9, order: 10 };
var DEV_HEADERS = ['Device', 'Colour', 'Shape'];
var PIN_COLOURS = ['Red', 'Orange', 'Yellow', 'Green', 'Teal', 'Blue', 'Purple', 'Pink', 'Brown', 'Black'];
var PIN_SHAPES = ['Circle', 'Square', 'Triangle', 'Diamond', 'Star'];
var MAX_DEVICES = 200;
var MAX_REF = 50000;

function doGet(e) {
  return handle_(function () {
    checkToken_(e.parameter.token);
    return readAll_(e.parameter.refHash);
  });
}

function doPost(e) {
  return handle_(function () {
    var req = JSON.parse((e.postData && e.postData.contents) || '{}');
    checkToken_(req.token);
    var lock = LockService.getScriptLock();
    lock.waitLock(20000);
    try {
      applyOps_(Array.isArray(req.ops) ? req.ops : []);
    } finally {
      lock.releaseLock();
    }
    return readAll_(req.refHash);
  });
}

/* ---------- helpers ---------- */

function handle_(fn) {
  var out;
  try {
    out = fn();
    out.ok = true;
  } catch (err) {
    out = { ok: false, error: String(err && err.message || err) };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function checkToken_(token) {
  var want = PropertiesService.getScriptProperties().getProperty('TOKEN');
  if (!want) throw new Error('No TOKEN set in Script properties');
  if (String(token || '') !== want) throw new Error('Wrong sync key');
}

function sheet_(name, headers) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.getRange(1, 1, sh.getMaxRows(), headers.length).setNumberFormat('@');
    sh.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
    sh.setFrozenRows(1);
  } else if (headers.indexOf('Device') >= 0 && headers.indexOf('Tag') >= 0) {
    addDeviceColumn_(sh, headers.indexOf('Tag'));
  }
  return sh;
}

// Sheets made before the Device column existed: insert it after Tag, so the
// old data stays under the right headers.
function addDeviceColumn_(sh, tagIdx) {
  var cols = sh.getLastColumn();
  if (cols < 1) return;
  var head = sh.getRange(1, 1, 1, cols).getValues()[0].map(function (h) { return String(h).trim(); });
  if (head.indexOf('Device') >= 0 || head[tagIdx] !== 'Tag') return;
  sh.insertColumnAfter(tagIdx + 1);
  sh.getRange(1, tagIdx + 2, sh.getMaxRows(), 1).setNumberFormat('@');
  sh.getRange(1, tagIdx + 2).setValue('Device').setFontWeight('bold');
}

// Formula-injection guard on write; undone on read.
function clean_(v, max) {
  var s = String(v == null ? '' : v).slice(0, max || 500);
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}
function raw_(v) {
  if (v instanceof Date) return v.toISOString();
  var s = String(v == null ? '' : v);
  return /^'[=+\-@]/.test(s) ? s.slice(1) : s;
}

function pct_(f) { return (Math.max(0, Math.min(1, Number(f))) * 100).toFixed(3); }

// One Scan Log row (raw values; cleaned when written).
function logRow_(id, b) {
  var placed = b.plan && typeof b.x === 'number' && typeof b.y === 'number' && isFinite(b.x) && isFinite(b.y);
  return [
    String(b.tag || '').slice(0, 100), String(b.device || '').slice(0, 100), String(b.qr || '').slice(0, 200), String(b.barcode || '').slice(0, 200),
    placed ? String(b.plan).slice(0, 60) : '', placed ? pct_(b.x) : '', placed ? pct_(b.y) : '',
    String(b.time || '').slice(0, 20), String(b.updated || '').slice(0, 40) || new Date().toISOString(),
    id, String(Number(b.order) || 0)
  ];
}

function writeRows_(sh, startRow, rows, width) {
  if (!rows.length) return;
  var cleaned = rows.map(function (r) { return r.map(function (v) { return clean_(v, 2000); }); });
  sh.getRange(startRow, 1, cleaned.length, width).setNumberFormat('@').setValues(cleaned);
}

function readLog_(sh) {
  var last = sh.getLastRow();
  if (last < 2) return [];
  return sh.getRange(2, 1, last - 1, LOG_HEADERS.length).getValues()
    .map(function (r) { return r.map(raw_); });
}

function applyOps_(ops) {
  var sh = sheet_('Scan Log', LOG_HEADERS);
  var data = readLog_(sh);
  var oldCount = data.length;
  var byId = {};
  data.forEach(function (r, i) { if (r[C.id]) byId[r[C.id]] = i; });
  var removed = [];

  ops.forEach(function (op) {
    var path = String(op && op.path || '');
    if (path === 'reference') { writeReference_(op.body); return; }
    if (path === 'config/devices') { writeDevices_(op.body); return; }
    if (path === 'config/deviceStyles') { writeDeviceStyles_(op.body); return; }
    var m = path.match(/^rows\/([A-Za-z0-9_-]{1,40})$/);
    if (!m) return;
    var id = m[1], i = byId[id];
    if (op.body === null) {
      if (i !== undefined && data[i]) { removed.push(data[i]); data[i] = null; }
      return;
    }
    if (!op.body || typeof op.body !== 'object') return;
    var values = logRow_(id, op.body);
    if (i !== undefined && data[i]) data[i] = values;
    else { byId[id] = data.length; data.push(values); }
  });

  data = data.filter(Boolean);
  data.sort(function (a, b) { return Number(b[C.order]) - Number(a[C.order]); }); // newest first
  if (oldCount) sh.getRange(2, 1, oldCount, LOG_HEADERS.length).clearContent();
  writeRows_(sh, 2, data, LOG_HEADERS.length);

  if (removed.length) {
    var del = sheet_('Deleted', ['Removed at'].concat(LOG_HEADERS));
    var now = new Date().toISOString();
    writeRows_(del, del.getLastRow() + 1, removed.map(function (r) { return [now].concat(r); }), LOG_HEADERS.length + 1);
  }
}

function writeReference_(pairs) {
  if (!Array.isArray(pairs)) return;
  var rows = pairs.slice(0, MAX_REF)
    .map(function (p) { return [String(p && p[0] || '').trim(), String(p && p[1] || '').trim()]; })
    .filter(function (r) { return r[0] || r[1]; });
  var sh = sheet_('Reference', REF_HEADERS);
  sh.clearContents();
  sh.getRange(1, 1, 1, REF_HEADERS.length).setValues([REF_HEADERS]).setFontWeight('bold');
  writeRows_(sh, 2, rows, REF_HEADERS.length);
}

// Header names are matched loosely so a hand-made Reference tab works too.
function readReference_() {
  var sh = sheet_('Reference', REF_HEADERS);
  var last = sh.getLastRow(), cols = sh.getLastColumn();
  if (last < 2 || cols < 1) return [];
  var values = sh.getRange(1, 1, last, cols).getValues();
  var head = values[0].map(function (h) { return String(h).toLowerCase().replace(/[^a-z]/g, ''); });
  var ci = head.findIndex(function (h) { return h === 'installno' || h === 'installnumber'; });
  var cb = head.indexOf('barcode');
  if (ci < 0 || cb < 0) return [];
  var out = [];
  for (var i = 1; i < values.length; i++) {
    var inst = raw_(values[i][ci]).trim(), bar = raw_(values[i][cb]).trim();
    if (inst || bar) out.push([inst, bar]);
  }
  return out;
}

// The Devices tab, with the Colour and Shape columns added to older tabs and
// dropdowns on them (other values such as #hex codes are still allowed).
function devicesSheet_() {
  var sh = sheet_('Devices', DEV_HEADERS);
  var head = sh.getRange(1, 1, 1, DEV_HEADERS.length).getValues()[0];
  if (String(head[1]).trim() === '' || String(head[2]).trim() === '') {
    sh.getRange(1, 2, 1, 2).setValues([['Colour', 'Shape']]).setFontWeight('bold');
    sh.getRange(1, 2, sh.getMaxRows(), 2).setNumberFormat('@');
  }
  var rows = Math.max(1, sh.getMaxRows() - 1);
  var colRule = sh.getRange(2, 2).getDataValidation();
  if (!colRule) {
    sh.getRange(2, 2, rows, 1).setDataValidation(SpreadsheetApp.newDataValidation()
      .requireValueInList(PIN_COLOURS, true).setAllowInvalid(true).build());
    sh.getRange(2, 3, rows, 1).setDataValidation(SpreadsheetApp.newDataValidation()
      .requireValueInList(PIN_SHAPES, true).setAllowInvalid(true).build());
  }
  return sh;
}

// [name, colour, shape] for each device, first of each name (case-insensitive).
function readDeviceRows_() {
  var sh = devicesSheet_();
  var last = sh.getLastRow();
  if (last < 2) return [];
  var seen = {}, out = [];
  sh.getRange(2, 1, last - 1, 3).getValues().forEach(function (r) {
    var v = raw_(r[0]).trim();
    if (v && !seen[v.toLowerCase()]) { seen[v.toLowerCase()] = 1; out.push([v, raw_(r[1]).trim(), raw_(r[2]).trim()]); }
  });
  return out.slice(0, MAX_DEVICES);
}

function readDevices_(rows) {
  return (rows || readDeviceRows_()).map(function (r) { return r[0]; });
}

// { name: { color, shape } } for devices with a Colour or Shape set.
function readDeviceStyles_(rows) {
  var out = {};
  (rows || readDeviceRows_()).forEach(function (r) { if (r[1] || r[2]) out[r[0]] = { color: r[1], shape: r[2] }; });
  return out;
}

// Only fills an empty Devices tab (a phone seeding it); names edited in the
// Sheet are never overwritten from a phone.
function writeDevices_(list) {
  if (!Array.isArray(list) || readDevices_().length) return;
  var seen = {}, rows = [];
  list.slice(0, MAX_DEVICES).forEach(function (v) {
    v = String(v == null ? '' : v).trim().slice(0, 100);
    if (v && !seen[v.toLowerCase()]) { seen[v.toLowerCase()] = 1; rows.push([v]); }
  });
  writeRows_(devicesSheet_(), 2, rows, 1);
}

// A phone that seeded the tab sends its colours and shapes too. They only fill
// blank Colour/Shape cells, so styles edited in the Sheet are never overwritten.
function writeDeviceStyles_(styles) {
  if (!styles || typeof styles !== 'object' || Array.isArray(styles)) return;
  var sh = devicesSheet_();
  var last = sh.getLastRow();
  if (last < 2) return;
  var lower = {};
  Object.keys(styles).forEach(function (k) { lower[String(k).trim().toLowerCase()] = styles[k]; });
  var range = sh.getRange(2, 1, last - 1, 3);
  var values = range.getValues().map(function (r) { return r.map(raw_); });
  var changed = false;
  values.forEach(function (r) {
    var s = lower[String(r[0]).trim().toLowerCase()];
    if (!s || String(r[1]).trim() || String(r[2]).trim()) return;
    r[1] = String(s.color || '').trim().slice(0, 20);
    r[2] = String(s.shape || '').trim().slice(0, 20);
    changed = true;
  });
  if (changed) writeRows_(sh, 2, values, 3);
}

function hash_(value) {
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, JSON.stringify(value), Utilities.Charset.UTF_8);
  return bytes.map(function (b) { return ('0' + (b & 0xff).toString(16)).slice(-2); }).join('');
}

// Every response carries the full Scan Log. The Reference table is only
// included when it differs from what the phone already has (by hash).
function readAll_(clientRefHash) {
  var rows = [];
  readLog_(sheet_('Scan Log', LOG_HEADERS)).forEach(function (r) {
    var id = r[C.id].trim(), tag = r[C.tag].trim();
    if (!id || !tag) return;
    var row = {
      id: id, order: Number(r[C.order]) || 0, tag: tag, device: r[C.device].trim(), qr: r[C.qr], barcode: r[C.barcode],
      time: r[C.time], updated: r[C.updated]
    };
    var plan = r[C.plan].trim(), x = parseFloat(r[C.x]), y = parseFloat(r[C.y]);
    if (plan && isFinite(x) && isFinite(y)) { row.plan = plan; row.x = x / 100; row.y = y / 100; }
    rows.push(row);
  });
  var ref = readReference_();
  var h = hash_(ref);
  var dev = readDeviceRows_();
  var out = {
    rows: rows, devices: readDevices_(dev), deviceStyles: readDeviceStyles_(dev), refHash: h, serverTime: new Date().toISOString(),
    sheetName: SpreadsheetApp.getActiveSpreadsheet().getName()  // shown on phones next to "Synced"
  };
  if (String(clientRefHash || '') !== h) out.reference = ref;
  return out;
}

/* ---------- Loading CSV files from the Sheet (Scanner menu) ---------- */
// Reload the Sheet after pasting this script to see the Scanner menu.
// Phones pick up the result on their next sync (within about 30 seconds).

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Scanner')
    .addItem('Load Reference CSV…', 'showRefUpload')
    .addItem('Load Scan Log CSV…', 'showLogUpload')
    .addToUi();
}

function showRefUpload() { showUpload_('reference', 'Load Reference CSV'); }
function showLogUpload() { showUpload_('log', 'Load Scan Log CSV'); }

function showUpload_(kind, title) {
  var isLog = kind === 'log';
  var html = '<!DOCTYPE html><html><head><base target="_top"><style>' +
    'body{font-family:Arial,sans-serif;font-size:14px;margin:0;padding:4px}p{margin:0 0 10px}' +
    'label{display:block;margin:6px 0}button{margin-top:12px;padding:6px 14px;font-size:14px}' +
    '#msg{margin-top:12px;white-space:pre-wrap}.err{color:#b91c1c}.ok{color:#15803d}' +
    '</style></head><body>' +
    (isLog
      ? '<p>Choose a scan log CSV, in the format the app exports (Tag, Device, QR, Barcode, Plan, X, Y). Only Tag is required; files without a Device column load with Device blank.</p>' +
        '<label><input type="radio" name="mode" value="add" checked> Add to the existing rows. Rows whose Tag, QR or Barcode is already in the log are skipped.</label>' +
        '<label><input type="radio" name="mode" value="replace"> Replace all rows. The old rows are copied to the Deleted tab.</label>'
      : '<p>Choose a reference CSV with Install No. and Barcode columns. It replaces the Reference tab.</p>') +
    '<input type="file" id="file" accept=".csv,text/csv">' +
    '<div><button id="go">Load</button> <button id="close">Close</button></div>' +
    '<div id="msg"></div>' +
    '<script>' +
    'var KIND=' + JSON.stringify(kind) + ';' +
    'var msg=document.getElementById("msg"),go=document.getElementById("go");' +
    'function show(t,c){msg.textContent=t;msg.className=c||"";}' +
    'document.getElementById("close").onclick=function(){google.script.host.close();};' +
    'go.onclick=function(){' +
    ' var f=document.getElementById("file").files[0];' +
    ' if(!f){show("Choose a CSV file first.","err");return;}' +
    ' go.disabled=true;show("Loading…");' +
    ' var r=new FileReader();' +
    ' r.onerror=function(){go.disabled=false;show("Could not read the file.","err");};' +
    ' r.onload=function(){' +
    '  var run=google.script.run' +
    '   .withSuccessHandler(function(m){go.disabled=false;show(m,"ok");})' +
    '   .withFailureHandler(function(e){go.disabled=false;show(String(e&&e.message||e),"err");});' +
    '  if(KIND==="log")run.importScanLogCsv(String(r.result||""),document.querySelector("input[name=mode]:checked").value);' +
    '  else run.importReferenceCsv(String(r.result||""));' +
    ' };' +
    ' r.readAsText(f);' +
    '};' +
    '</script></body></html>';
  SpreadsheetApp.getUi().showModalDialog(
    HtmlService.createHtmlOutput(html).setWidth(460).setHeight(isLog ? 300 : 200), title);
}

function withLock_(fn) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try { return fn(); } finally { lock.releaseLock(); }
}

// Parse CSV text; headers are lower-cased with punctuation and spaces removed.
function csvTable_(text) {
  var rows = Utilities.parseCsv(String(text || '').replace(/^﻿/, ''));
  if (!rows.length) throw new Error('The file is empty');
  var head = rows[0].map(function (h) { return String(h).toLowerCase().replace(/[^a-z]/g, ''); });
  return { head: head, rows: rows.slice(1) };
}
function col_(head, names) {
  for (var i = 0; i < names.length; i++) { var j = head.indexOf(names[i]); if (j >= 0) return j; }
  return -1;
}
function cell_(r, i) { return i < 0 || r[i] == null ? '' : String(r[i]).trim(); }
function normInstall_(v) {
  var s = String(v == null ? '' : v).trim();
  return /^\d+$/.test(s) ? String(parseInt(s, 10)) : s;
}

// Called from the upload dialog: replaces the Reference tab.
function importReferenceCsv(text) {
  var t = csvTable_(text);
  var ci = col_(t.head, ['installno', 'installnumber']), cb = col_(t.head, ['barcode']);
  if (ci < 0 || cb < 0) throw new Error('The CSV needs "Install No." and "Barcode" columns');
  var pairs = t.rows.map(function (r) { return [cell_(r, ci), cell_(r, cb)]; })
    .filter(function (p) { return p[0] || p[1]; });
  withLock_(function () { writeReference_(pairs); });
  var n = Math.min(pairs.length, MAX_REF);
  return 'Loaded ' + n + ' reference record' + (n === 1 ? '' : 's') +
    (pairs.length > MAX_REF ? ' (only the first ' + MAX_REF + ')' : '') + '. Phones update within 30 seconds.';
}

// Called from the upload dialog: adds to, or replaces, the Scan Log.
function importScanLogCsv(text, mode) {
  var replace = mode === 'replace';
  var t = csvTable_(text);
  var ct = col_(t.head, ['tag']), cq = col_(t.head, ['qr', 'qrinstallno']), cb = col_(t.head, ['barcode']);
  var cd = col_(t.head, ['device']), cp = col_(t.head, ['plan']), cx = col_(t.head, ['x']), cy = col_(t.head, ['y']);
  if (ct < 0) throw new Error('The CSV needs a "Tag" column');

  return withLock_(function () {
    var existing = readLog_(sheet_('Scan Log', LOG_HEADERS));
    var tags = {}, qrs = {}, bars = {}, ops = [], minOrder = Infinity, removed = 0;
    function remember(tag, qr, bar) {
      if (tag) tags[tag] = 1;
      if (qr && qr !== 'NF' && qr !== 'NOT FOUND') qrs[normInstall_(qr)] = 1;
      if (bar && bar !== 'NOT FOUND') bars[bar] = 1;
    }
    existing.forEach(function (r) {
      var id = r[C.id].trim();
      if (replace) {
        if (/^[A-Za-z0-9_-]{1,40}$/.test(id)) { ops.push({ path: 'rows/' + id, body: null }); removed++; }
        return;
      }
      remember(r[C.tag].trim(), r[C.qr].trim(), r[C.barcode].trim());
      var o = Number(r[C.order]);
      if (isFinite(o)) minOrder = Math.min(minOrder, o);
    });

    var base = replace || !isFinite(minOrder) ? Date.now() : minOrder - 1;
    var stamp = Date.now().toString(36), now = new Date().toISOString();
    var added = 0, skipped = 0;
    t.rows.forEach(function (r) {
      if (!r.some(function (v) { return String(v).trim(); })) return; // blank line
      var tag = cell_(r, ct);
      // Blank QR/Barcode stay blank (plan-mode rows); an old 'NOT FOUND' QR becomes NF.
      var qr = cell_(r, cq), bar = cell_(r, cb);
      if (qr === 'NOT FOUND') qr = 'NF';
      var nq = qr && qr !== 'NF' ? normInstall_(qr) : '';
      if (!tag || tags[tag] || (nq && qrs[nq]) || (bar && bar !== 'NOT FOUND' && bars[bar])) { skipped++; return; }
      remember(tag, qr, bar);
      var body = { tag: tag, device: cell_(r, cd), qr: qr, barcode: bar, time: '', updated: now, order: base - added };
      var plan = cell_(r, cp), x = parseFloat(cell_(r, cx)), y = parseFloat(cell_(r, cy));
      if (plan && isFinite(x) && isFinite(y)) { body.plan = plan; body.x = x / 100; body.y = y / 100; }
      var id = 'r' + stamp + Math.random().toString(36).slice(2, 6) + added.toString(36);
      ops.push({ path: 'rows/' + id, body: body });
      added++;
    });

    applyOps_(ops);
    return 'Loaded ' + added + ' row' + (added === 1 ? '' : 's') +
      (skipped ? ' (' + skipped + ' skipped: blank or duplicate Tag, QR or Barcode)' : '') +
      (replace ? '. ' + removed + ' old row' + (removed === 1 ? '' : 's') + ' copied to the Deleted tab' : '') +
      '. Phones update within 30 seconds.';
  });
}
