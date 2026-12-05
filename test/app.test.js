// Chạy script trong index.html với DOM giả và Apps Script giả: thêm, nhận làm, nhận thay, sửa trên bản cũ, mất mạng. Chạy: npm test
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path'), vm = require('vm');
const { load } = require('./fake-sheet.js');

const ROOT = path.join(__dirname, '..');
const SECRET = 'ma-bi-mat-de-test';

function boot(o = {}) {
  const server = load(SECRET);
  const els = {}, timers = [], toasts = [];
  let online = true;
  const el = id => {
    const ls = {};
    return {
      id, value: '', innerHTML: '', textContent: '', hidden: false, open: false, checked: false, dataset: {},
      classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
      setAttribute() {}, focus() {}, showPopover() {}, hidePopover() {},
      addEventListener(t, f) { (ls[t] ||= []).push(f); },
      fire(t, e = {}) { (ls[t] || []).forEach(f => f({ preventDefault() {}, target: this, ...e })); if (this['on' + t]) this['on' + t](e); },
      showModal() { this.open = true; },
      close() { this.open = false; this.fire('close'); },
    };
  };
  const store = { videodb_cfg: JSON.stringify({ user: o.user || 'Tuấn', url: 'https://script.google.com/macros/s/x/exec', secret: SECRET }) };
  const ctx = vm.createContext({
    document: {
      hidden: false,
      querySelector: s => (s === 'dialog[open]' ? ['#edlg', '#sdlg'].map(k => els[k]).find(d => d && d.open) || null : (els[s] ||= el(s))),
      querySelectorAll: () => [],
      addEventListener() {},
    },
    window: { addEventListener() {} }, navigator: {}, history: { replaceState() {} },
    location: { hash: '', href: 'https://x.github.io/video-db/', pathname: '/video-db/', search: '', protocol: 'https:' },
    localStorage: { getItem: k => store[k] ?? null, setItem: (k, v) => (store[k] = String(v)), removeItem: k => delete store[k] },
    setTimeout: f => { timers.push(f); return timers.length; }, clearTimeout() {}, setInterval() {},
    fetch: async (_u, init) => {
      if (!online) throw new TypeError('Failed to fetch');
      const body = server.post(init.body);
      return { json: async () => body };
    },
    AbortSignal, console, Promise, JSON, Date, Math, Object, Array, String, Number, Set, Map, RegExp, Error, TypeError,
    btoa, atob, escape, unescape, encodeURIComponent, decodeURIComponent,
  });
  ctx.globalThis = ctx;
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'core.js'), 'utf8'), ctx);
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const code = html.match(/<script>([\s\S]*)<\/script>/)[1];
  // thông báo nổi: ghi lại để test đọc
  els['#toast'] = Object.assign(el('#toast'), {});
  Object.defineProperty(els['#toast'], 'textContent', { set: v => toasts.push(v), get: () => toasts[toasts.length - 1] || '' });
  vm.runInContext(code, ctx);
  const run = c => vm.runInContext(c, ctx);
  /** chạy hết hẹn giờ và chờ fetch */
  const settle = async () => {
    for (let i = 0; i < 30; i++) {
      while (timers.length) timers.shift()();
      await new Promise(r => setImmediate(r));
    }
  };
  const put = (user, changes) => server.post({ secret: SECRET, user, changes });
  const form = fields => { for (const [k, v] of Object.entries(fields)) els[k].value = v; els['#efrm'].fire('submit'); };
  /** đồng bộ ngay (như bấm nút đồng bộ) rồi chờ xong */
  const refresh = async () => { run('sync()'); await settle(); };
  return { server, els, run, settle, refresh, put, form, toasts, setOnline: v => (online = v), store };
}

test('mở app: tải danh sách; thêm video mới lên máy chủ', async () => {
  const a = boot();
  a.put('Lan', [{ id: 'lan001', base: 0, channel: 'world-ahead', format: 'short', title: 'Robot hình người', status: 'de_xuat' }]);
  await a.refresh();
  assert.equal(a.run('records.length'), 1);
  assert.match(a.els['#list'].innerHTML, /Robot hình người/);
  assert.match(a.els['#syncStatus'].textContent, /Đồng bộ lúc/);

  a.run('openEdit(null)');
  assert.equal(a.els['#edlg'].open, true);
  a.form({ '#eTitle': 'Tàu cao tốc Nhật mũi dài', '#eStatus': 'de_xuat', '#eOwner': '' });
  assert.equal(a.els['#edlg'].open, false);
  assert.match(a.els['#list'].innerHTML, /class="unsent">Tàu cao tốc/, 'hiện ngay, đánh dấu chưa gửi');
  await a.settle();
  const recs = a.put('x', []).records;
  const mine = recs.find(r => r.title === 'Tàu cao tốc Nhật mũi dài');
  assert.ok(mine, 'đã lên máy chủ');
  assert.equal(mine.channel, 'khtv');
  assert.equal(mine.format, 'long');
  assert.equal(mine.created_by, 'Tuấn');
  assert.equal(a.run('pending.length'), 0);
  assert.doesNotMatch(a.els['#list'].innerHTML, /unsent/);
});

