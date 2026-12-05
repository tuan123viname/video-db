// apps-script.gs trên Google Sheet giả. Chạy: npm test
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path');
const { load } = require('./fake-sheet.js');
const Core = require('../core.js');

const SECRET = 'ma-bi-mat-de-test';
const base = { channel: 'khtv', format: 'long', title: 'AI tự sửa lỗi của chính nó', status: 'de_xuat' };
const mk = (s, user, changes) => s.post({ secret: SECRET, user, changes });

test('từ chối khi chưa đặt SECRET, sai mã, hay không phải JSON', () => {
  assert.match(load('').post({}).error, /12 ký tự/);
  const s = load(SECRET);
  assert.match(s.post({ secret: 'sai' }).error, /Sai mã/);
  assert.match(s.post('không phải json').error, /JSON/);
});

test('danh sách trường, trạng thái, kênh khớp core.js', () => {
  const { ctx } = load(SECRET);
  const pick = n => require('vm').runInContext(`JSON.stringify(${n})`, ctx);
  assert.equal(pick('FIELDS'), JSON.stringify(Core.FIELDS));
  assert.equal(pick('EDITABLE'), JSON.stringify(Core.EDITABLE));
  assert.equal(pick('STATUSES'), JSON.stringify(Object.keys(Core.STATUSES)));
  assert.equal(pick('CHANNELS'), JSON.stringify(Object.keys(Core.CHANNELS)));
  assert.equal(pick('FORMATS'), JSON.stringify(Object.keys(Core.FORMATS)));
  assert.equal(pick('HOLD'), JSON.stringify(Core.HOLD));
  assert.equal(pick('PLATFORMS'), JSON.stringify(Object.keys(Core.PLATFORMS)));
});

test('thêm, đọc, sửa; mỗi trường một cột, chữ thuần', () => {
  const s = load(SECRET);
  const r1 = mk(s, 'Tuấn', [{ id: 'aaaa11', base: 0, ...base, publish_at: '2026-12-10 19:00' }]);
  assert.deepEqual(r1.saved, ['aaaa11']);
  const rec = r1.records[0];
  assert.equal(rec.created_by, 'Tuấn');
  assert.equal(rec.updated_by, 'Tuấn');
  assert.ok(rec.updatedAt > 0);

  const sh = s.sheets.videos;
  assert.deepEqual(sh.grid[0], Core.FIELDS, 'dòng 1 là tên trường');
  const col = f => Core.FIELDS.indexOf(f);
  assert.equal(sh.grid[1][col('title')], base.title);
  assert.equal(sh.grid[1][col('publish_at')], '2026-12-10 19:00');
  assert.ok(sh.fmt.has(`2,${col('publish_at') + 1}`), 'ô lịch đăng là chữ thuần, Sheets không đổi thành ngày');

  const r2 = mk(s, 'Lan', [{ id: 'aaaa11', base: rec.updatedAt, status: 'dang_lam', owner: 'Lan' }]);
  assert.deepEqual(r2.saved, ['aaaa11']);
  const now = r2.records[0];
  assert.equal(now.title, base.title, 'trường không gửi thì giữ nguyên');
  assert.equal(now.owner, 'Lan');
  assert.equal(now.created_by, 'Tuấn');
  assert.ok(now.updatedAt > rec.updatedAt);
  assert.equal(sh.grid.length, 2, 'sửa đúng dòng cũ, không thêm dòng');
  assert.equal(mk(s, 'Lan', []).records.length, 1, 'gửi rỗng = chỉ đọc');
});

test('bản đã cũ (stale) không ghi đè, trả bản hiện tại', () => {
  const s = load(SECRET);
  const v1 = mk(s, 'A', [{ id: 'bbbb22', base: 0, ...base }]).records[0];
  mk(s, 'A', [{ id: 'bbbb22', base: v1.updatedAt, notes: 'A sửa' }]);
  const r = mk(s, 'B', [{ id: 'bbbb22', base: v1.updatedAt, notes: 'B sửa trên bản cũ' }]);
  assert.deepEqual(r.saved, []);
  assert.equal(r.conflicts[0].reason, 'stale');
  assert.equal(r.records[0].notes, 'A sửa');
  // tạo trùng id đã có
  assert.equal(mk(s, 'B', [{ id: 'bbbb22', base: 0, ...base }]).conflicts[0].reason, 'stale');
});

