// Chạy app trên máy với Apps Script giả (dữ liệu trong RAM): npm run dev → http://localhost:8787
// Trong Cài đặt của app: địa chỉ http://localhost:8787/exec, mã "ma-bi-mat-de-thu". `--seed` thêm vài video mẫu.
const http = require('http'), fs = require('fs'), path = require('path');
const { load } = require('./fake-sheet.js');

const PORT = Number(process.env.PORT || 8787), SECRET = 'ma-bi-mat-de-thu';
const ROOT = path.join(__dirname, '..');
const server = load(SECRET, { now: Date.now() - 86400e3 });
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };

if (process.argv.includes('--seed')) {
  const add = (user, recs) => server.post({ secret: SECRET, user, changes: recs.map(r => ({ base: 0, ...r })) });
  add('Tuấn', [
    { id: 'k1aa01', channel: 'khtv', format: 'long', title: 'Du lịch không cần ngoại ngữ', status: 'dang_review', owner: 'Tuấn', slug: 'du-lich-khong-can-ngoai-ngu', platforms: 'yt,fb' },
    { id: 'k1aa02', channel: 'khtv', format: 'short', title: 'Vì sao tàu cao tốc Nhật mũi dài?', status: 'de_xuat', platforms: 'yt,fb' },
    { id: 'k1aa03', channel: 'khtv', format: 'long', title: 'Nvidia và SpaceX lên vũ trụ', status: 'da_dang', owner: 'Tuấn', publish_at: '2026-12-01 19:00', youtube_url: 'https://youtu.be/x' },
    { id: 'k1aa04', channel: 'khtv', format: 'long', title: 'AI tự sửa lỗi của chính nó', status: 'da_len_lich', owner: 'Tuấn', publish_at: '2026-12-08 19:00', platforms: 'yt,fb' },
  ]);
  add('Lan', [
    { id: 'w1bb01', channel: 'world-ahead', format: 'short', title: 'Google free agent: AI đặt lịch thay bạn', status: 'dang_lam', owner: 'Lan', slug: 'google-free-agent' },
    { id: 'w1bb02', channel: 'world-ahead', format: 'short', title: 'Robot Trung Quốc và luật mới', status: 'de_xuat' },
    { id: 'w1bb03', channel: 'world-ahead', format: 'short', title: 'Lừa đảo quảng cáo trên Meta', status: 'chua_dang', owner: 'Lan', publish_at: '2026-12-03 08:00' },
  ]);
}

http.createServer((req, res) => {
  if (req.method === 'POST' && req.url.startsWith('/exec')) {
    let body = '';
    req.on('data', c => (body += c));
    req.on('end', () => {
      let out;
      try { out = server.post(body); } catch (e) { out = { error: String(e.message || e) }; }
      res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' });
      res.end(JSON.stringify(out));
    });
    return;
  }
  // /__dev?user=Tên&to=/?open=k1aa04 → đặt sẵn cấu hình trên máy rồi chuyển trang (để chụp màn hình không cần gõ)
  if (req.url.startsWith('/__dev')) {
    const q = new URL(req.url, 'http://x').searchParams;
    const cfg = { user: q.get('user') || 'Tuấn', url: `http://localhost:${PORT}/exec`, secret: SECRET };
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(`<script>localStorage.clear();localStorage.setItem('videodb_cfg',${JSON.stringify(JSON.stringify(cfg))});location.replace(${JSON.stringify(q.get('to') || '/')})</script>`);
    return;
  }
  // /__frame?w=390&h=1000&src=… → khung điện thoại cùng nguồn, để chụp màn hình bề ngang thật của điện thoại
  if (req.url.startsWith('/__frame')) {
    const q = new URL(req.url, 'http://x').searchParams;
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(`<body style="margin:0;background:#888"><iframe src="${(q.get('src') || '/').replace(/"/g, '&quot;')}" style="width:${+q.get('w') || 390}px;height:${+q.get('h') || 900}px;border:0;display:block"></iframe></body>`);
    return;
  }
  // ?open=<id>|new|settings: mở sẵn một bảng sau khi tải (chỉ ở dev)
  const open = new URL(req.url, 'http://x').searchParams.get('open');
  if (open && (req.url.startsWith('/?') || req.url.startsWith('/index.html?'))) {
    const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8').replace('</body>', `<script>setTimeout(()=>{const o=${JSON.stringify(open)};
      if(o==='new')$('#addBtn').click();else if(o==='settings')$('#setBtn').click();else document.querySelector('[data-id="'+o+'"]')?.click();},1200)</script></body>`);
    res.writeHead(200, { 'content-type': TYPES['.html'] });
    res.end(html);
    return;
  }
  const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0].split('#')[0]).replace(/\/$/, '/index.html'));
  if (!f.startsWith(ROOT) || f.includes(`${path.sep}test${path.sep}`) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) {
    res.writeHead(404); res.end('không có'); return;
  }
  res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
}).listen(PORT, () => console.log(`http://localhost:${PORT} · Apps Script giả: http://localhost:${PORT}/exec · mã: ${SECRET}`));
