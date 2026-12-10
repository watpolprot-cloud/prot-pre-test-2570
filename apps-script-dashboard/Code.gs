/**
 * PROT Pre-Test 2570 · แดชบอร์ดรายงานผลการสมัคร (ตัวดึงข้อมูล อ่านอย่างเดียว)
 * โรงเรียนพรตพิทยพยัต · ทีมงานวัดผลและประเมินผล
 *
 * โครงการ Apps Script นี้แยกจากระบบรับสมัคร ทำหน้าที่เดียวคืออ่านชีตฐานข้อมูลใบสมัคร
 * แล้วส่งให้หน้า dashboard.html (GitHub Pages) เมื่อใส่รหัสเข้าดูถูกต้อง
 *  - ขอสิทธิ์แบบอ่านอย่างเดียว (spreadsheets.readonly) จึงแก้ชีตไม่ได้ · อ่านผ่านบริการขั้นสูง Google Sheets API (Sheets)
 *    เพราะ SpreadsheetApp.openById ต้องใช้สิทธิ์แก้ไขชีต ซึ่งโครงการนี้ไม่ขอ
 *  - ไม่ส่งเลขประจำตัวประชาชนและเบอร์โทรศัพท์ฉบับเต็มออกไป (ปิดบางหลักเสมอ)
 *  - ตั้งรหัสเข้าดูครั้งแรก: รัน setupAccessCode() · เปลี่ยนรหัส: รัน resetAccessCode()
 */
var VERSION = '1.1.0';
var SHEET_ID = 'วาง ID ของ Google Sheet ฐานข้อมูลระบบรับสมัครที่นี่';
var CODE_KEY = 'DASHBOARD_CODE';
var TABS = { APPLICANTS: 'ผู้สมัคร', PAYMENTS: 'การชำระเงิน', STATEMENT: 'รายการเงินเข้า', SCHEDULE: 'กำหนดการ', SETTINGS: 'ตั้งค่า' };

function doGet() {
  return json_({ ok: true, service: 'PROT Pre-Test 2570 dashboard', version: VERSION });
}

/** หน้าแดชบอร์ดส่ง POST แบบ text/plain: {"code":"รหัสเข้าดู"} */
function doPost(e) {
  var body = {};
  try { body = JSON.parse((e && e.postData && e.postData.contents) || '{}'); } catch (err) { body = {}; }
  var real = PropertiesService.getScriptProperties().getProperty(CODE_KEY);
  if (!real) return json_({ ok: false, reason: 'NO_CODE', error: 'ยังไม่ได้ตั้งรหัสเข้าดู กรุณาแจ้งผู้ดูแลระบบ' });
  if (normCode_(body.code) !== real) {
    Utilities.sleep(800);
    return json_({ ok: false, reason: 'BAD_CODE', error: 'รหัสเข้าดูไม่ถูกต้อง' });
  }
  try {
    return json_(buildData_());
  } catch (err2) {
    console.error(err2 && err2.stack ? err2.stack : err2);
    return json_({ ok: false, reason: 'ERROR', error: 'ระบบขัดข้องชั่วคราว กรุณาลองใหม่อีกครั้ง' });
  }
}

