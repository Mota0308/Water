import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import PDFDocument from 'pdfkit';
import { getRosterMonth, isAdminAccount, listUsersPublic } from './mongo.js';

const fontPath = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fonts', 'NotoSansTC-Bold.ttf');
const ROSTER_STORES = ['觀塘', '荔枝角', '灣仔', '屯門'];
const ROSTER_FILTERS = new Set(['全部', ...ROSTER_STORES, 'Do', 'Off', 'AL', '休息', '請假']);
const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];
const CUSTOM_COLORS = {
  red: { bg: '#e53935', fg: '#ffffff' },
  yellow: { bg: '#fdd835', fg: '#333333' },
  black: { bg: '#212121', fg: '#ffffff' },
  green: { bg: '#43a047', fg: '#ffffff' },
  blue: { bg: '#1e88e5', fg: '#ffffff' },
  orange: { bg: '#fb8c00', fg: '#ffffff' },
};
const TONE_COLORS = {
  觀塘: { bg: '#e3f2fd', fg: '#1565c0' },
  荔枝角: { bg: '#e8f5e9', fg: '#2e7d32' },
  灣仔: { bg: '#fff3e0', fg: '#ef6c00' },
  屯門: { bg: '#f3e5f5', fg: '#7b1fa2' },
  Off: { bg: '#eceff1', fg: '#546e7a' },
  休息: { bg: '#eceff1', fg: '#546e7a' },
  請假: { bg: '#fce4ec', fg: '#c2185b' },
  AL: { bg: '#fce4ec', fg: '#c2185b' },
};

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

function entryText(item) {
  const duty = dutyTypeOf(item);
  const lines = [];
  if (duty === 'Do') lines.push('Do');
  lines.push(entryLabel(item));
  if (item.shift) lines.push(String(item.shift));
  if (item.period && item.period !== '全日') lines.push(String(item.period));
  if (item.note) lines.push(String(item.note));
  return lines.join('\n');
}

function customPaint(color) {
  return CUSTOM_COLORS[String(color || '').trim().toLowerCase()] || null;
}

function tonePaint(item) {
  if (!item) return TONE_COLORS.Off;
  if (item.value === '請假') return TONE_COLORS.請假;
  const duty = dutyTypeOf(item);
  if (duty === 'AL') return TONE_COLORS.AL;
  if (duty === 'Off') return TONE_COLORS.Off;
  return TONE_COLORS[item.value] || TONE_COLORS.Off;
}

function entryPaint(item) {
  return customPaint(item?.color) || tonePaint(item);
}

function cellPaint(cell) {
  const entries = cellEntries(cell);
  if (!entries.length) {
    const paint = TONE_COLORS.Off;
    return {
      bg: paint.bg,
      fg: paint.fg,
      entries: [{ text: 'Off', bg: paint.bg, fg: paint.fg }],
    };
  }
  let tone = tonePaint(entries[0]);
  const firstCustom = customPaint(entries[0].color);
  if (firstCustom) tone = firstCustom;
  else if (entries.some((item) => item.value === '請假')) tone = TONE_COLORS.請假;
  else if (entries.some((item) => dutyTypeOf(item) === 'AL')) tone = TONE_COLORS.AL;
  else if (entries.every((item) => dutyTypeOf(item) === 'Off')) tone = TONE_COLORS.Off;
  return {
    bg: tone.bg,
    fg: tone.fg,
    entries: entries.map((item) => {
      const paint = entryPaint(item);
      return { text: entryText(item), bg: paint.bg, fg: paint.fg };
    }),
  };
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
      cells: days.map((day) => cellPaint(cells.get(`${u.id}|${day.date}`))),
    })),
  };
}

function drawHeader(doc, table, left, top, nameW, colW, headerH) {
  doc.save();
  doc.rect(left, top, nameW + colW * table.days.length, headerH).fill('#f7f9fc');
  doc.fillColor('#111').fontSize(8);
  doc.text('員工', left + 3, top + 8, { width: nameW - 6, align: 'left' });
  table.days.forEach((day, idx) => {
    const x = left + nameW + idx * colW;
    if (day.wd === 0 || day.wd === 6) {
      doc.rect(x, top, colW, headerH).fill('#eceff1');
      doc.fillColor('#111');
    }
    doc.text(String(day.d), x + 1, top + 3, { width: colW - 2, align: 'center' });
    doc.fontSize(7).fillColor('#333').text(WEEKDAYS[day.wd], x + 1, top + 14, { width: colW - 2, align: 'center' });
    doc.fontSize(8).fillColor('#111');
  });
  doc.restore();
  doc.lineWidth(0.5).strokeColor('#90a4ae');
  doc.rect(left, top, nameW + colW * table.days.length, headerH).stroke();
  doc.moveTo(left + nameW, top).lineTo(left + nameW, top + headerH).stroke();
  table.days.forEach((_, idx) => {
    const x = left + nameW + idx * colW;
    doc.moveTo(x, top).lineTo(x, top + headerH).stroke();
  });
}

