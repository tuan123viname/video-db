// Google Sheet + Apps Script giả để chạy apps-script.gs trên máy (test và dev-server.js). Chỉ có những hàm script dùng.
const fs = require('fs'), vm = require('vm'), path = require('path');

function makeSheet(name) {
  const grid = []; // grid[r][c], 0-based
  let maxRows = 1000;
  const fmt = new Set(); // "r,c" đã đặt định dạng chữ
  const lastRow = () => {
    for (let r = grid.length - 1; r >= 0; r--) if ((grid[r] || []).some(v => v !== '' && v != null)) return r + 1;
    return 0;
  };
  const lastCol = () => grid.reduce((m, row) => {
    for (let c = (row || []).length - 1; c >= 0; c--) if (row[c] !== '' && row[c] != null) return Math.max(m, c + 1);
    return m;
  }, 0);
  const sh = {
    grid, fmt,
    getName: () => name,
    getLastRow: lastRow,
    getLastColumn: lastCol,
    getMaxRows: () => maxRows,
    setFrozenRows() {},
    getDataRange: () => sh.getRange(1, 1, Math.max(lastRow(), 1), Math.max(lastCol(), 1)),
    getRange(r, c, nr = 1, nc = 1) {
      if (r < 1 || c < 1 || nr < 1 || nc < 1) throw new Error(`vùng sai ${r},${c},${nr},${nc}`);
      if (r + nr - 1 > maxRows) maxRows = r + nr - 1; // sheet thật tự thêm dòng khi ghi quá cuối? không — nhưng script chỉ ghi ở getLastRow()+1
      const range = {
        getSheet: () => sh, getRow: () => r, getColumn: () => c, getNumRows: () => nr, getNumColumns: () => nc,
        getValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => {
          const v = (grid[r - 1 + i] || [])[c - 1 + j];
          return v === undefined ? '' : v;
        })),
        setValues(vals) {
          if (vals.length !== nr || vals.some(row => row.length !== nc)) throw new Error('kích thước setValues không khớp vùng');
          vals.forEach((row, i) => row.forEach((v, j) => {
            grid[r - 1 + i] = grid[r - 1 + i] || [];
            grid[r - 1 + i][c - 1 + j] = v;
          }));
          return range;
        },
        setNumberFormat(f) {
          if (f === '@') for (let i = 0; i < Math.min(nr, 5000); i++) for (let j = 0; j < nc; j++) fmt.add(`${r + i},${c + j}`);
          return range;
        },
        setDataValidation() { return range; },
      };
      return range;
    },
  };
  return sh;
}

/** nạp apps-script.gs với SECRET cho trước; trả { post(obj) → JSON đã parse, edit(row, col, value), sheets, ctx } */
function load(secret, o = {}) {
  const sheets = {};
  let clock = o.now || 1_000_000;
  const ctx = vm.createContext({
    SpreadsheetApp: {
      getActiveSpreadsheet: () => ({ getSheetByName: n => sheets[n] || null, insertSheet: n => (sheets[n] = makeSheet(n)) }),
      flush() {},
      newDataValidation() { const b = { requireValueInList: () => b, setAllowInvalid: () => b, build: () => ({}) }; return b; },
    },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: s => ({ setMimeType: () => s }) },
    Utilities: { formatDate: (d, _tz, _f) => new Date(d.getTime() + 7 * 3600e3).toISOString().slice(0, 16).replace('T', ' ') },
    // đồng hồ tăng dần để updatedAt mỗi lần lưu khác nhau
    Date: class extends Date {
      constructor(...a) { super(...(a.length ? a : [clock])); }
      static now() { return (clock += 1000); }
    },
    JSON, Object, Array, String, Number, Math,
  });
  const src = fs.readFileSync(path.join(__dirname, '..', 'apps-script.gs'), 'utf8');
  if (!src.includes("const SECRET = '';")) throw new Error('apps-script.gs trên máy không được chứa mã bí mật thật');
  vm.runInContext(src.replace("const SECRET = '';", `const SECRET = ${JSON.stringify(secret)};`), ctx);
  const post = obj => JSON.parse(ctx.doPost({ postData: { contents: typeof obj === 'string' ? obj : JSON.stringify(obj) } }));
  /** người sửa tay một ô trên sheet (dòng, cột tính từ 1), rồi onEdit chạy */
  const edit = (row, col, value) => {
    const sh = sheets.videos;
    sh.getRange(row, col).setValues([[value]]);
    ctx.onEdit({ range: sh.getRange(row, col) });
  };
  return { post, edit, sheets, ctx };
}

module.exports = { load, makeSheet };