function buildData_() {
  var ss = readSheet_();
  var tz = ss.tz;
  var s = {};
  values_(ss, TABS.SETTINGS).slice(1).forEach(function (r) { if (r[0]) s[String(r[0]).trim()] = r[1]; });
  var statement = rows_(ss, TABS.STATEMENT);
  return {
    ok: true, version: VERSION, now: Date.now(), sheet: ss.url,
    settings: {
      flag: truthy_(s['เปิดรับสมัคร']), start: ymd_(s['วันเริ่มรับสมัคร']), end: ymd_(s['วันสิ้นสุดรับสมัคร']),
      capP: Number(s['รับสูงสุด กลุ่ม P']) || 0, capM: Number(s['รับสูงสุด กลุ่ม M']) || 0,
      seats: truthy_(s['ประกาศที่นั่งสอบ']), results: truthy_(s['ประกาศผลสอบ'])
    },
    schedule: values_(ss, TABS.SCHEDULE).slice(1).filter(function (r) { return r[0] !== '' || r[1] !== ''; })
      .map(function (r) { return { date: dateCell_(r[0]), item: str_(r[1]), note: str_(r[2]) }; }),
    statement: { rows: statement.length, matched: statement.filter(function (r) { return String(r['จับคู่กับรายการ'] || '') !== ''; }).length },
    applicants: rows_(ss, TABS.APPLICANTS).map(function (r) {
      return {
        id: str_(r['เลขที่สมัคร']), pay: str_(r['เลขที่รายการชำระเงิน']), t: ms_(r['วันเวลาสมัคร'], tz),
        prefix: str_(r['คำนำหน้า']), first: str_(r['ชื่อ']), last: str_(r['นามสกุล']),
        nid: maskId_(r['เลขประจำตัวประชาชน']), grade: str_(r['ชั้นปัจจุบัน']), group: str_(r['กลุ่มสอบ']),
        school: str_(r['โรงเรียนปัจจุบัน']), guardian: str_(r['ชื่อผู้ปกครอง']), phone: maskPhone_(r['เบอร์โทรศัพท์']),
        seat: str_(r['เลขที่นั่งสอบ']), room: str_(r['ห้องสอบ']), place: str_(r['อาคาร/สถานที่']), note: str_(r['หมายเหตุ'])
      };
    }),
    payments: rows_(ss, TABS.PAYMENTS).map(function (r) {
      return {
        id: str_(r['เลขที่รายการ']), t: ms_(r['วันเวลาส่ง'], tz), n: Number(r['จำนวนผู้สมัคร']) || 0, due: Number(r['ยอดที่ต้องชำระ']) || 0,
        qr: str_(r['ผลตรวจ QR']), bank: str_(r['ธนาคารผู้โอน (จาก QR)']), amount: str_(r['ยอดในสลิป']), paidAt: when_(r['วันเวลาโอน'], tz),
        auto: str_(r['ผลตรวจอัตโนมัติ']), detail: str_(r['รายละเอียดผลตรวจ']), status: str_(r['สถานะ']),
        matched: str_(r['จับคู่รายการเงินเข้า']), by: str_(r['ผู้ยืนยัน']), at: when_(r['วันเวลายืนยัน'], tz),
        slip: str_(r['ลิงก์สลิป']), staff: str_(r['หมายเหตุเจ้าหน้าที่'])
      };
    })
  };
}

// ======================= รหัสเข้าดู =======================
/** รันครั้งแรกหลังติดตั้ง: สร้างรหัสเข้าดู (ถ้ายังไม่มี) แล้วแสดงในบันทึกการดำเนินการ พร้อมทดสอบอ่านชีต */
function setupAccessCode() {
  var props = PropertiesService.getScriptProperties();
  var code = props.getProperty(CODE_KEY);
  if (!code) { code = newCode_(); props.setProperty(CODE_KEY, code); }
  Logger.log('รหัสเข้าดูแดชบอร์ด: ' + code.slice(0, 5) + '-' + code.slice(5));
  Logger.log('ทดสอบอ่านชีต: พบผู้สมัคร ' + buildData_().applicants.length + ' คน');
  return code;
}

/** เปลี่ยนรหัสเข้าดูใหม่ (รหัสเดิมใช้ไม่ได้ทันที) */
function resetAccessCode() {
  PropertiesService.getScriptProperties().deleteProperty(CODE_KEY);
  return setupAccessCode();
}

function newCode_() {
  var abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';   // 32 ตัว ไม่มี I O 0 1 ที่อ่านสับสน
  var hex = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
  var pick = hex.slice(0, 12) + hex.slice(32, 44);   // ส่วนที่เป็นค่าสุ่มล้วนของ UUID 2 ชุด
  var out = '';
  for (var i = 0; i < 10; i++) out += abc.charAt(parseInt(pick.substr(i * 2, 2), 16) % 32);
  return out;
}

function normCode_(c) { return String(c == null ? '' : c).toUpperCase().replace(/[^A-Z0-9]/g, ''); }

// ======================= เครื่องมือช่วย =======================
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

