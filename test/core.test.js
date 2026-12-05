// core.js: kiểm bản ghi, so chủ đề gần trùng, hàng đợi, lọc, nhóm. Chạy: npm test
const test = require('node:test'), assert = require('node:assert/strict');
const Core = require('../core.js');

const ok = { id: 'abcd12', channel: 'khtv', format: 'short', title: 'x', status: 'de_xuat' };

test('invalid', () => {
  assert.equal(Core.invalid(ok), '');
  assert.equal(Core.invalid({ ...ok, publish_at: '2026-12-10 19:00', platforms: 'yt,fb' }), '');
  assert.match(Core.invalid({ ...ok, format: '' }), /loại video/);
  assert.match(Core.invalid({ ...ok, publish_at: '2026-12-10T19:00' }), /lịch đăng/);
});

test('newId: không trùng, không toàn số', () => {
  const taken = new Set();
  for (let i = 0; i < 2000; i++) {
    const id = Core.newId(taken);
    assert.match(id, Core.ID_RE);
    assert.ok(!/^\d+$/.test(id));
    assert.ok(!taken.has(id));
    taken.add(id);
  }
});

test('normalize bỏ dấu tiếng Việt và đ', () => {
  assert.equal(Core.normalize('Đường đến SAO HỎA!'), 'duong den sao hoa');
});

test('similarity: cùng chủ đề cao, khác chủ đề thấp', () => {
  const s = Core.similarity;
  assert.equal(s('AI tự sửa mình', 'AI TỰ SỬA MÌNH'), 1);
  assert.ok(s('AI tự sửa mình', 'AI tự sửa lỗi của mình') >= 0.6);
  assert.ok(s('AI tự sửa mình', 'AI thiết kế chip') < 0.3);
  assert.ok(s('Du lịch không cần ngoại ngữ', 'Đi du lịch mà không cần biết ngoại ngữ') >= 0.6);
  assert.ok(s('Nvidia và SpaceX lên vũ trụ', 'Tàu ngầm hạt nhân') < 0.2);
  assert.equal(s('', 'x'), 0);
});

test('similar: tìm cả theo slug, bỏ bản đã xoá và chính nó', () => {
  const recs = [
    { id: 'a1', title: 'Đi đâu cũng hiểu', slug: 'du-lich-khong-can-ngoai-ngu' },
    { id: 'a2', title: 'Du lịch không cần ngoại ngữ', deleted: '1' },
    { id: 'a3', title: 'Du lịch không cần ngoại ngữ' },
    { id: 'a4', title: 'Chip AI của Amazon' },
  ];
  const hits = Core.similar('du lịch không cần ngoại ngữ', recs, { exceptId: 'a3' });
  assert.deepEqual(hits.map(h => h.rec.id), ['a1']);
});

test('similar: từ hiếm nặng hơn từ phổ biến ("AI", "vì sao")', () => {
  const recs = [
    { id: 'b1', title: 'Vì sao Nvidia, ông vua GPU, lại đi làm CPU?' },
    { id: 'b2', title: 'Cuộc chiến chip AI: Amazon tung át chủ bài mới đấu Nvidia' },
    { id: 'b3', title: 'Vì sao AI cần nhiều điện?' },
    { id: 'b4', title: 'Vì sao AI hay nói bạn đúng?' },
    { id: 'b5', title: 'AI có thể tạo ra cả một thế giới?' },
    { id: 'b6', title: 'Khi AI tự thiết kế bộ não cho chính nó' },
    // đệm như danh sách thật: "vì sao", "AI" có ở rất nhiều tiêu đề
    ...['điện thoại', 'máy bay', 'robot', 'trời xanh', 'pin', 'lượng tử', 'Sao Hoả', 'mạng xã hội', 'vệ tinh', 'xe tự lái', 'ngân hàng', 'trường học']
      .map((x, i) => ({ id: 'f' + i, title: (i % 2 ? 'Vì sao ' : 'AI và ') + x + (i % 3 ? ' của AI' : '') })),
  ];
  assert.deepEqual(Core.similar('Nvidia làm CPU cho AI agent', recs).map(h => h.rec.id)[0], 'b1');
  assert.deepEqual(Core.similar('Vì sao AI', recs), [], 'chỉ toàn từ phổ biến thì không báo');
  assert.deepEqual(Core.similar('Nvidia', recs), [], 'một từ chung chưa đủ');
});

test('queue: sửa nhiều lần trước khi gửi thì gộp, giữ base đầu', () => {
  let q = [];
  q = Core.queue(q, { id: 'x', base: 5, title: 'A' });
  q = Core.queue(q, { id: 'y', base: 0, title: 'B' });
  q = Core.queue(q, { id: 'x', base: 9, notes: 'n', force: true });
  assert.deepEqual(q, [{ id: 'x', base: 5, title: 'A', notes: 'n', force: true }, { id: 'y', base: 0, title: 'B' }]);
});

test('filter + groups', () => {
  const recs = [
    { id: '1', channel: 'khtv', format: 'long', status: 'dang_lam', title: 'Một', owner: 'Tuấn', updatedAt: 1 },
    { id: '2', channel: 'world-ahead', format: 'short', status: 'de_xuat', title: 'Hai', updatedAt: 2 },
    { id: '3', channel: 'khtv', format: 'short', status: 'de_xuat', title: 'Ba', updatedAt: 3, deleted: '1' },
    { id: '4', channel: 'khtv', format: 'short', status: 'da_len_lich', title: 'Bốn', publish_at: '2026-12-11 19:00', updatedAt: 4 },
    { id: '5', channel: 'khtv', format: 'short', status: 'da_len_lich', title: 'Năm', publish_at: '2026-12-09 19:00', updatedAt: 5 },
  ];
  assert.deepEqual(Core.filter(recs, { channel: 'khtv' }).map(r => r.id), ['1', '4', '5']);
  assert.deepEqual(Core.filter(recs, { format: 'short', status: ['de_xuat'] }).map(r => r.id), ['2']);
  assert.deepEqual(Core.filter(recs, { owner: 'Tuấn' }).map(r => r.id), ['1']);
  assert.deepEqual(Core.filter(recs, { q: 'bon' }).map(r => r.id), ['4']);
  const g = Core.groups(Core.filter(recs));
  assert.deepEqual(g.map(x => x.status), ['de_xuat', 'dang_lam', 'da_len_lich']);
  assert.deepEqual(g[2].items.map(r => r.id), ['5', '4'], 'lịch đăng gần trước');
});
