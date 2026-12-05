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
 *                Edit it here, or load a CSV in the app to replace it.
 *   Deleted    – a copy of every row removed in the app, with the time it was removed
 *
 * All cells are written as plain text so Sheets doesn't turn 00123 into 123
 * or 14:32:01 into a time.
 */

var LOG_HEADERS = ['Tag', 'QR (Install No)', 'Barcode', 'Plan', 'X %', 'Y %', 'Time', 'Updated', 'Row ID', 'Order'];
var REF_HEADERS = ['Install No.', 'Barcode'];
var C = { tag: 0, qr: 1, barcode: 2, plan: 3, x: 4, y: 5, time: 6, updated: 7, id: 8, order: 9 };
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
  }
  return sh;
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
    String(b.tag || '').slice(0, 100), String(b.qr || '').slice(0, 200), String(b.barcode || '').slice(0, 200),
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
      id: id, order: Number(r[C.order]) || 0, tag: tag, qr: r[C.qr], barcode: r[C.barcode],
      time: r[C.time], updated: r[C.updated]
    };
    var plan = r[C.plan].trim(), x = parseFloat(r[C.x]), y = parseFloat(r[C.y]);
    if (plan && isFinite(x) && isFinite(y)) { row.plan = plan; row.x = x / 100; row.y = y / 100; }
    rows.push(row);
  });
  var ref = readReference_();
  var h = hash_(ref);
  var out = { rows: rows, refHash: h, serverTime: new Date().toISOString() };
  if (String(clientRefHash || '') !== h) out.reference = ref;
  return out;
}
