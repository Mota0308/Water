import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import PDFDocument from 'pdfkit';
import { getRosterMonth, isAdminAccount, listUsersPublic } from './mongo.js';

const fontPath = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fonts', 'NotoSansTC-Regular.ttf');
const ROSTER_STORES = ['觀塘', '荔枝角', '灣仔', '屯門'];
const ROSTER_FILTERS = new Set(['全部', ...ROSTER_STORES, 'Do', 'Off', 'AL', '休息', '請假']);
const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];

function hkMonthKey() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Hong_Kong',
    year: 'numeric',
    month: '2-digit',
  }).format(new Date()).slice(0, 7);
}

function rosterDays(month) {
  const [y, m] = String(month || '').split('-').map(Number);
  if (!y || !m) return [];
  const n = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const days = [];
  for (let d = 1; d <= n; d += 1) {
    const date = `${month}-${String(d).padStart(2, '0')}`;
    days.push({ date, d, wd: new Date(Date.UTC(y, m - 1, d)).getUTCDay() });
  }
  return days;
}

function dutyTypeOf(item) {
  const typed = String(item?.dutyType || '').trim();
  if (typed === 'Do' || typed === 'Off' || typed === 'AL') return typed;
  const value = String(item?.value || '');
  if (value === 'Off' || value === '休息') return 'Off';
  if (value === 'AL' || value === '請假') return 'AL';
  if (ROSTER_STORES.includes(value)) return 'Do';
  return value ? 'Do' : 'Off';
}

function cellEntries(cell) {
  if (!cell) return [];
  if (Array.isArray(cell.entries) && cell.entries.length) return cell.entries;
  if (cell.value) return [cell];
  return [];
}

function cellHasValue(cell, value) {
  const entries = cellEntries(cell);
  if (value === 'Off') {
    if (!entries.length) return true;
    return entries.some((item) => dutyTypeOf(item) === 'Off');
  }
  if (value === 'AL') {
    return entries.some((item) => item.value === 'AL' || (dutyTypeOf(item) === 'AL' && item.value !== '請假'));
  }
  if (value === 'Do') return entries.some((item) => dutyTypeOf(item) === 'Do');
  return entries.some((item) => item.value === value);
}

function entryLabel(item) {
  if (!item) return 'Off';
  if (item.value === '請假') return '請假';
  const duty = dutyTypeOf(item);
  if (duty === 'Off') return 'Off';
  if (duty === 'AL') return 'AL';
  return item.value || 'Do';
}

function cellText(cell) {
  const entries = cellEntries(cell);
  if (!entries.length) return 'Off';
  return entries.map((item) => {
    const duty = dutyTypeOf(item);
    const lines = [];
    if (duty === 'Do') lines.push('Do');
    lines.push(entryLabel(item));
    if (item.shift) lines.push(String(item.shift));
    if (item.period && item.period !== '全日') lines.push(String(item.period));
    if (item.note) lines.push(String(item.note));
    return lines.join('\n');
  }).join('\n');
}

function isRosterPerson(u) {
  if (!u) return false;
  if (isAdminAccount(u) || u.identity === '系統管理員') return false;
  return true;
}

function personName(u) {
  const tags = [];
  if (u.active === false) tags.push('已停用');
  else if (u.employment === '兼職' || u.position === '兼職') tags.push('兼職');
  return tags.length ? `${u.name || ''}（${tags.join('、')}）` : String(u.name || '');
}

export async function buildRosterPdfTable({ month, filter, hiddenIds }) {
  const key = String(month || '');
  if (!/^\d{4}-\d{2}$/.test(key)) throw new Error('請選擇月份');
  const selected = ROSTER_FILTERS.has(String(filter || '')) ? String(filter) : '全部';
  const hidden = new Set((hiddenIds || []).map((id) => String(id || '')).filter(Boolean));
  const roster = await getRosterMonth(key);
  const users = await listUsersPublic();
  const days = rosterDays(key);
  const cells = new Map();
  for (const cell of roster.cells || []) {
    cells.set(`${cell.userId}|${cell.date}`, cell);
  }
  const current = hkMonthKey();
  const past = key < current;
  const scheduled = {};
  if (past) {
    for (const cell of roster.cells || []) scheduled[String(cell.userId)] = true;
  }
  let people = users.filter((u) => {
    if (!isRosterPerson(u)) return false;
    if (u.active !== false) return true;
    return !!(past && scheduled[String(u.id)]);
  }).sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'zh-HK'));
  if (selected !== '全部') {
    people = people.filter((u) => days.some((day) => cellHasValue(cells.get(`${u.id}|${day.date}`), selected)));
  }
  people = people.filter((u) => !hidden.has(String(u.id)));
  return {
    month: key,
    filter: selected,
    days,
    rows: people.map((u) => ({
      id: String(u.id),
      name: personName(u),
      cells: days.map((day) => cellText(cells.get(`${u.id}|${day.date}`))),
    })),
  };
}

