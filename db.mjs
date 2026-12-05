#!/usr/bin/env node
/**
 * Lệnh dòng lệnh của danh sách video chung (KHTV + World Ahead), cho người và cho Claude trong project.
 * Cần VIDEO_DB_URL (…/exec của Apps Script), VIDEO_DB_SECRET, VIDEO_DB_USER (tên của bạn) — trong .env của project.
 *
 *   npm run db -- todo [--channel=khtv] [--format=short]       video đề xuất, chưa ai nhận: cần làm gì
 *   npm run db -- list [--channel=…] [--format=…] [--status=a,b] [--owner=me|<tên>] [--all] [--json]
 *   npm run db -- show <id|slug> [--json]
 *   npm run db -- check "<tiêu đề>"                            chủ đề gần trùng ở cả hai kênh
 *   npm run db -- add --channel=khtv --format=long --title="…" [--description=… --sources=… --notes=… --status=… --slug=…] [--force]
 *   npm run db -- claim <id|slug> [--slug=<slug>] [--force]    nhận làm: bị từ chối nếu người khác đang giữ
 *   npm run db -- set <id|slug> status=dang_review publish_at="2026-12-10 19:00" … [--force]
 */
import Core from './core.js';
import { pathToFileURL } from 'node:url';

const HELP = `Dùng: npm run db -- <lệnh>
  todo  [--channel=khtv|world-ahead] [--format=long|short]   đề xuất chưa ai nhận
  list  [--channel] [--format] [--status=a,b] [--owner=me|<tên>] [--all] [--json]
  show  <id|slug> [--json]
  check "<tiêu đề>"                                            chủ đề gần trùng (cả hai kênh)
  add   --channel=… --format=… --title="…" [--description --sources --notes --status --slug] [--force]
  claim <id|slug> [--slug=<slug>] [--force]
  set   <id|slug> <trường>=<giá trị>… [--force]
Trường sửa được: ${Core.EDITABLE.join(', ')}
Trạng thái: ${Object.entries(Core.STATUSES).map(([k, v]) => `${k} (${v})`).join(', ')}
Lịch đăng: "YYYY-MM-DD HH:mm" giờ VN · nền tảng: ${Object.keys(Core.PLATFORMS).join(',')}`;

function parse(argv) {
  const pos = [], opt = {};
  for (const a of argv) {
    const m = a.match(/^--([\w-]+)(?:=(.*))?$/s);
    if (m) opt[m[1]] = m[2] === undefined ? true : m[2];
    else pos.push(a);
  }
  return { pos, opt };
}

const pad = (s, n) => (s.length >= n ? s : s + ' '.repeat(n - s.length));
function line(r, me) {
  const bits = [
    r.owner ? (r.owner === me ? `${r.owner} (bạn)` : r.owner) : '',
    r.publish_at ? `đăng ${r.publish_at}` : '',
    r.slug ? `slug ${r.slug}` : '',
  ].filter(Boolean).join(' · ');
  return `  ${pad(r.id, 7)} ${pad(Core.CHANNELS[r.channel] || r.channel, 11)} ${pad(r.format === 'short' ? 'short' : 'dài', 5)} ${r.title}${bits ? `  — ${bits}` : ''}`;
}

/**
 * Chạy một lệnh. `io` cho test: { fetch, env, out, err }. Trả mã thoát.
 */