function wrapCellText(doc, text, width) {
  return String(text || 'Off').split('\n').map((line) => {
    if (doc.widthOfString(line) <= width) return line;
    const range = line.match(/^(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})$/);
    if (range) return `${range[1]}\n${range[2]}`;
    return line;
  }).join('\n');
}

function measureCell(doc, cell, colW) {
  const entries = cell?.entries?.length ? cell.entries : [{ text: 'Off' }];
  const width = colW - 4;
  const texts = entries.map((entry) => wrapCellText(doc, entry.text || 'Off', width));
  const heights = texts.map((text) => doc.heightOfString(text, { width }));
  const total = heights.reduce((sum, h) => sum + h, 0) + Math.max(0, entries.length - 1) * 3;
  return { heights, texts, total };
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
    const nameW = 82;
    const colW = (pageW - 44 - nameW) / Math.max(table.days.length, 1);
    const headerH = 28;
    const parts = table.month.split('-');
    const title = `更表｜${parts[0]}年${Number(parts[1])}月`;
    const filterLabel = table.filter && table.filter !== '全部' ? `篩選：${table.filter}` : '篩選：全部';

    const drawTitle = () => {
      doc.font(fontPath).fillColor('#111').fontSize(16).text(title, left, 20, { width: pageW - 44 });
      doc.fontSize(10).fillColor('#333').text(`${filterLabel}　　共 ${table.rows.length} 人`, left, 42, { width: pageW - 44 });
    };

    drawTitle();
    let y = 60;
    drawHeader(doc, table, left, y, nameW, colW, headerH);
    y += headerH;

    if (!table.rows.length) {
      doc.fontSize(11).fillColor('#333').text('這個月沒有符合篩選的員工。', left, y + 16);
      doc.end();
      return;
    }

    table.rows.forEach((row) => {
      doc.font(fontPath).fontSize(7.5);
      const nameH = doc.heightOfString(row.name, { width: nameW - 6 });
      const measured = row.cells.map((cell) => measureCell(doc, cell, colW));
      const rowH = Math.max(24, nameH + 8, ...measured.map((item) => item.total + 8));
      if (y + rowH > pageH - 22) {
        doc.addPage();
        drawTitle();
        y = 60;
        drawHeader(doc, table, left, y, nameW, colW, headerH);
        y += headerH;
      }
      doc.rect(left, y, nameW, rowH).fill('#ffffff');
      doc.fillColor('#111').fontSize(8).text(row.name, left + 3, y + 5, { width: nameW - 6 });
      row.cells.forEach((cell, idx) => {
        const x = left + nameW + idx * colW;
        const paint = cell || cellPaint(null);
        doc.rect(x, y, colW, rowH).fill(paint.bg || '#eceff1');
        let ey = y + 4;
        paint.entries.forEach((entry, entryIdx) => {
          const eh = measured[idx].heights[entryIdx] || 10;
          if (paint.entries.length > 1) {
            doc.rect(x + 1, ey - 1, colW - 2, eh + 2).fill(entry.bg || paint.bg);
          }
          doc.fillColor(entry.fg || paint.fg || '#111').fontSize(7.5).text(measured[idx].texts[entryIdx] || 'Off', x + 1.5, ey, {
            width: colW - 3,
            align: 'center',
          });
          ey += eh + 3;
        });
      });
      doc.lineWidth(0.5).strokeColor('#90a4ae');
      doc.rect(left, y, nameW + colW * table.days.length, rowH).stroke();
      doc.moveTo(left + nameW, y).lineTo(left + nameW, y + rowH).stroke();
      table.days.forEach((_, idx) => {
        const x = left + nameW + idx * colW;
        doc.moveTo(x, y).lineTo(x, y + rowH).stroke();
      });
      y += rowH;
    });
    doc.end();
  });
}
