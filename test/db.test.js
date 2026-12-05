// db.mjs nói chuyện với apps-script.gs giả. Chạy: npm test
const test = require('node:test'), assert = require('node:assert/strict');
const { load } = require('./fake-sheet.js');

const SECRET = 'ma-bi-mat-de-test';

async function setup() {
  const { main } = await import('../db.mjs');
  const server = load(SECRET);
  const fetch = async (_url, init) => {
    const body = JSON.stringify(server.post(init.body));
    return { status: 200, text: async () => body };
  };
  /** chạy lệnh như một người; trả { code, out, err } */
  const as = user => async (...argv) => {
    const out = [], err = [];
    const code = await main(argv, {
      fetch, out: s => out.push(s), err: s => err.push(s),
      env: { VIDEO_DB_URL: 'https://script.google.com/macros/s/x/exec', VIDEO_DB_SECRET: SECRET, VIDEO_DB_USER: user },
    });
    return { code, out: out.join('\n'), err: err.join('\n') };
  };
  return { server, tuan: as('Tuấn'), lan: as('Lan') };
}

test('thêm → todo → nhận → người khác nhận bị chặn → đặt trạng thái theo slug', async () => {
  const { tuan, lan } = await setup();
  const a = await tuan('add', '--channel=khtv', '--format=long', '--title=AI tự sửa lỗi của chính nó');
  assert.equal(a.code, 0, a.err);
  const id = a.out.match(/Đã thêm (\w+)/)[1];

  const dup = await lan('add', '--channel=world-ahead', '--format=short', '--title=AI tự sửa lỗi chính nó');
  assert.equal(dup.code, 1);
  assert.match(dup.err, /gần trùng/);
  assert.equal((await lan('add', '--channel=world-ahead', '--format=short', '--title=AI tự sửa lỗi chính nó', '--force')).code, 0);

  const todo = await lan('todo', '--channel=khtv');
  assert.match(todo.out, /AI tự sửa lỗi của chính nó/);
  assert.doesNotMatch(todo.out, /world/i);

  const c = await tuan('claim', id.slice(0, 4), '--slug=ai-tu-sua-loi');
  assert.equal(c.code, 0, c.err);
  assert.match(c.out, /Tuấn nhận làm/);
  assert.doesNotMatch((await lan('todo')).out, /của chính nó/, 'đã có người nhận thì không còn trong todo');

  const c2 = await lan('claim', 'ai-tu-sua-loi');
  assert.equal(c2.code, 1);
  assert.match(c2.err, /Tuấn đang làm/);

  const s = await tuan('set', 'ai-tu-sua-loi', 'status=da_len_lich', 'publish_at=2026-12-10 19:00', 'platforms=yt,fb');
  assert.equal(s.code, 0, s.err);
  const show = await lan('show', id, '--json');
  const rec = JSON.parse(show.out);
  assert.equal(rec.status, 'da_len_lich');
  assert.equal(rec.publish_at, '2026-12-10 19:00');
  assert.equal(rec.owner, 'Tuấn');

  const mine = await tuan('list', '--owner=me');
  assert.match(mine.out, /Đã lên lịch \(1\)/);
  assert.match(mine.out, /Tuấn \(bạn\)/);
});

test('lỗi rõ ràng: thiếu cấu hình, dữ liệu sai, không thấy video, kiểm trùng', async () => {
  const { main } = await import('../db.mjs');
  const errs = [];
  assert.equal(await main(['list'], { env: {}, err: s => errs.push(s), out() {} }), 2);
  assert.match(errs[0], /VIDEO_DB_URL/);

  const { tuan } = await setup();
  assert.match((await tuan('add', '--channel=khtv', '--format=dai', '--title=x')).err, /loại video/);
  assert.match((await tuan('set', 'khongco', 'status=bo')).err, /không thấy/);
  assert.match((await tuan('set', 'x', 'mau=do')).err, /trường sửa được/);
  assert.match((await tuan('check', 'Robot hình người')).out, /Không thấy/);
  await tuan('add', '--channel=khtv', '--format=short', '--title=Robot hình người làm việc nhà');
  assert.match((await tuan('check', 'Robot hình người làm việc nhà')).out, /Có thể trùng/);
});