export async function main(argv, io = {}) {
  const env = io.env || process.env;
  const out = io.out || (s => console.log(s));
  const err = io.err || (s => console.error(s));
  const doFetch = io.fetch || fetch;
  const { pos, opt } = parse(argv);
  const cmd = pos.shift();
  if (!cmd || cmd === 'help' || opt.help) { out(HELP); return cmd ? 0 : 1; }

  const url = env.VIDEO_DB_URL, secret = env.VIDEO_DB_SECRET, me = (env.VIDEO_DB_USER || '').trim();
  if (!url || !secret) {
    err('Thiếu VIDEO_DB_URL / VIDEO_DB_SECRET trong .env của project (xem README của video-db).');
    return 2;
  }
  const call = async (changes = []) => {
    const res = await doFetch(url, { method: 'POST', body: JSON.stringify({ secret, user: me, changes }), redirect: 'follow' });
    const text = await res.text();
    let d;
    try { d = JSON.parse(text); } catch (_) { throw new Error(`máy chủ không trả JSON (HTTP ${res.status}) — kiểm tra địa chỉ …/exec và quyền "Bất kỳ ai"`); }
    if (d.error) throw new Error(d.error);
    return d;
  };
  const needMe = () => { if (!me) throw new Error('Thiếu VIDEO_DB_USER (tên của bạn) trong .env'); };
  const find = (recs, key) => {
    if (!key) throw new Error('thiếu <id|slug> của video');
    const live = recs.filter(r => !r.deleted);
    const hit = live.filter(r => r.id === key || r.slug === key);
    if (hit.length === 1) return hit[0];
    const pre = live.filter(r => r.id.startsWith(key));
    if (pre.length === 1) return pre[0];
    throw new Error(pre.length ? `"${key}" khớp nhiều video: ${pre.map(r => r.id).join(', ')}` : `không thấy video "${key}"`);
  };
  /** gửi một thay đổi; xung đột thì in lý do và trả null */
  const change = async (rec, fields, force) => {
    const d = await call([{ id: rec.id, base: Number(rec.updatedAt || 0), ...fields, ...(force ? { force: true } : {}) }]);
    const c = (d.conflicts || [])[0];
    if (c) {
      err(c.reason === 'owned' ? `✗ ${c.current.owner} đang làm video này (${Core.STATUSES[c.current.status]}). Đã thống nhất đổi người thì thêm --force.`
        : c.reason === 'stale' ? '✗ Video vừa được người khác sửa — chạy lại lệnh.'
        : `✗ ${c.message}`);
      return null;
    }
    return d.records.find(r => r.id === rec.id);
  };

  try {
    if (cmd === 'list' || cmd === 'todo') {
      const { records } = await call();
      const owner = opt.owner === 'me' ? me : opt.owner;
      const status = cmd === 'todo' ? ['de_xuat'] : opt.status ? String(opt.status).split(',') : opt.all ? null : Object.keys(Core.STATUSES).filter(s => !Core.DONE.includes(s));
      let view = Core.filter(records, { channel: opt.channel, format: opt.format, status, owner });
      if (cmd === 'todo') view = view.filter(r => !r.owner);
      if (opt.json) { out(JSON.stringify(view, null, 2)); return 0; }
      if (!view.length) { out(cmd === 'todo' ? 'Không có đề xuất nào chưa ai nhận.' : 'Không có video khớp.'); return 0; }
      for (const g of Core.groups(view)) {
        out(`\n${g.label} (${g.items.length})`);
        for (const r of g.items) out(line(r, me));
      }
      return 0;
    }
    if (cmd === 'show') {
      const { records } = await call();
      const r = find(records, pos[0] || '');
      if (opt.json) { out(JSON.stringify(r, null, 2)); return 0; }
      for (const k of Core.FIELDS) if (r[k] !== '' && r[k] != null && k !== 'deleted') {
        const v = k === 'status' ? `${r[k]} (${Core.STATUSES[r[k]]})` : k === 'updatedAt' ? new Date(r[k]).toISOString() : r[k];
        out(`${pad(k, 13)} ${v}`);
      }
      return 0;
    }
    if (cmd === 'check') {
      const title = pos.join(' ').trim();
      if (!title) throw new Error('dùng: check "<tiêu đề>"');
      const { records } = await call();
      const hits = Core.similar(title, records);
      if (!hits.length) { out('Không thấy chủ đề gần trùng.'); return 0; }
      out('Có thể trùng:');
      for (const h of hits) out(`${line(h.rec, me)}  [${Math.round(h.score * 100)}% · ${Core.STATUSES[h.rec.status]}]`);
      return 0;
    }
    if (cmd === 'add') {
      needMe();
      const fields = { status: 'de_xuat' };
      for (const k of Core.EDITABLE) if (typeof opt[k] === 'string') fields[k] = opt[k];
      const { records } = await call();
      const rec = { id: Core.newId(new Set(records.map(r => r.id))), ...fields };
      const bad = Core.invalid(rec);
      if (bad) throw new Error(bad);
      const hits = Core.similar(rec.title, records, { min: 0.6 });
      if (hits.length && !opt.force) {
        err('✗ Chưa thêm — có video gần trùng:');
        for (const h of hits) err(`${line(h.rec, me)}  [${Math.round(h.score * 100)}% · ${Core.STATUSES[h.rec.status]}]`);
        err('Vẫn khác chủ đề thì thêm --force.');
        return 1;
      }
      const saved = await change({ id: rec.id, updatedAt: 0 }, fields);
      if (!saved) return 1;
      out(`✓ Đã thêm ${saved.id}: ${saved.title}`);
      return 0;
    }
    if (cmd === 'claim') {
      needMe();
      const { records } = await call();
      const r = find(records, pos[0] || '');
      const fields = { owner: me, status: r.status === 'de_xuat' ? 'dang_lam' : r.status };
      if (typeof opt.slug === 'string') fields.slug = opt.slug;
      const saved = await change(r, fields, !!opt.force);
      if (!saved) return 1;
      out(`✓ ${me} nhận làm ${saved.id}: ${saved.title} (${Core.STATUSES[saved.status]})`);
      return 0;
    }
    if (cmd === 'set') {
      needMe();
      const key = pos.shift() || '';
      const fields = {};
      for (const kv of pos) {
        const m = kv.match(/^(\w+)=(.*)$/s);
        if (!m || !Core.EDITABLE.includes(m[1])) throw new Error(`"${kv}" không phải <trường>=<giá trị>; trường sửa được: ${Core.EDITABLE.join(', ')}`);
        fields[m[1]] = m[2];
      }
      if (!Object.keys(fields).length) throw new Error('chưa có trường nào để sửa');
      const { records } = await call();
      const r = find(records, key);
      const bad = Core.invalid({ ...r, ...fields });
      if (bad) throw new Error(bad);
      const saved = await change(r, fields, !!opt.force);
      if (!saved) return 1;
      out(`✓ ${saved.id}: ${Object.entries(fields).map(([k, v]) => `${k}=${v}`).join(' · ')}`);
      return 0;
    }
    err(`Không có lệnh "${cmd}".\n${HELP}`);
    return 1;
  } catch (e) {
    err('✗ ' + (e.message === 'fetch failed' ? `không kết nối được (${e.cause?.code || e.cause?.message || 'mạng'})` : e.message));
    return 1;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) process.exitCode = await main(process.argv.slice(2));