function drawHeader(doc, table, left, top, nameW, colW, headerH) {
  doc.save();
  doc.rect(left, top, nameW + colW * table.days.length, headerH).fill('#f7f9fc');
  doc.fillColor('#111').fontSize(7);
  doc.text('員工', left + 3, top + 8, { width: nameW - 6, align: 'left' });
  table.days.forEach((day, idx) => {
    const x = left + nameW + idx * colW;
    if (day.wd === 0 || day.wd === 6) {
      doc.rect(x, top, colW, headerH).fill('#f3f4f6');
      doc.fillColor('#111');
    }
    doc.text(String(day.d), x + 1, top + 4, { width: colW - 2, align: 'center' });
    doc.fontSize(6).fillColor('#666').text(WEEKDAYS[day.wd], x + 1, top + 14, { width: colW - 2, align: 'center' });
    doc.fontSize(7).fillColor('#111');
  });
  doc.restore();
  doc.lineWidth(0.4).strokeColor('#cfd8e3');
  doc.rect(left, top, nameW + colW * table.days.length, headerH).stroke();
  doc.moveTo(left + nameW, top).lineTo(left + nameW, top + headerH).stroke();
  table.days.forEach((_, idx) => {
    const x = left + nameW + idx * colW;
    doc.moveTo(x, top).lineTo(x, top + headerH).stroke();
  });
}

export async function renderRosterPdf(table) {
  if (!fs.existsSync(fontPath)) throw new Error('缺少中文字型，無法匯出 PDF');
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A3', layout: 'landscape', margin: 22 });
    const chunks = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.font(fontPath);

    const left = 22;
    const pageW = doc.page.width;
    const pageH = doc.page.height;
    const nameW = 78;
    const colW = (pageW - 44 - nameW) / Math.max(table.days.length, 1);
    const headerH = 26;
    const parts = table.month.split('-');
    const title = `更表｜${parts[0]}年${Number(parts[1])}月`;
    const filterLabel = table.filter && table.filter !== '全部' ? `篩選：${table.filter}` : '篩選：全部';

    const drawTitle = () => {
      doc.fillColor('#111').fontSize(16).text(title, left, 20, { width: pageW - 44 });
      doc.fontSize(9).fillColor('#555').text(`${filterLabel}　　共 ${table.rows.length} 人`, left, 42, { width: pageW - 44 });
    };

    drawTitle();
    let y = 60;
    drawHeader(doc, table, left, y, nameW, colW, headerH);
    y += headerH;

    if (!table.rows.length) {
      doc.fontSize(10).fillColor('#666').text('這個月沒有符合篩選的員工。', left, y + 16);
      doc.end();
      return;
    }

    table.rows.forEach((row) => {
      doc.fontSize(6.5);
      const nameH = doc.heightOfString(row.name, { width: nameW - 6 });
      const cellHs = row.cells.map((text) => doc.heightOfString(text || 'Off', { width: colW - 3 }));
      const rowH = Math.max(22, nameH + 8, ...cellHs.map((h) => h + 8));
      if (y + rowH > pageH - 22) {
        doc.addPage();
        drawTitle();
        y = 60;
        drawHeader(doc, table, left, y, nameW, colW, headerH);
        y += headerH;
      }
      doc.lineWidth(0.4).strokeColor('#cfd8e3');
      doc.rect(left, y, nameW + colW * table.days.length, rowH).stroke();
      doc.moveTo(left + nameW, y).lineTo(left + nameW, y + rowH).stroke();
      doc.fillColor('#111').fontSize(7).text(row.name, left + 3, y + 4, { width: nameW - 6 });
      row.cells.forEach((text, idx) => {
        const x = left + nameW + idx * colW;
        doc.moveTo(x, y).lineTo(x, y + rowH).stroke();
        doc.fontSize(6.5).fillColor('#111').text(text || 'Off', x + 1.5, y + 4, {
          width: colW - 3,
          align: 'center',
        });
      });
      y += rowH;
    });
    doc.end();
  });
}
