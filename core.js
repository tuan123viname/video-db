/**
 * Phần dùng chung của app (index.html) và lệnh `db` (db.mjs): kênh, loại video, trạng thái, kiểm bản ghi, so chủ đề gần trùng,
 * hàng đợi thay đổi. Danh sách trường và trạng thái phải khớp apps-script.gs (test/apps-script.test.js kiểm).
 */
(function (root) {
  const CHANNELS = { khtv: 'KHTV', 'world-ahead': 'World Ahead' };
  const FORMATS = { long: 'Video dài', short: 'Short' };
  /** thứ tự = thứ tự nhóm trên app */
  const STATUSES = {
    de_xuat: 'Đề xuất làm',
    dang_lam: 'Đang làm',
    dang_review: 'Đang review',
    chua_dang: 'Xong, chưa đăng',
    da_len_lich: 'Đã lên lịch',
    da_dang: 'Đã đăng',
    bo: 'Bỏ',
  };
  /** trạng thái có người giữ: người khác nhận thay phải xác nhận (force) */
  const HOLD = ['dang_lam', 'dang_review', 'chua_dang', 'da_len_lich'];
  /** trạng thái đã xong việc: `list` ẩn, app gập lại */
  const DONE = ['da_dang', 'bo'];
  const PLATFORMS = { yt: 'YouTube', fb: 'Facebook', tiktok: 'TikTok' };
  const FIELDS = ['id', 'channel', 'format', 'title', 'description', 'status', 'owner', 'slug', 'publish_at', 'platforms',
    'youtube_url', 'facebook_url', 'sources', 'notes', 'created_by', 'created_at', 'updated_by', 'updatedAt', 'deleted'];
  /** trường người dùng được sửa (còn lại do máy chủ ghi) */
  const EDITABLE = ['channel', 'format', 'title', 'description', 'status', 'owner', 'slug', 'publish_at', 'platforms',
    'youtube_url', 'facebook_url', 'sources', 'notes', 'deleted'];
  const ID_RE = /^[a-z0-9]{4,12}$/;
  /** lịch đăng: giờ Việt Nam, "YYYY-MM-DD HH:mm" */
  const WHEN_RE = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/;

  /** lỗi đầu tiên của bản ghi, hoặc '' khi hợp lệ */
  function invalid(r) {
    if (!ID_RE.test(String(r.id || ''))) return 'id phải là 4–12 chữ thường hoặc số';
    if (!String(r.title || '').trim()) return 'thiếu tiêu đề';
    if (!CHANNELS[r.channel]) return `kênh phải là ${Object.keys(CHANNELS).join(' / ')}`;
    if (!FORMATS[r.format]) return `loại video phải là ${Object.keys(FORMATS).join(' / ')}`;
    if (!STATUSES[r.status]) return `trạng thái phải là ${Object.keys(STATUSES).join(' / ')}`;
    if (r.publish_at && !WHEN_RE.test(r.publish_at)) return 'lịch đăng phải dạng "YYYY-MM-DD HH:mm" (giờ VN)';
    const bad = String(r.platforms || '').split(',').map(s => s.trim()).filter(p => p && !PLATFORMS[p]);
    if (bad.length) return `nền tảng không biết: ${bad.join(', ')} (dùng ${Object.keys(PLATFORMS).join(', ')})`;
    return '';
  }

  function newId(taken) {
    for (;;) {
      let s = '';
      for (let i = 0; i < 6; i++) s += '0123456789abcdefghijklmnopqrstuvwxyz'[Math.floor(Math.random() * 36)];
      if (!/^\d+$/.test(s) && !(taken && taken.has(s))) return s;
    }
  }

  // ---- So chủ đề gần trùng: bỏ dấu, bỏ từ đệm, so tập từ và tập cặp từ liền nhau (hệ số Dice) ----
  const STOP = new Set(('va la cua co cho nhung mot cac khi thi ma nao gi de duoc khong trong voi tu ra vao len ve den nay do day '
    + 'the a an of to in on for and or is are be how why what who with from by at it its this that do does vs').split(' '));

  function normalize(s) {
    return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[đĐ]/g, 'd').toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ').trim();
  }
  function words(s) {
    return normalize(s).split(' ').filter(w => w && !STOP.has(w));
  }
  function dice(a, b) {
    if (!a.size || !b.size) return 0;
    let n = 0;
    for (const x of a) if (b.has(x)) n++;
    return (2 * n) / (a.size + b.size);
  }
  function pairs(w) {
    const out = new Set();
    for (let i = 0; i + 1 < w.length; i++) out.add(w[i] + ' ' + w[i + 1]);
    return out;
  }
  /** 0…1: một nửa là từ chung, một nửa là cụm hai từ chung (để "AI tự sửa mình" gần "AI tự sửa lỗi của mình" hơn "AI thiết kế chip") */
  function similarity(a, b) {
    const wa = words(a), wb = words(b);
    if (!wa.length || !wb.length) return 0;
    if (wa.join(' ') === wb.join(' ')) return 1;
    const pa = pairs(wa), pb = pairs(wb);
    const w = dice(new Set(wa), new Set(wb));
    return pa.size && pb.size ? (w + dice(pa, pb)) / 2 : w * 0.75;
  }
  /**
   * Độ hiếm của từ trên cả danh sách (IDF): "AI", "vì sao" có ở hàng chục tiêu đề nên nhẹ; "Nvidia", "CPU" hiếm nên nặng.
   * Trả hàm từ → trọng số.
   */
  function rarity(titles) {
    const df = new Map();
    for (const t of titles) for (const w of new Set(words(t))) df.set(w, (df.get(w) || 0) + 1);
    const n = titles.length;
    const f = w => Math.log((n + 1) / ((df.get(w) || 0) + 0.5));
    f.enough = 1.5 * Math.log(n + 1); // tổng độ hiếm cỡ "một từ rất hiếm rưỡi" mới đủ bằng chứng (≈ 8 với 188 tiêu đề)
    return f;
  }
  /** 0…1 theo từ hiếm chung: nửa Dice có trọng số, nửa "phần của tiêu đề ngắn hơn nằm trong tiêu đề kia"; cần ≥ 2 từ chung và đủ từ hiếm */
  function weighted(a, b, idf) {
    const A = new Set(words(a)), B = new Set(words(b));
    let s = 0, n = 0;
    for (const w of A) if (B.has(w)) { s += idf(w); n++; }
    if (n < 2) return 0;
    const sum = X => [...X].reduce((t, w) => t + idf(w), 0);
    const sa = sum(A), sb = sum(B);
    // nhân với "đủ bằng chứng" (idf.enough), để "Vì sao AI" không khớp mọi "Vì sao AI…"
    return (((2 * s) / (sa + sb) + s / Math.min(sa, sb)) / 2) * Math.min(1, s / idf.enough);
  }
  /** video gần trùng tiêu đề (cả hai kênh, mọi trạng thái), giống nhất trước */
  function similar(title, records, o) {
    o = o || {};
    const min = o.min == null ? 0.45 : o.min;
    const live = (records || []).filter(r => !r.deleted);
    const idf = rarity(live.map(r => r.title).concat([title]));
    // so thường chỉ đủ điểm khi gần y hệt; còn lại dựa vào từ hiếm (tránh "Vì sao AI…" khớp mọi "Vì sao AI…")
    const score = (a, b) => { const p = similarity(a, b); return Math.max(p >= 0.8 ? p : p * 0.6, weighted(a, b, idf)); };
    return live
      .filter(r => r.id !== o.exceptId)
      .map(r => ({ rec: r, score: Math.max(score(title, r.title), r.slug ? score(title, r.slug.replace(/-/g, ' ')) : 0) }))
      .filter(x => x.score >= min)
      .sort((x, y) => y.score - x.score)
      .slice(0, o.limit || 5);
  }

  // ---- Hàng đợi thay đổi: sửa cùng một video nhiều lần khi chưa gửi thì gộp lại, giữ `base` của lần đầu ----
  function queue(pending, change) {
    const i = pending.findIndex(p => p.id === change.id);
    if (i < 0) return pending.concat([change]);
    const old = pending[i];
    const merged = Object.assign({}, old, change, { base: old.base, force: !!(old.force || change.force) });
    return pending.slice(0, i).concat([merged], pending.slice(i + 1));
  }

  /** bản ghi đang hiện, theo bộ lọc của app hoặc lệnh `list` */
  function filter(records, f) {
    f = f || {};
    const q = normalize(f.q);
    return (records || []).filter(r => !r.deleted
      && (!f.channel || r.channel === f.channel)
      && (!f.format || r.format === f.format)
      && (!f.status || f.status.includes(r.status))
      && (!f.owner || r.owner === f.owner)
      && (!q || normalize([r.title, r.description, r.slug, r.owner, r.notes].join(' ')).includes(q)));
  }

  /** gom theo trạng thái theo thứ tự STATUSES; trong nhóm: có lịch đăng thì gần nhất trước, rồi mới sửa trước */
  function groups(records) {
    return Object.keys(STATUSES).map(s => ({
      status: s,
      label: STATUSES[s],
      items: records.filter(r => r.status === s).sort((a, b) =>
        (a.publish_at || '9').localeCompare(b.publish_at || '9') || Number(b.updatedAt || 0) - Number(a.updatedAt || 0)),
    })).filter(g => g.items.length);
  }

  const Core = { CHANNELS, FORMATS, STATUSES, HOLD, DONE, PLATFORMS, FIELDS, EDITABLE, ID_RE, WHEN_RE,
    invalid, newId, normalize, similarity, similar, queue, filter, groups };
  if (typeof module !== 'undefined' && module.exports) module.exports = Core;
  else root.Core = Core;
})(typeof globalThis !== 'undefined' ? globalThis : this);