/** อ่านทุกแท็บที่ใช้ด้วย Google Sheets API (อ่านอย่างเดียว) · ค่าดิบ: วันเวลาเป็นเลขลำดับ ตัวเลขเป็นตัวเลข */
function readSheet_() {
  var meta = Sheets.Spreadsheets.get(SHEET_ID, { fields: 'spreadsheetUrl,properties.timeZone,sheets.properties.title' });
  var have = meta.sheets.map(function (x) { return x.properties.title; });
  var names = Object.keys(TABS).map(function (k) { return TABS[k]; }).filter(function (n) { return have.indexOf(n) >= 0; });
  var tabs = {};
  if (names.length) {
    var res = Sheets.Spreadsheets.Values.batchGet(SHEET_ID, {
      ranges: names.map(function (n) { return "'" + n + "'"; }),
      valueRenderOption: 'UNFORMATTED_VALUE', dateTimeRenderOption: 'SERIAL_NUMBER'
    });
    names.forEach(function (n, i) { tabs[n] = (res.valueRanges[i] && res.valueRanges[i].values) || []; });
  }
  return { url: meta.spreadsheetUrl, tz: meta.properties.timeZone || 'Asia/Bangkok', tabs: tabs };
}

function values_(ss, name) { return ss.tabs[name] || []; }

function rows_(ss, name) {
  var values = values_(ss, name).slice();
  var head = (values.shift() || []).map(String);
  return values.filter(function (r) { return r.some(function (c) { return c !== '' && c != null; }); }).map(function (r) {
    var o = {}; head.forEach(function (h, i) { o[h] = r[i] == null ? '' : r[i]; }); return o;
  });
}

function str_(v) { return String(v == null ? '' : v).trim(); }
function truthy_(v) { return v === true || String(v).toUpperCase() === 'TRUE'; }

/** เลขลำดับวันเวลาของชีต (นับวันจาก 30 ธ.ค. 1899 ตามเขตเวลาของชีต) → มิลลิวินาที */
function serialMs_(n, tz) {
  var asUtc = Math.round((n - 25569) * 86400000);
  var off = Utilities.formatDate(new Date(asUtc), tz, 'Z');   // เช่น +0700
  var mins = Number(off.substr(1, 2)) * 60 + Number(off.substr(3, 2));
  return asUtc - (off.charAt(0) === '-' ? -mins : mins) * 60000;
}

/** วันเวลาในชีต (เลขลำดับ หรือข้อความ d/M/yyyy, HH:mm:ss เวลาไทย) → มิลลิวินาที · อ่านไม่ได้คืน null */
function ms_(v, tz) {
  if (typeof v === 'number') return v > 20000 ? serialMs_(v, tz) : null;
  var m = String(v == null ? '' : v).match(/^\s*(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[,\s]+(\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?)?/);
  if (!m) return null;
  var y = Number(m[3]); if (y > 2400) y -= 543;
  return Date.UTC(y, Number(m[2]) - 1, Number(m[1]), Number(m[4] || 0) - 7, Number(m[5] || 0), Number(m[6] || 0));
}
function when_(v, tz) { var t = ms_(v, tz); return t === null ? str_(v) : t; }

/** วันที่ (เลขลำดับ หรือข้อความ yyyy-MM-dd) → 'yyyy-MM-dd' */
function ymd_(v) {
  if (typeof v === 'number' && v > 20000) return new Date(Math.round((Math.floor(v) - 25569) * 86400000)).toISOString().slice(0, 10);
  var m = String(v == null ? '' : v).match(/^\s*(\d{4})-(\d{1,2})-(\d{1,2})/);
  return m ? m[1] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[3]).slice(-2) : '';
}

/** ช่องวันที่ของแท็บกำหนดการ: ปกติเป็นข้อความ ถ้าเป็นค่าวันที่ให้แสดง วัน/เดือน/ปี พ.ศ. */
function dateCell_(v) {
  if (!(typeof v === 'number' && v > 20000)) return str_(v);
  var p = ymd_(v).split('-');
  return Number(p[2]) + '/' + Number(p[1]) + '/' + (Number(p[0]) + 543);
}

function maskId_(v) {
  var d = String(v == null ? '' : v).replace(/\D/g, '');
  if (!d) return '';
  return d.length === 13 ? d.slice(0, 1) + '-xxxx-xxxxx-' + d.slice(10, 12) + '-' + d.slice(12) : 'xxxx' + d.slice(-2);
}

function maskPhone_(v) {
  var d = String(v == null ? '' : v).replace(/\D/g, '');
  if (!d) return '';
  if (typeof v === 'number' && d.charAt(0) !== '0') d = '0' + d;   // ช่องที่ชีตเก็บเป็นตัวเลข เลข 0 นำหน้าจะหาย
  return d.length >= 9 ? d.slice(0, 3) + '-xxx-' + d.slice(-4) : 'xxx' + d.slice(-2);
}
