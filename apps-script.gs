/**
 * Máy chủ của danh sách video chung (kênh KHTV + World Ahead). Dán vào Apps Script của một Google Sheet MỚI, đặt SECRET, rồi
 * Triển khai → Ứng dụng web: "Thực thi với tư cách: Tôi", "Người có quyền truy cập: Bất kỳ ai". Hướng dẫn đủ: README.md.
 *
 * Tab "videos": dòng 1 là tên trường, mỗi dòng sau là một video. Mở sheet ra đọc và lọc bằng mắt được; sửa tay một ô thì
 * onEdit ghi lại `updatedAt` để app và lệnh `db` biết. Cột lạ do người thêm vào được giữ nguyên.
 *
 * @OnlyCurrentDoc
 */

// Đổi thành chuỗi riêng (từ 12 ký tự) TRƯỚC khi triển khai. Đừng lưu mã thật vào file trên máy (test chặn điều này).
const SECRET = '';

const SHEET = 'videos';
// Giữ khớp core.js (test kiểm)
const FIELDS = ['id', 'channel', 'format', 'title', 'description', 'status', 'owner', 'slug', 'publish_at', 'platforms',
  'youtube_url', 'facebook_url', 'sources', 'notes', 'created_by', 'created_at', 'updated_by', 'updatedAt', 'deleted'];
const EDITABLE = ['channel', 'format', 'title', 'description', 'status', 'owner', 'slug', 'publish_at', 'platforms',
  'youtube_url', 'facebook_url', 'sources', 'notes', 'deleted'];
const CHANNELS = ['khtv', 'world-ahead'];
const FORMATS = ['long', 'short'];
const STATUSES = ['de_xuat', 'dang_lam', 'dang_review', 'chua_dang', 'da_len_lich', 'da_dang', 'bo'];
const HOLD = ['dang_lam', 'dang_review', 'chua_dang', 'da_len_lich'];
const PLATFORMS = ['yt', 'fb', 'tiktok'];

/**
 * Một lệnh duy nhất: { secret, user, changes: [{ id, base, force?, ...trường sửa }] } → { records, saved, conflicts, now }.
 * `base` = updatedAt của bản người sửa đã thấy (0 nếu là video mới). Bản trên sheet đã đổi sau đó → xung đột "stale", không ghi.
 * Đổi người làm của video người khác đang giữ (HOLD) → xung đột "owned", trừ khi force.
 */
function doPost(e) {
  if (SECRET.length < 12) return reply_({ error: 'SECRET trong script phải dài từ 12 ký tự' });
  let req;
  try {
    req = JSON.parse(e.postData.contents);
  } catch (_) {
    return reply_({ error: 'Yêu cầu không phải JSON' });
  }
  if (req.secret !== SECRET) return reply_({ error: 'Sai mã bí mật' });
  // Khoá để hai máy gửi cùng lúc không ghi đè nhau, và để kiểm "stale" / "owned" là đúng
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const out = sync_(Array.isArray(req.changes) ? req.changes : [], String(req.user || '').trim().slice(0, 40));
    SpreadsheetApp.flush(); // ghi xong rồi mới nhả khoá
    return reply_(out);
  } finally {
    lock.releaseLock();
  }
}

/** GET chỉ để thử địa chỉ, không trả dữ liệu */
function doGet() {
  return reply_({ ok: true, app: 'video-db' });
}

function sync_(changes, user) {
  const t = table_();
  const now = Date.now();
  const saved = [];
  const conflicts = [];
  for (const c of changes) {
    if (!c || typeof c !== 'object') continue;
    const i = t.index[c.id];
    const cur = i === undefined ? null : t.recs[i];
    if (cur && Number(cur.updatedAt || 0) !== Number(c.base || 0)) {
      conflicts.push({ id: c.id, reason: 'stale', current: cur });
      continue;
    }
    const rec = Object.assign({}, cur || { id: String(c.id || ''), created_by: user, created_at: new Date(now).toISOString() });
    for (const k of EDITABLE) if (k in c) rec[k] = k === 'deleted' ? (c[k] && c[k] !== '0' ? '1' : '') : String(c[k] == null ? '' : c[k]).trim();
    if (!rec.status) rec.status = 'de_xuat';
    const bad = invalid_(rec);
    if (bad) {
      conflicts.push({ id: c.id, reason: 'invalid', message: bad, current: cur });
      continue;
    }
    if (cur && !c.force && cur.owner && rec.owner !== cur.owner && HOLD.indexOf(cur.status) >= 0 && !cur.deleted) {
      conflicts.push({ id: c.id, reason: 'owned', current: cur });
      continue;
    }
    rec.updated_by = user;
    rec.updatedAt = now;
    write_(t, rec, i);
    saved.push(rec.id);
  }
  return { records: t.recs, saved: saved, conflicts: conflicts, now: now };
}