test('hai người cùng nhận một video: người sau bị từ chối', () => {
  const s = load(SECRET);
  const v = mk(s, 'A', [{ id: 'cccc33', base: 0, ...base }]).records[0];
  assert.deepEqual(mk(s, 'A', [{ id: 'cccc33', base: v.updatedAt, owner: 'A', status: 'dang_lam' }]).saved, ['cccc33']);
  const b = mk(s, 'B', [{ id: 'cccc33', base: v.updatedAt, owner: 'B', status: 'dang_lam' }]);
  assert.equal(b.conflicts[0].reason, 'stale', 'B đọc cùng bản với A → bản cũ');
  const cur = b.records[0];
  const b2 = mk(s, 'B', [{ id: 'cccc33', base: cur.updatedAt, owner: 'B' }]);
  assert.equal(b2.conflicts[0].reason, 'owned', 'đọc lại rồi nhận thay vẫn bị chặn');
  assert.equal(b2.records[0].owner, 'A');
  assert.equal(mk(s, 'B', [{ id: 'cccc33', base: cur.updatedAt, notes: 'góp ý' }]).saved[0], 'cccc33', 'sửa trường khác thì được');
  const after = mk(s, 'B', []).records[0];
  assert.deepEqual(mk(s, 'B', [{ id: 'cccc33', base: after.updatedAt, owner: 'B', force: true }]).saved, ['cccc33'], 'force = đã thống nhất');
});

test('dữ liệu sai bị từ chối với lý do', () => {
  const s = load(SECRET);
  const bad = [
    [{ id: 'dd', ...base }, /id/],
    [{ id: 'dddd44', ...base, title: ' ' }, /tiêu đề/],
    [{ id: 'dddd44', ...base, channel: 'vtv' }, /kênh/],
    [{ id: 'dddd44', ...base, format: 'reel' }, /loại video/],
    [{ id: 'dddd44', ...base, status: 'xong' }, /trạng thái/],
    [{ id: 'dddd44', ...base, publish_at: '10/12/2026' }, /lịch đăng/],
    [{ id: 'dddd44', ...base, platforms: 'yt,zalo' }, /zalo/],
  ];
  for (const [c, re] of bad) {
    const r = mk(s, 'A', [{ base: 0, ...c }]);
    assert.equal(r.conflicts[0].reason, 'invalid');
    assert.match(r.conflicts[0].message, re);
  }
  assert.equal(mk(s, 'A', []).records.length, 0);
});

test('xoá là đánh dấu; cột lạ người thêm vào được giữ', () => {
  const s = load(SECRET);
  const v = mk(s, 'A', [{ id: 'eeee55', base: 0, ...base }]).records[0];
  const sh = s.sheets.videos;
  const extra = Core.FIELDS.length; // cột người thêm sau cùng
  sh.getRange(1, extra + 1).setValues([['ghi chú riêng']]);
  sh.getRange(2, extra + 1).setValues([['giữ tôi lại']]);
  const d = mk(s, 'A', [{ id: 'eeee55', base: v.updatedAt, deleted: true }]);
  assert.equal(d.records[0].deleted, '1');
  assert.equal(sh.grid[1][extra], 'giữ tôi lại');
  assert.equal(d.records[0]['ghi chú riêng'], undefined, 'cột lạ không lọt vào bản ghi');
});

test('sửa tay trên sheet: onEdit ghi lại updatedAt, lượt sửa trên bản cũ thành stale', () => {
  const s = load(SECRET);
  const v = mk(s, 'A', [{ id: 'ffff66', base: 0, ...base }]).records[0];
  s.edit(2, Core.FIELDS.indexOf('status') + 1, 'dang_review');
  const now = mk(s, 'A', []).records[0];
  assert.equal(now.status, 'dang_review');
  assert.ok(now.updatedAt > v.updatedAt);
  assert.equal(now.updated_by, 'sheet');
  assert.equal(mk(s, 'A', [{ id: 'ffff66', base: v.updatedAt, notes: 'x' }]).conflicts[0].reason, 'stale');
});

test('ô ngày gõ tay được đọc lại thành "YYYY-MM-DD HH:mm"; dòng trống ở giữa bị bỏ qua', () => {
  const s = load(SECRET);
  mk(s, 'A', [{ id: 'gggg77', base: 0, ...base }, { id: 'hhhh88', base: 0, ...base, title: 'Robot hình người' }]);
  const sh = s.sheets.videos;
  const D = require('vm').runInContext('Date', s.ctx);
  sh.grid[1][Core.FIELDS.indexOf('publish_at')] = new D(Date.UTC(2026, 11, 10, 12, 0));
  sh.grid.splice(2, 0, Core.FIELDS.map(() => '')); // chèn dòng trống
  const r = mk(s, 'A', []);
  assert.equal(r.records.find(x => x.id === 'gggg77').publish_at, '2026-12-10 19:00');
  const h = r.records.find(x => x.id === 'hhhh88');
  assert.deepEqual(mk(s, 'A', [{ id: 'hhhh88', base: h.updatedAt, notes: 'sau dòng trống' }]).saved, ['hhhh88']);
  assert.equal(sh.grid[3][Core.FIELDS.indexOf('notes')], 'sau dòng trống', 'ghi đúng dòng 4, không đè dòng trống');
});

test('file trên máy không chứa mã thật', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'apps-script.gs'), 'utf8');
  assert.ok(src.includes("const SECRET = '';"));
});
