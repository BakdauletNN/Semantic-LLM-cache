// Экспорт и импорт чата: CSV, Excel (.xlsx) и разбор файлов для импорта.
// Здесь нет ничего про страницу (DOM), поэтому файл можно проверить обычным Node.js.

export const COLUMNS = ["role", "content", "source", "tokens_used", "tokens_saved", "created_at"];

export const LIMITS = { maxMessages: 1000, maxContent: 20000, maxFileBytes: 2 * 1024 * 1024 };

/** Сообщения с сервера -> строки таблицы (без заголовка). */
export function messagesToRows(messages) {
  return messages.map((m) => [
    m.role,
    m.content,
    m.source ?? "",
    m.tokensUsed ?? 0,
    m.tokensSaved ?? 0,
    m.createdAt ?? "",
  ]);
}

export function safeFileName(title) {
  const cleaned = String(title || "chat").replace(/[^\p{L}\p{N} ._-]+/gu, "_").trim().slice(0, 80);
  return cleaned || "chat";
}

// ---------------------------------------------------------------- CSV

// Excel выполняет ячейки, которые начинаются с = + - @ как формулы. Чтобы чужой текст
// не превратился в формулу, при экспорте ставим перед такой строкой апостроф,
// а при импорте убираем его обратно.
const FORMULA_START = /^[=+\-@\t\r]/;
const ESCAPED_FORMULA = /^'[=+\-@\t\r]/;

function csvCell(value) {
  let s = value == null ? "" : String(value);
  if (typeof value === "string" && FORMULA_START.test(s)) s = "'" + s;
  if (/[",\r\n]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
  return s;
}

export function toCsv(rows) {
  const all = [COLUMNS, ...rows];
  // \uFEFF (BOM) нужен, чтобы Excel правильно открыл кириллицу и другие не-ASCII символы.
  return "\uFEFF" + all.map((row) => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

export function parseCsv(text) {
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else { inQuotes = false; }
      } else {
        field += c;
      }
      continue;
    }
    if (c === '"' && field === "") inQuotes = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n") { row.push(field); rows.push(row); row = []; field = ""; }
    else if (c !== "\r") field += c;
  }
  if (field !== "" || row.length > 0) { row.push(field); rows.push(row); }
  return rows.filter((r) => !(r.length === 1 && r[0] === ""));
}

// ---------------------------------------------------------------- Import

const SOURCES = new Set(["llm", "cache", "partial"]);

function normalizeKey(key) {
  return String(key).toLowerCase().replace(/[\s_\-]/g, "");
}

function toMessage(raw, where) {
  const get = (name) => {
    for (const key of Object.keys(raw)) if (normalizeKey(key) === name) return raw[key];
    return undefined;
  };

  let role = String(get("role") ?? "").trim().toLowerCase();
  if (role === "ai" || role === "model" || role === "bot") role = "assistant";
  if (role !== "user" && role !== "assistant") {
    throw new Error(`${where}: role must be "user" or "assistant"`);
  }

  let content = get("content");
  content = content == null ? "" : String(content);
  if (ESCAPED_FORMULA.test(content)) content = content.slice(1);
  if (content.trim() === "") throw new Error(`${where}: content is empty`);
  if (content.length > LIMITS.maxContent) {
    throw new Error(`${where}: content is longer than ${LIMITS.maxContent} characters`);
  }

  const sourceRaw = String(get("source") ?? "").trim().toLowerCase();
  const number = (value) => {
    const n = parseInt(value, 10);
    return Number.isFinite(n) && n > 0 ? Math.min(n, 1_000_000) : 0;
  };

  const message = {
    role,
    content,
    source: SOURCES.has(sourceRaw) ? sourceRaw : null,
    tokensUsed: number(get("tokensused")),
    tokensSaved: number(get("tokenssaved")),
  };
  const created = new Date(String(get("createdat") ?? ""));
  if (!Number.isNaN(created.getTime())) message.createdAt = created.toISOString();
  return message;
}

/** Файл (имя + текст) -> { title, messages } для POST /api/chats/import. */
export function parseImport(fileName, text) {
  const baseName = fileName.replace(/\.[^.]+$/, "");
  let items;
  let title = baseName;

  if (/\.json$/i.test(fileName)) {
    let data;
    try { data = JSON.parse(text); } catch { throw new Error("This file is not valid JSON"); }
    items = Array.isArray(data) ? data : data && data.messages;
    if (data && typeof data.title === "string" && data.title.trim()) title = data.title.trim();
    if (!Array.isArray(items)) throw new Error('JSON must be a list of messages or an object with a "messages" list');
    items = items.map((item, i) => {
      if (item === null || typeof item !== "object") throw new Error(`Message ${i + 1}: must be an object`);
      return item;
    });
  } else {
    const table = parseCsv(text);
    if (table.length < 2) throw new Error("The CSV file has no messages");
    const header = table[0].map(normalizeKey);
    if (!header.includes("role") || !header.includes("content")) {
      throw new Error('The CSV header must contain "role" and "content" columns');
    }
    items = table.slice(1).map((cells) => {
      const obj = {};
      header.forEach((name, i) => { obj[name] = cells[i]; });
      return obj;
    });
  }

  if (items.length === 0) throw new Error("The file has no messages");
  if (items.length > LIMITS.maxMessages) {
    throw new Error(`The file has ${items.length} messages; the limit is ${LIMITS.maxMessages}`);
  }
  const messages = items.map((raw, i) => toMessage(raw, `Message ${i + 1}`));
  return { title: title.slice(0, 200), messages };
}

// ---------------------------------------------------------------- XLSX
// .xlsx — это zip-архив с XML-файлами. Сжатие не нужно (режим "store"), поэтому
// пишем архив сами, без библиотек.

const encoder = new TextEncoder();

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes) {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function zipStore(files) {
  const DOS_DATE = ((2024 - 1980) << 9) | (1 << 5) | 1;
  const parts = [];
  const central = [];
  let offset = 0;

  for (const file of files) {
    const name = encoder.encode(file.name);
    const data = encoder.encode(file.content);
    const crc = crc32(data);

    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true); // имена файлов в UTF-8
    local.setUint16(8, 0, true);      // 0 = без сжатия
    local.setUint16(10, 0, true);
    local.setUint16(12, DOS_DATE, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, data.length, true);
    local.setUint32(22, data.length, true);
    local.setUint16(26, name.length, true);
    local.setUint16(28, 0, true);
    parts.push(new Uint8Array(local.buffer), name, data);

    const entry = new DataView(new ArrayBuffer(46));
    entry.setUint32(0, 0x02014b50, true);
    entry.setUint16(4, 20, true);
    entry.setUint16(6, 20, true);
    entry.setUint16(8, 0x0800, true);
    entry.setUint16(10, 0, true);
    entry.setUint16(12, 0, true);
    entry.setUint16(14, DOS_DATE, true);
    entry.setUint32(16, crc, true);
    entry.setUint32(20, data.length, true);
    entry.setUint32(24, data.length, true);
    entry.setUint16(28, name.length, true);
    entry.setUint32(42, offset, true);
    central.push(new Uint8Array(entry.buffer), name);

    offset += 30 + name.length + data.length;
  }

  const centralSize = central.reduce((sum, part) => sum + part.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, centralSize, true);
  end.setUint32(16, offset, true);

  const all = [...parts, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((sum, part) => sum + part.length, 0));
  let position = 0;
  for (const part of all) { out.set(part, position); position += part.length; }
  return out;
}