function invalid_(r) {
  if (!/^[a-z0-9]{4,12}$/.test(String(r.id || ''))) return 'id phải là 4–12 chữ thường hoặc số';
  if (!String(r.title || '').trim()) return 'thiếu tiêu đề';
  if (CHANNELS.indexOf(r.channel) < 0) return 'kênh phải là ' + CHANNELS.join(' / ');
  if (FORMATS.indexOf(r.format) < 0) return 'loại video phải là ' + FORMATS.join(' / ');
  if (STATUSES.indexOf(r.status) < 0) return 'trạng thái phải là ' + STATUSES.join(' / ');
  if (r.publish_at && !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(r.publish_at)) return 'lịch đăng phải dạng "YYYY-MM-DD HH:mm" (giờ VN)';
  const bad = String(r.platforms || '').split(',').map(function (s) { return s.trim(); }).filter(function (p) { return p && PLATFORMS.indexOf(p) < 0; });
  if (bad.length) return 'nền tảng không biết: ' + bad.join(', ') + ' (dùng ' + PLATFORMS.join(', ') + ')';
  return '';
}

/** đọc cả tab: tên cột, các dòng (giữ nguyên cột lạ), bản ghi, chỉ số id → vị trí */
function table_() {
  const sh = sheet_();
  const values = sh.getDataRange().getValues();
  const head = values[0].map(String);
  const rows = values.slice(1);
  const recs = [];
  const index = {};
  const keep = [];
  const at = []; // số dòng thật trên sheet của từng bản ghi (dòng trống ở giữa bị bỏ qua)
  rows.forEach(function (row, n) {
    const r = {};
    head.forEach(function (h, j) {
      if (FIELDS.indexOf(h) >= 0) r[h] = cell_(row[j]);
    });
    if (!r.id) return; // dòng trống
    r.updatedAt = Number(r.updatedAt) || 0;
    index[r.id] = recs.length;
    recs.push(r);
    keep.push(row);
    at.push(n + 2);
  });
  return { sh: sh, head: head, rows: keep, recs: recs, index: index, at: at };
}

/** ô gõ tay ở dòng chưa định dạng chữ có thể thành ngày: đổi lại "YYYY-MM-DD HH:mm" giờ VN */
function cell_(v) {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return Utilities.formatDate(v, 'Asia/Ho_Chi_Minh', 'yyyy-MM-dd HH:mm');
  return String(v);
}

/** ghi một bản ghi: sửa đúng dòng của nó, hoặc thêm dòng cuối */
function write_(t, rec, i) {
  const row = t.head.map(function (h, j) {
    if (FIELDS.indexOf(h) < 0) return i === undefined ? '' : t.rows[i][j];
    return h === 'updatedAt' ? String(rec.updatedAt) : rec[h] === undefined ? '' : rec[h];
  });
  let line;
  if (i === undefined) {
    line = t.sh.getLastRow() + 1;
    t.index[rec.id] = t.recs.length;
    t.recs.push(rec);
    t.rows.push(row);
    t.at.push(line);
  } else {
    line = t.at[i];
    t.recs[i] = rec;
    t.rows[i] = row;
  }
  const range = t.sh.getRange(line, 1, 1, t.head.length);
  range.setNumberFormat('@'); // chữ thuần: "2026-12-10 19:00" không bị Sheets đổi thành ngày
  range.setValues([row]);
}

/** tab "videos", tạo nếu chưa có; thêm cột còn thiếu và ô chọn cho kênh / loại / trạng thái */
function sheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = ss.getSheetByName(SHEET) || ss.insertSheet(SHEET);
  const n = sh.getLastColumn();
  const head = n ? sh.getRange(1, 1, 1, n).getValues()[0].map(String) : [];
  const missing = FIELDS.filter(function (f) { return head.indexOf(f) < 0; });
  if (!missing.length) return sh;
  const all = head.filter(function (h) { return h !== ''; }).concat(missing);
  sh.getRange(1, 1, 1, all.length).setValues([all]);
  sh.setFrozenRows(1);
  const lists = { channel: CHANNELS, format: FORMATS, status: STATUSES };
  Object.keys(lists).forEach(function (k) {
    const col = all.indexOf(k) + 1;
    const rule = SpreadsheetApp.newDataValidation().requireValueInList(lists[k], true).setAllowInvalid(false).build();
    sh.getRange(2, col, Math.max(sh.getMaxRows() - 1, 1), 1).setDataValidation(rule);
  });
  sh.getRange(2, 1, Math.max(sh.getMaxRows() - 1, 1), all.length).setNumberFormat('@');
  return sh;
}

/** Sửa tay trên sheet → ghi lại updatedAt, để app thấy bản mới và lượt sửa đang mở trên app biết mình đã cũ */
function onEdit(e) {
  const sh = e.range.getSheet();
  if (sh.getName() !== SHEET || e.range.getRow() < 2) return;
  const n = sh.getLastColumn();
  const head = sh.getRange(1, 1, 1, n).getValues()[0].map(String);
  const col = head.indexOf('updatedAt') + 1;
  const by = head.indexOf('updated_by') + 1;
  if (!col) return;
  const rows = e.range.getNumRows();
  // đang sửa chính cột updatedAt thì thôi, kẻo ghi đè giá trị người vừa gõ
  if (e.range.getColumn() <= col && col < e.range.getColumn() + e.range.getNumColumns()) return;
  const now = String(Date.now());
  sh.getRange(e.range.getRow(), col, rows, 1).setNumberFormat('@').setValues(Array(rows).fill([now]));
  if (by) sh.getRange(e.range.getRow(), by, rows, 1).setValues(Array(rows).fill(['sheet']));
}

function reply_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
