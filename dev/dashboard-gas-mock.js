// ตัวจำลอง Apps Script สำหรับทดสอบ apps-script-dashboard/Code.gs ด้วย node (ใช้โดย run-dashboard-tests.js และ run-dashboard-ui-tests.js)
const vm = require('vm'), fs = require('fs'), crypto = require('crypto');
function fmt(date, tz, pattern) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).formatToParts(date).map(x => [x.type, x.value]));
  const two = s => String(s).padStart(2, '0');
  const hh = p.hour === '24' ? '00' : p.hour;
  const offMin = Math.round((Date.UTC(p.year, p.month - 1, p.day, hh, p.minute, p.second) - Math.floor(date.getTime() / 1000) * 1000) / 60000);
  const Z = (offMin < 0 ? '-' : '+') + two(Math.floor(Math.abs(offMin) / 60)) + two(Math.abs(offMin) % 60);   // แบบ SimpleDateFormat เช่น +0700
  return pattern.replace(/yyyy|MM|M|dd|d|HH|mm|ss|Z/g, t => ({ yyyy: p.year, MM: two(p.month), M: String(Number(p.month)), dd: two(p.day), d: String(Number(p.day)), HH: two(hh), mm: two(p.minute), ss: two(p.second), Z })[t]);
}
function load(codePath, tabs, opts = {}) {
  const props = new Map(), logs = [];
  const tz = opts.tz || 'Asia/Bangkok';
  const offMs = d => { const f = fmt(d, tz, 'yyyy-MM-dd HH:mm:ss'); return Date.parse(f.replace(' ', 'T') + 'Z') - Math.floor(d.getTime() / 1000) * 1000; };
  const raw = v => v instanceof Date ? (v.getTime() + offMs(v)) / 86400000 + 25569 : v;
  // เหมือน API จริง: ตัดช่องว่างท้ายแถวและแถวว่างท้ายตารางออก
  const trim = rows => { const out = rows.map(r => { const x = r.map(raw); while (x.length && x[x.length - 1] === '') x.pop(); return x; }); while (out.length && !out[out.length - 1].length) out.pop(); return out; };
  const Sheets = { Spreadsheets: {
    get: id => { ctx.__openedId = id; return { spreadsheetUrl: 'https://docs.google.com/spreadsheets/d/FAKE/edit', properties: { timeZone: tz }, sheets: Object.keys(tabs).map(title => ({ properties: { title } })) }; },
    Values: { batchGet: (id, o) => { ctx.__opts = o; return { valueRanges: o.ranges.map(r => { const n = r.replace(/^'|'$/g, ''); if (!tabs[n]) throw new Error('Unable to parse range: ' + r); return { range: r, values: trim(tabs[n]) }; }) }; } }
  } };
  const ctx = {
    console, Date, JSON, Math, String, Number, Object, Array, RegExp, parseInt,
    Sheets,
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => props.has(k) ? props.get(k) : null, setProperty: (k, v) => props.set(k, v), deleteProperty: k => props.delete(k) }) },
    Utilities: { formatDate: fmt, getUuid: () => crypto.randomUUID(), sleep: () => {} },
    ContentService: { MimeType: { JSON: 'JSON' }, createTextOutput: s => ({ text: s, setMimeType() { return this; } }) },
    Logger: { log: s => logs.push(String(s)) }
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(codePath, 'utf8'), ctx);
  return { ctx, props, logs, post: body => JSON.parse(ctx.doPost({ postData: { contents: typeof body === 'string' ? body : JSON.stringify(body) } }).text), get: () => JSON.parse(ctx.doGet().text) };
}
module.exports = { load };