function xmlText(value) {
  return String(value)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "") // символы, запрещённые в XML
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

const NS = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const NS_REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const XML_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const COLUMN_LETTERS = "ABCDEFGHIJ";
const COLUMN_WIDTHS = [12, 80, 10, 13, 13, 26];

function sheetXml(rows) {
  const cell = (value, c, r, style) => {
    const ref = COLUMN_LETTERS[c] + r;
    if (typeof value === "number") return `<c r="${ref}"><v>${value}</v></c>`;
    const text = xmlText(String(value ?? "").slice(0, 32000)); // в ячейке Excel максимум 32 767 символов
    return `<c r="${ref}" t="inlineStr" s="${style}"><is><t xml:space="preserve">${text}</t></is></c>`;
  };

  const table = [COLUMNS, ...rows];
  const body = table.map((row, r) => {
    const style = r === 0 ? 1 : 2; // 1 = жирный заголовок, 2 = перенос текста
    return `<row r="${r + 1}">${row.map((v, c) => cell(v, c, r + 1, style)).join("")}</row>`;
  }).join("");
  const cols = COLUMN_WIDTHS.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("");

  return XML_HEAD + `<worksheet xmlns="${NS}"><sheetViews><sheetView workbookViewId="0">` +
    '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' +
    `<cols>${cols}</cols><sheetData>${body}</sheetData></worksheet>`;
}

const STYLES_XML = XML_HEAD + `<styleSheet xmlns="${NS}">` +
  '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>' +
  '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
  '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
  '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
  '<cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
  '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
  '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf></cellXfs>' +
  '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';

/** Строки таблицы -> байты файла .xlsx (один лист "Chat" с заголовком). */
export function buildXlsx(rows) {
  const REL = "http://schemas.openxmlformats.org/package/2006/relationships";
  return zipStore([
    { name: "[Content_Types].xml", content: XML_HEAD +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>' },
    { name: "_rels/.rels", content: XML_HEAD + `<Relationships xmlns="${REL}">` +
      `<Relationship Id="rId1" Type="${NS_REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
    { name: "xl/workbook.xml", content: XML_HEAD + `<workbook xmlns="${NS}" xmlns:r="${NS_REL}">` +
      '<sheets><sheet name="Chat" sheetId="1" r:id="rId1"/></sheets></workbook>' },
    { name: "xl/_rels/workbook.xml.rels", content: XML_HEAD + `<Relationships xmlns="${REL}">` +
      `<Relationship Id="rId1" Type="${NS_REL}/worksheet" Target="worksheets/sheet1.xml"/>` +
      `<Relationship Id="rId2" Type="${NS_REL}/styles" Target="styles.xml"/></Relationships>` },
    { name: "xl/styles.xml", content: STYLES_XML },
    { name: "xl/worksheets/sheet1.xml", content: sheetXml(rows) },
  ]);
}
