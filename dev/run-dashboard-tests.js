// ทดสอบตัวดึงข้อมูลแดชบอร์ด (apps-script-dashboard/Code.gs) ด้วยข้อมูลจำลอง ไม่เชื่อมต่อ Google
// ใช้: node dev/run-dashboard-tests.js
const assert = require('assert'), path = require('path');
const { load } = require('./dashboard-gas-mock'), sample = require('./dashboard-sample');
const CODE = path.join(__dirname, '..', 'apps-script-dashboard', 'Code.gs');
let n = 0; const ok = (name, fn) => { fn(); n++; console.log('ok  ' + name); };

const g = load(CODE, sample.today3());
ok('doGet ไม่เปิดเผยข้อมูล', () => { const r = g.get(); assert.deepStrictEqual(Object.keys(r).sort(), ['ok', 'service', 'version']); });
ok('ยังไม่ตั้งรหัส → NO_CODE', () => { const r = g.post({ code: 'x' }); assert.strictEqual(r.ok, false); assert.strictEqual(r.reason, 'NO_CODE'); assert.ok(!r.applicants); });
const code = g.ctx.setupAccessCode();
ok('รหัส 10 ตัวจากชุดอักษรที่อ่านไม่สับสน', () => { assert.match(code, /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{10}$/); assert.ok(g.logs.some(l => l.includes(code.slice(0, 5) + '-' + code.slice(5)))); });
ok('setupAccessCode ซ้ำไม่เปลี่ยนรหัส', () => assert.strictEqual(g.ctx.setupAccessCode(), code));
ok('รหัสผิด/ว่าง/JSON เสีย → BAD_CODE ไม่มีข้อมูล', () => {
  for (const b of [{ code: 'WRONG' }, {}, { code: null }, 'not json', { code: code + 'A' }, { code: code.slice(0, 9) }]) { const r = g.post(b); assert.strictEqual(r.reason, 'BAD_CODE'); assert.ok(!r.applicants && !r.payments); }
});
const r = g.post({ code: code.slice(0, 5).toLowerCase() + '-' + code.slice(5) + ' ' });
ok('รหัสถูก (พิมพ์เล็ก มีขีด มีช่องว่าง) → ได้ข้อมูล', () => { assert.strictEqual(r.ok, true); assert.strictEqual(r.applicants.length, 3); assert.strictEqual(r.payments.length, 3); });
ok('อ่านวันเวลาได้ทั้งค่า Date และข้อความ', () => {
  assert.strictEqual(r.applicants[0].t, Date.UTC(2026, 11, 9, 11, 55, 56));
  assert.strictEqual(r.applicants[1].t, Date.UTC(2026, 11, 9, 12, 51, 45));
  assert.strictEqual(r.payments[2].paidAt, Date.UTC(2026, 11, 9, 13, 22, 9));
});
ok('ปิดเลขบัตรและเบอร์โทร ไม่ส่งอีเมล/ข้อมูลสลิปดิบ', () => {
  const s = JSON.stringify(r);
  assert.strictEqual(r.applicants[0].nid, '1-xxxx-xxxxx-12-3'); assert.strictEqual(r.applicants[0].phone, '081-xxx-5678');
  for (const bad of ['1234567890123', '1234567890124', '0812345678', 'secret@example.com', 'REFT700001', 'XXX-X-XX838-8']) assert.ok(!s.includes(bad), 'leak: ' + bad);
});
ok('ตั้งค่า/กำหนดการ/รายการเงินเข้า', () => {
  assert.deepStrictEqual(r.settings, { flag: true, start: '', end: '2027-01-15', capP: 0, capM: 0, seats: false, results: false });
  assert.strictEqual(r.schedule.length, 4); assert.strictEqual(r.schedule[2].date, '23 มกราคม 2570');
  assert.deepStrictEqual(r.statement, { rows: 0, matched: 0 });
  assert.strictEqual(r.payments[0].status, sample.S.OK); assert.strictEqual(r.payments[0].due, 99);
});
ok('วันสิ้นสุดเป็นค่า Date ก็อ่านได้ และข้อมูลจำนวนมากไม่พัง', () => {
  const g2 = load(CODE, sample.many(800, Date.UTC(2027, 0, 10))); const c2 = g2.ctx.setupAccessCode(); const d = g2.post({ code: c2 });
  assert.strictEqual(d.ok, true); assert.strictEqual(d.applicants.length, 800); assert.strictEqual(d.settings.end, '2027-01-15'); assert.deepStrictEqual(d.statement, { rows: 1, matched: 1 });
  assert.ok(d.payments.some(p => typeof p.at === 'number'));
});
ok('ชีตว่าง/แท็บหาย ไม่พัง', () => {
  const g3 = load(CODE, sample.empty()); const c3 = g3.ctx.setupAccessCode(); const d = g3.post({ code: c3 }); assert.strictEqual(d.ok, true); assert.strictEqual(d.applicants.length, 0);
  const g4 = load(CODE, {}); const c4 = g4.ctx.resetAccessCode(); const d4 = g4.post({ code: c4 }); assert.strictEqual(d4.ok, true); assert.deepStrictEqual(d4.applicants, []);
});
ok('resetAccessCode เปลี่ยนรหัส รหัสเดิมใช้ไม่ได้', () => { const nc = g.ctx.resetAccessCode(); assert.notStrictEqual(nc, code); assert.strictEqual(g.post({ code }).reason, 'BAD_CODE'); assert.strictEqual(g.post({ code: nc }).ok, true); });
ok('อ่านแบบค่าดิบ และแปลงเลขลำดับวันเวลาตามเขตเวลาของชีต', () => {
  assert.strictEqual(g.ctx.__opts.valueRenderOption, 'UNFORMATTED_VALUE'); assert.strictEqual(g.ctx.__opts.dateTimeRenderOption, 'SERIAL_NUMBER');
  assert.strictEqual(g.ctx.serialMs_(46365 + (18 * 3600 + 55 * 60 + 56) / 86400, 'Asia/Bangkok'), Date.UTC(2026, 11, 9, 11, 55, 56));
  assert.strictEqual(g.ctx.serialMs_(46365.5, 'America/New_York'), Date.UTC(2026, 11, 9, 17, 0, 0));
  assert.strictEqual(g.ctx.ymd_(46402), '2027-01-15'); assert.strictEqual(g.ctx.dateCell_(46410), '23/1/2570'); assert.strictEqual(g.ctx.dateCell_('23 มกราคม 2570'), '23 มกราคม 2570');
  const g5 = load(CODE, sample.today3(), { tz: 'America/New_York' }); const d5 = g5.post({ code: g5.ctx.setupAccessCode() });
  assert.strictEqual(d5.applicants[0].t, Date.UTC(2026, 11, 9, 11, 55, 56));
});
ok('เบอร์โทร/เลขบัตรที่ชีตเก็บเป็นตัวเลขก็ปิดหลักได้ถูก', () => {
  assert.strictEqual(g.ctx.maskPhone_(812345678), '081-xxx-5678'); assert.strictEqual(g.ctx.maskPhone_('081-234-5678'), '081-xxx-5678'); assert.strictEqual(g.ctx.maskPhone_(''), '');
  assert.strictEqual(g.ctx.maskId_(1234567890123), '1-xxxx-xxxxx-12-3'); assert.strictEqual(g.ctx.maskId_('1 2345 67890 12 3'), '1-xxxx-xxxxx-12-3');
});
ok('ไม่มีคำสั่งเขียนชีตในโค้ด', () => { const src = require('fs').readFileSync(CODE, 'utf8').replace(/\/\*[\s\S]*?\*\//g, ''); assert.ok(!/setValue|setValues|appendRow|deleteRow|insertSheet|clear\(|DriveApp|UrlFetchApp|MailApp|GmailApp|batchUpdate|Values\.(update|append|clear)|SpreadsheetApp\./.test(src)); });
console.log('\nผ่านทั้งหมด ' + n + ' กรณี');
