// ทดสอบหน้า dashboard.html ด้วยเบราว์เซอร์จริงกับข้อมูลจำลอง (ไม่ต่อเน็ต: ฟอนต์และตัวดึงข้อมูลถูกจำลองในเครื่อง)
// ใช้: node dev/run-dashboard-ui-tests.js   (ต้องมี playwright และ Chrome/Chromium)
//   CHROME_PATH=ที่อยู่ไฟล์เบราว์เซอร์ (ถ้าไม่ใช้ตัวที่มากับ playwright)
//   FONT_DIR=โฟลเดอร์ที่มีไฟล์ IBMPlexSansThai-400/600/700*.woff2 (ไม่ใส่ก็ได้ จะใช้ฟอนต์ของเครื่อง)
//   ภาพหน้าจอเก็บที่ dev/dashboard-shots/ (ไม่ต้อง commit)
const path = require('path'), fs = require('fs'), http = require('http');
const { chromium } = require('playwright');
const { load } = require('./dashboard-gas-mock'), sample = require('./dashboard-sample');
const REPO = path.join(__dirname, '..'), OUT = path.join(__dirname, 'dashboard-shots');
const FONTS = process.env.FONT_DIR ? path.join(process.env.FONT_DIR, path.sep) : '';
fs.mkdirSync(OUT, { recursive: true });
const API = 'https://script.test/macros/s/FAKE/exec';
const NOW = Date.UTC(2026, 11, 10, 1, 30, 0);   // 10 ธ.ค. 2569 08.30 น.
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.png': 'image/png', '.webp': 'image/webp' };
const server = http.createServer((q, s) => {
  const f = path.join(REPO, decodeURIComponent(q.url.split('?')[0]));
  if (!f.startsWith(REPO) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { s.writeHead(404); return s.end(); }
  s.writeHead(200, { 'content-type': mime[path.extname(f)] || 'application/octet-stream' }); s.end(fs.readFileSync(f));
});
let fails = 0; const check = (name, cond, extra) => { console.log((cond ? 'ok  ' : 'FAIL ') + name + (cond ? '' : ' ' + (extra || ''))); if (!cond) fails++; };

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH, args: ['--no-sandbox'] } : {});
  const fontCss = !FONTS ? '' : [400, 600, 700].map(w => fs.readdirSync(FONTS).filter(f => f.startsWith('IBMPlexSansThai-' + w)).map(f => `@font-face{font-family:"IBM Plex Sans Thai";font-weight:${w === 600 ? '500 600' : w};src:url(https://fonts.gstatic.com/local/${f}) format("woff2")}`).join('')).join('');

  async function open({ name, tabs, width = 390, height = 844, dark = false, apiMode = true, hash = '', url = '/dashboard.html', now = NOW }) {
    const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, colorScheme: dark ? 'dark' : 'light', timezoneId: 'America/New_York', locale: 'th-TH' });
    const page = await ctx.newPage(); const errors = []; let calls = 0;
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', e => errors.push(String(e)));
    await page.addInitScript(n => { const orig = Date.now.bind(Date), off = n - orig(); Date.now = () => orig() + off; }, now);
    const gas = tabs ? load(path.join(REPO, 'apps-script-dashboard/Code.gs'), tabs) : null;
    const code = gas ? gas.ctx.setupAccessCode() : '';
    await page.route('https://fonts.googleapis.com/**', r => r.fulfill({ contentType: 'text/css', body: fontCss }));
    await page.route('https://fonts.gstatic.com/local/**', r => FONTS ? r.fulfill({ contentType: 'font/woff2', body: fs.readFileSync(FONTS + path.basename(r.request().url())) }) : r.abort());
    let real = 0;   // การทดสอบต้องไม่เรียกตัวดึงข้อมูลจริง
    await page.route('https://script.google.com/**', r => { real++; r.abort(); });
    if (!apiMode && !/demo=1/.test(url)) await page.route('**/dashboard-config.js', r => r.fulfill({ contentType: 'text/javascript', body: "window.PPT_DASH={apiUrl:''};" }));
    if (apiMode) {
      await page.route('**/dashboard-config.js', r => r.fulfill({ contentType: 'text/javascript', body: `window.PPT_DASH={apiUrl:'${API}'};` }));
      await page.route(API, r => { calls++; const d = gas.post(r.request().postData()); if (d.ok) d.now = now + (calls - 1) * 60000; r.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(d) }); });
    }
    await page.goto(base + url + hash);
    return { page, ctx, errors, code, gas, calls: () => calls, real: () => real, shot: async (suffix, full = true) => page.screenshot({ path: path.join(OUT, name + (suffix ? '-' + suffix : '') + '.png'), fullPage: full }) };
  }
  const noOverflow = page => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

  // 1) สถานการณ์จริงวันนี้: ใส่รหัส → แดชบอร์ด (มือถือ)
  {
    const t = await open({ name: 'real3-mobile', tabs: sample.today3() });
    await t.page.waitForSelector('#gate:not([hidden])');
    check('เปิดครั้งแรกเห็นหน้าใส่รหัส ไม่มีข้อมูล', await t.page.isHidden('#app') && t.calls() === 0);
    await t.shot('gate', false);
    await t.page.fill('#code', 'AAAAA-AAAAA'); await t.page.click('#gateBtn');
    await t.page.waitForSelector('#gateErr:not([hidden])');
    check('รหัสผิดขึ้นข้อความเตือน', (await t.page.textContent('#gateErr')).includes('ไม่ถูกต้อง'));
    await t.page.fill('#code', t.code.slice(0, 5).toLowerCase() + '-' + t.code.slice(5)); await t.page.click('#gateBtn');
    await t.page.waitForSelector('#app:not([hidden])'); await t.page.waitForSelector('#rows tr');
    await t.page.evaluate(() => document.fonts.ready);
    check('โหลดสำเร็จ ไม่มีแถบแจ้งข้อผิดพลาด', await t.page.isHidden('#errBar') && /ข้อมูล ณ 10 ธ\.ค\. 2569 เวลา 08\.31\.00 น\./.test(await t.page.textContent('#stampText')), await t.page.textContent('#stampText'));
    check('ยอดรวม 3 คน', (await t.page.textContent('.kpi.heroK .val')).trim().startsWith('3'));
    const kp = await t.page.$$eval('.kpi', els => els.map(e => e.innerText.replace(/\s+/g, ' ')));
    check('สนาม ม.1 = 1 · สนาม ม.4 = 2', /สนาม ม\.1 1\s*คน/.test(kp[1]) && /สนาม ม\.4 2\s*คน/.test(kp[2]), JSON.stringify(kp));
    check('ยืนยันแล้ว 0 · รอยืนยัน 297 บาท', /แล้ว 0\s*คน/.test(kp[3]) && /รอยืนยันอีก 3 คน/.test(kp[3]) && /แล้ว 0\s*บาท/.test(kp[4]) && /รอยืนยัน 297 บาท/.test(kp[4]), JSON.stringify(kp));
    check('วันนี้ +0 (สมัครเมื่อวาน) และเวลาล่าสุด 20.22 น. เป็นเวลาไทยแม้เครื่องตั้งเขตเวลาอื่น', /วันนี้ \+0 คน/.test(kp[0]) && /9 ธ\.ค\. 20\.22 น\./.test(kp[0]), kp[0]);
    const chips = await t.page.$$eval('.chip', els => els.map(e => e.innerText));
    check('ป้ายสถานะรับสมัคร/วันปิด/วันสอบ', chips[0] === 'เปิดรับสมัครอยู่' && /15 ม\.ค\. 2570 · เหลืออีก 36 วัน/.test(chips[1]) && /23 มกราคม 2570/.test(chips[2]), JSON.stringify(chips));
    check('โรงเรียนรวมชื่อซ้ำ (พรตพิทยพยัต = 2)', (await t.page.$$eval('#schoolBox .hb', els => els.map(e => e.innerText.replace(/\s+/g, ' ')))).join('|') === 'พรตพิทยพยัต 2|วัดสมมุติ 1');
    check('มีหมายเหตุยังไม่มีรายการเงินเข้า', await t.page.isVisible('.note-box'));
    check('ไม่ล้นจอแนวนอน (390)', await noOverflow(t.page));
    await t.shot('');
    await t.ctx.grantPermissions(['clipboard-read', 'clipboard-write']);
    await t.page.click('#copyBtn'); await t.page.waitForSelector('#toast.on');
    const clip = await t.page.evaluate(() => navigator.clipboard.readText());
    console.log('--- ข้อความสรุป ---\n' + clip + '\n---');
    check('คัดลอกสรุป: มียอดและไม่มีข้อมูลรายบุคคล', clip.includes('ผู้สมัครทั้งหมด 3 คน') && clip.includes('รอยืนยันยอดเข้า 3 คน (297 บาท)') && !/สมมุติ|xxx|P700001/.test(clip));
    const labels = await t.page.$$eval('#dailyChart text', els => els.map(e => { const r = e.getBoundingClientRect(); return { t: e.textContent, l: r.left, r: r.right, y: Math.round(r.top) }; }));
    const xl = labels.filter(a => a.y === Math.max(...labels.map(b => b.y))).sort((a, b) => a.l - b.l);
    check('ป้ายแกนวันไม่ชนกัน: ' + xl.map(a => a.t).join(' | '), xl.every((a, i) => i === 0 || a.l >= xl[i - 1].r + 2));
    await t.page.click('#rows tr:first-child .nm'); await t.page.waitForSelector('dialog[open]');
    const dlg = await t.page.innerText('#dlg');
    check('รายละเอียดรายบุคคล: ปิดเลขบัตร/เบอร์ มีสถานะและธนาคาร', dlg.includes('1-xxxx-xxxxx-12-5') && dlg.includes('081-xxx-5678') && dlg.includes('ไทยพาณิชย์') && dlg.includes('รอยืนยันยอดเข้า') && !dlg.includes('1234567890125'), dlg);
    await t.shot('detail', false);
    await t.page.click('#dlgClose');
    await t.page.click('#dailyToggle');
    check('สลับดูตารางรายวันได้', await t.page.isVisible('#dailyTable table') && await t.page.isHidden('#dailyChart'));
    await t.page.click('#dailyToggle');
    await t.page.fill('#q', 'วัดสมมุติ');
    check('ค้นหาโรงเรียนเหลือ 1 คน', (await t.page.$$('#rows tr')).length === 1 && (await t.page.textContent('#count')).includes('พบ 1 จาก 3'));
    await t.page.fill('#q', ''); await t.page.selectOption('#fGroup', 'M');
    check('กรองสนาม ม.4 เหลือ 2 คน', (await t.page.$$('#rows tr')).length === 2);
    check('จำรหัสในเครื่อง', (await t.page.evaluate(() => localStorage.getItem('pptDashCode'))) === t.code);
    await t.page.reload(); await t.page.waitForSelector('#rows tr');
    check('เปิดซ้ำไม่ต้องใส่รหัสอีก', await t.page.isHidden('#gate'));
    await t.page.click('#logout');
    check('ออกจากหน้านี้ลบรหัสที่จำไว้', await t.page.isVisible('#gate') && (await t.page.evaluate(() => localStorage.getItem('pptDashCode'))) === null && (await t.page.$$('#rows tr')).length === 0);
    check('ไม่มี error ใน console', t.errors.length === 0, t.errors.join(' | '));
    await t.ctx.close();
  }
  // 2) ลิงก์มีรหัสต่อท้าย + ใบสมัครใหม่เข้ามาระหว่างเปิดหน้า (รีเฟรช)
  {
    const tabs = sample.today3();
    const t = await open({ name: 'link', tabs, width: 1280, height: 900, hash: '#k=PLACEHOLDER' });
    await t.page.waitForSelector('#gate:not([hidden])');
    check('ลิงก์รหัสผิดกลับไปหน้าใส่รหัส', (await t.page.textContent('#gateErr')).includes('ไม่ถูกต้อง'));
    await t.page.goto('about:blank'); await t.page.goto(t.page.url().replace('about:blank', '') || 'about:blank');
    await t.page.goto(`http://127.0.0.1:${server.address().port}/dashboard.html#k=${t.code.slice(0, 5)}-${t.code.slice(5)}`);
    await t.page.waitForSelector('#rows tr');
    check('ลิงก์มีรหัสเข้าได้ทันที และลบรหัสออกจากแถบที่อยู่', !(await t.page.evaluate(() => location.href)).includes('k='));
    tabs['ผู้สมัคร'].push(['P700002', 'T700004', sample.bkk(2026, 12, 10, 8, 31, 0), 'เด็กชาย', 'สมมุติสี่', 'มาใหม่', '1234567890126', 'ป.5', 'P', 'โรงเรียนวัดสมมุติ', 'ผู้ปกครอง', '0898765432', '', '', '', '']);
    tabs['การชำระเงิน'].push(tabs['การชำระเงิน'][1].map((v, i) => i === 0 ? 'T700004' : v));
    await t.page.click('#refreshBtn');
    await t.page.waitForFunction(() => document.querySelector('.kpi.heroK .val').textContent.trim().startsWith('4'));
    check('รีเฟรชแล้วยอดขึ้นเป็น 4 และมีป้าย "ใหม่"', (await t.page.$$('#rows .new')).length === 1 && /วันนี้ \+1 คน/.test(await t.page.innerText('.kpi.heroK')));
    check('ไม่ล้นจอแนวนอน (1280)', await noOverflow(t.page));
    await t.page.evaluate(() => document.fonts.ready);
    await t.shot('desktop');
    check('ไม่มี error ใน console', t.errors.length === 0, t.errors.join(' | '));
    await t.ctx.close();
  }
  // 3) ข้อมูลมาก 800 คน ใกล้ปิดรับ: คอมพิวเตอร์ มือถือ โหมดมืด
  for (const v of [{ name: 'many-desktop', width: 1280, height: 900 }, { name: 'many-mobile', width: 390, height: 844 }, { name: 'many-mobile-dark', width: 360, height: 800, dark: true }, { name: 'many-desktop-dark', width: 1280, height: 900, dark: true }]) {
    const now = Date.UTC(2027, 0, 10, 5, 0, 0);
    const t = await open({ ...v, tabs: sample.many(800, now), now, hash: '' });
    await t.page.fill('#code', t.code); await t.page.click('#gateBtn'); await t.page.waitForSelector('#rows tr');
    await t.page.evaluate(() => document.fonts.ready);
    const total = Number((await t.page.textContent('.kpi.heroK .val')).replace(/[^\d]/g, ''));
    const rej = t.gas.post({ code: t.code }).payments.filter(p => p.status === 'ไม่ผ่าน').length;
    check(v.name + ': ยอดรวมไม่นับรายการไม่ผ่าน (' + total + ' = 800 - ' + rej + ')', total === 800 - rej);
    const sum = await t.page.$$eval('.st-list .ct', els => els.reduce((a, e) => a + Number(e.textContent.replace(/[^\d]/g, '')), 0));
    check(v.name + ': ผลรวมทุกสถานะ = 800', sum === 800, String(sum));
    check(v.name + ': แสดงทีละ 60 แถว มีปุ่มแสดงเพิ่ม', (await t.page.$$('#rows tr')).length === 60 && await t.page.isVisible('#moreBtn'));
    check(v.name + ': ชื่อที่มีแท็ก HTML แสดงเป็นตัวอักษร ไม่ถูกแปลผล', (await t.page.$$('#rows b')).length === 0 && (await t.page.innerText('#rows tr:first-child')).includes('<b>x</b>'));
    check(v.name + ': ไม่ล้นจอแนวนอน', await noOverflow(t.page));
    { const labels = await t.page.$$eval('#dailyChart text', els => els.map(e => { const r = e.getBoundingClientRect(); return { t: e.textContent, l: r.left, r: r.right, y: Math.round(r.top) }; }));
      const xl = labels.filter(a => a.y === Math.max(...labels.map(b => b.y))).sort((a, b) => a.l - b.l);
      check(v.name + ': ป้ายแกนวันไม่ชนกัน: ' + xl.map(a => a.t).join(' | '), xl.every((a, i) => i === 0 || a.l >= xl[i - 1].r + 2)); }
    const clipped = await t.page.$$eval('.seg div:not(.nolabel)', els => els.filter(e => e.scrollWidth > e.clientWidth + 1).length);
    check(v.name + ': ป้ายในแถบสถานะไม่ถูกตัด', clipped === 0);
    await t.shot('');
    if (v.name === 'many-desktop') {
      const box = await t.page.$('#dailyChart .hit[tabindex]'); const bb = await (await t.page.$$('#dailyChart .hit[tabindex]'))[5].boundingBox();
      await t.page.mouse.move(bb.x + bb.width / 2, bb.y + 40); await t.page.waitForSelector('#tip.on');
      check('tooltip กราฟรายวันแสดงค่า', /สะสม/.test(await t.page.innerText('#tip')));
      await t.page.screenshot({ path: path.join(OUT, 'many-desktop-tip.png'), clip: { x: 0, y: 380, width: 1280, height: 420 } });
      await t.page.mouse.move(5, 5);
      await t.page.selectOption('#fStatus', { index: 3 });
      check('กรองสถานะได้', (await t.page.textContent('#count')).startsWith('พบ'));
    }
    check(v.name + ': ไม่มี error ใน console', t.errors.length === 0, t.errors.join(' | '));
    await t.ctx.close();
  }
  // 4) ยังไม่มีผู้สมัคร + โหมดข้อมูลตัวอย่าง + แท็บเล็ต
  {
    const t = await open({ name: 'empty', tabs: sample.empty(), width: 390, height: 844 });
    await t.page.fill('#code', t.code); await t.page.click('#gateBtn'); await t.page.waitForSelector('#app:not([hidden])'); await t.page.waitForSelector('.kpi');
    check('ชีตว่าง: แสดง 0 คน ไม่พัง', (await t.page.textContent('.kpi.heroK .val')).trim().startsWith('0') && await t.page.isVisible('#noRows') && t.errors.length === 0, t.errors.join(' | '));
    await t.shot(''); await t.ctx.close();
    // demo-mobile/demo-small = ยังไม่ได้ตั้ง apiUrl · demo-tablet/demo-desktop = ตั้ง apiUrl แล้วแต่เปิดด้วย ?demo=1
    for (const v of [{ name: 'demo-mobile', width: 390, height: 844 }, { name: 'demo-tablet', width: 820, height: 1100, url: '/dashboard.html?demo=1' }, { name: 'demo-desktop', width: 1440, height: 900, url: '/dashboard.html?demo=1' }, { name: 'demo-small', width: 320, height: 640 }]) {
      const d = await open({ ...v, apiMode: false, now: Date.now() });
      await d.page.waitForSelector('#rows tr'); await d.page.evaluate(() => document.fonts.ready);
      check(v.name + ': โหมดตัวอย่างขึ้นแถบแจ้ง ไม่ล้นจอ ไม่มี error ไม่เรียกตัวดึงข้อมูลจริง', await d.page.isVisible('#demoBar') && await noOverflow(d.page) && d.errors.length === 0 && d.real() === 0, d.errors.join(' | ') + ' real=' + d.real());
      await d.shot(''); await d.ctx.close();
    }
  }
  await browser.close(); server.close();
  console.log(fails ? '\nไม่ผ่าน ' + fails + ' ข้อ' : '\nผ่านทุกข้อ');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