test('gõ tiêu đề gần trùng thì cảnh báo, kèm kênh và người làm', async () => {
  const a = boot();
  a.put('Lan', [{ id: 'lan002', base: 0, channel: 'world-ahead', format: 'short', title: 'AI tự sửa lỗi của chính nó', status: 'dang_lam', owner: 'Lan' }]);
  await a.refresh();
  a.run('openEdit(null)');
  a.els['#eTitle'].value = 'AI tự sửa lỗi chính nó';
  a.els['#eTitle'].fire('input');
  assert.equal(a.els['#eDups'].hidden, false);
  assert.match(a.els['#eDups'].innerHTML, /World Ahead.*Đang làm.*Lan/);
});

test('nhận thay video người khác đang làm: phải bấm Lưu hai lần', async () => {
  const a = boot();
  a.put('Lan', [{ id: 'lan003', base: 0, channel: 'khtv', format: 'long', title: 'Chip AI', status: 'dang_lam', owner: 'Lan' }]);
  await a.refresh();
  a.run(`openEdit('lan003')`);
  a.els['#eClaim'].onclick();
  assert.equal(a.els['#eOwner'].value, 'Tuấn');
  a.form({});
  assert.equal(a.els['#eOwned'].hidden, false);
  assert.match(a.els['#eOwned'].innerHTML, /Lan<\/b> đang làm/);
  assert.equal(a.els['#edlg'].open, true, 'chưa lưu');
  a.form({});
  await a.settle();
  assert.equal(a.put('x', []).records[0].owner, 'Tuấn');
});

test('người khác lưu trước trong lúc mình đang sửa: không ghi đè, báo và tải bản mới', async () => {
  const a = boot();
  const v = a.put('Lan', [{ id: 'lan004', base: 0, channel: 'khtv', format: 'long', title: 'Pin thể rắn', status: 'de_xuat' }]).records[0];
  await a.refresh();
  a.run(`openEdit('lan004')`);
  a.put('Lan', [{ id: 'lan004', base: v.updatedAt, notes: 'Lan sửa trước' }]);
  a.form({ '#eNotes': 'Tuấn sửa sau' });
  await a.settle();
  assert.equal(a.put('x', []).records[0].notes, 'Lan sửa trước');
  assert.ok(a.toasts.some(t => /người khác vừa sửa/.test(t)), a.toasts.join(' | '));
  assert.equal(a.run('pending.length'), 0);
  assert.equal(a.run(`records[0].notes`), 'Lan sửa trước');
});

test('mất mạng: giữ thay đổi trên máy, gộp các lần sửa, có mạng thì gửi', async () => {
  const a = boot();
  const v = a.put('Lan', [{ id: 'lan005', base: 0, channel: 'khtv', format: 'short', title: 'Mưa axit', status: 'de_xuat' }]).records[0];
  await a.refresh();
  a.setOnline(false);
  a.run(`openEdit('lan005')`);
  a.form({ '#eNotes': 'lần 1' });
  await a.settle();
  assert.match(a.els['#syncStatus'].textContent, /⚠.*1 chưa gửi/);
  a.run(`openEdit('lan005')`);
  assert.equal(a.els['#eNotes'].value, 'lần 1', 'bảng sửa hiện bản chưa gửi');
  a.form({ '#eNotes': 'lần 2', '#eStatus': 'dang_lam', '#eOwner': 'Tuấn' });
  await a.settle();
  assert.equal(a.run('pending.length'), 1, 'hai lần sửa gộp làm một');
  assert.equal(a.run('pending[0].base'), v.updatedAt, 'giữ bản gốc đã thấy');
  assert.ok(JSON.parse(a.store.videodb_pending).length === 1, 'lưu trên máy, tắt app không mất');
  a.setOnline(true);
  a.run('sync()');
  await a.settle();
  const r = a.put('x', []).records[0];
  assert.equal(r.notes, 'lần 2');
  assert.equal(r.owner, 'Tuấn');
  assert.equal(a.run('pending.length'), 0);
});

test('dữ liệu sai không vào hàng đợi', async () => {
  const a = boot();
  await a.settle();
  a.run('openEdit(null)');
  a.form({ '#eTitle': '   ' });
  assert.equal(a.run('pending.length'), 0);
  assert.ok(a.toasts.some(t => /thiếu tiêu đề/.test(t)));
});
