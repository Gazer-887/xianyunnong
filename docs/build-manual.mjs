/* 纤云弄使用说明书：Markdown → docx 排版脚本 */
const { createRequire } = await import('module');
const { fileURLToPath } = await import('url');
const path = await import('path');
const HERE = path.dirname(fileURLToPath(import.meta.url));
const req = createRequire(path.join(HERE, '..', 'app', 'package.json'));
const docx = req('docx');
const fs = await import('fs');

const {
  Document, Packer, Paragraph, TextRun, HeadingLevel, AlignmentType,
  Table, TableRow, TableCell, WidthType, BorderStyle, ShadingType,
  LevelFormat, PageBreak, TableOfContents, convertInchesToTwip
} = docx;

const MD = fs.readFileSync(path.join(HERE, '纤云弄使用说明书.md'), 'utf8');
const MAIN = 'd6609c';   // 主色粉
const PURPLE = '9b6bcb'; // 紫
const GRAY = '595560';
const FONT = 'Microsoft YaHei';

// ---- 行内解析：**bold** / `code` / 纯文本 → TextRun[] ----
function inlineRuns(text, opts = {}) {
  const runs = [];
  const re = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let last = 0, m;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) runs.push(new TextRun({ text: text.slice(last, m.index), font: FONT, size: opts.size ?? 22, color: opts.color ?? '333333', italics: opts.italics }));
    const tok = m[0];
    if (tok.startsWith('**')) runs.push(new TextRun({ text: tok.slice(2, -2), font: FONT, size: opts.size ?? 22, bold: true, color: opts.color ?? '222222' }));
    else runs.push(new TextRun({ text: tok.slice(1, -1), font: 'Consolas', size: (opts.size ?? 22) - 2, color: PURPLE, shading: { type: ShadingType.CLEAR, fill: 'f7f1fa' } }));
    last = m.index + tok.length;
  }
  if (last < text.length) runs.push(new TextRun({ text: text.slice(last), font: FONT, size: opts.size ?? 22, color: opts.color ?? '333333', italics: opts.italics }));
  if (runs.length === 0) runs.push(new TextRun({ text: '', font: FONT }));
  return runs;
}

const children = [];
const lines = MD.split('\n');
let i = 0;
let listId = 0;
const numbering = {
  config: [{
    reference: 'bullet-list',
    levels: [{ level: 0, format: LevelFormat.BULLET, text: '•', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 480, hanging: 240 } } } }]
  }]
};

const pushHeading = (text, level) => {
  const sizes = { 1: 44, 2: 32, 3: 26 };
  const colors = { 1: MAIN, 2: MAIN, 3: PURPLE };
  children.push(new Paragraph({
    heading: level === 1 ? HeadingLevel.HEADING_1 : level === 2 ? HeadingLevel.HEADING_2 : HeadingLevel.HEADING_3,
    spacing: { before: level === 1 ? 0 : 320, after: 160 },
    children: [new TextRun({ text, font: FONT, size: sizes[level], bold: true, color: colors[level] })]
  }));
};

const pushTable = (rows) => {
  const nCols = rows[0].length;
  const total = 9360;
  const colW = Array(nCols).fill(Math.floor(total / nCols));
  children.push(new Table({
    width: { size: total, type: WidthType.DXA },
    columnWidths: colW,
    rows: rows.map((cells, ri) => new TableRow({
      children: cells.map((c) => new TableCell({
        width: { size: Math.floor(total / nCols), type: WidthType.DXA },
        shading: ri === 0 ? { type: ShadingType.CLEAR, fill: 'fce7f0' } : undefined,
        margins: { top: 80, bottom: 80, left: 120, right: 120 },
        children: [new Paragraph({ children: inlineRuns(c, { size: 20, color: ri === 0 ? MAIN : '333333' }) })]
      }))
    }))
  }));
  children.push(new Paragraph({ spacing: { after: 120 }, children: [] }));
};

while (i < lines.length) {
  const line = lines[i];

  if (line.startsWith('# ')) {
    // 封面标题
    children.push(new Paragraph({ spacing: { before: 2400, after: 200 }, alignment: AlignmentType.CENTER, children: [new TextRun({ text: line.slice(2), font: FONT, size: 72, bold: true, color: MAIN })] }));
    i++;
    // 封面副题：紧跟的 **…** 行与 ---- 分隔
    while (i < lines.length && lines[i].trim() === '') i++;
    if (i < lines.length && lines[i].startsWith('**')) {
      children.push(new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 120 }, children: inlineRuns(lines[i].replace(/\*\*/g, ''), { size: 26, color: GRAY }) }));
      i++;
    }
    while (i < lines.length && lines[i].trim() === '') i++;
    // 简介段
    if (i < lines.length && lines[i].startsWith('纤云弄是')) {
      children.push(new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 200, after: 200 }, children: inlineRuns(lines[i], { size: 22 }) }));
      i++;
    }
    children.push(new Paragraph({ children: [new PageBreak()] }));
    // 目录
    children.push(new Paragraph({ children: [new TextRun({ text: '目录', font: FONT, size: 32, bold: true, color: MAIN })], spacing: { after: 160 } }));
    children.push(new Paragraph({ children: [new TextRun({ text: '（在 Word 中右键目录 → 更新域，即可生成/刷新页码）', font: FONT, size: 18, color: GRAY, italics: true })], spacing: { after: 120 } }));
    children.push(new (docx.TableOfContents)('目录', { hyperlink: true, headingStyleRange: '1-3' }));
    children.push(new Paragraph({ children: [new PageBreak()] }));
    continue;
  }

  if (line.startsWith('## ')) { pushHeading(line.slice(3), 2); i++; continue; }
  if (line.startsWith('### ')) { pushHeading(line.slice(4), 3); i++; continue; }

  if (line.trim() === '---') {
    children.push(new Paragraph({
      spacing: { before: 200, after: 200 },
      border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: 'f0cee0' } },
      children: []
    }));
    i++; continue;
  }

  // 表格
  if (line.trim().startsWith('|')) {
    const rows = [];
    while (i < lines.length && lines[i].trim().startsWith('|')) {
      const cells = lines[i].trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      if (!cells.every((c) => /^:?-+:?$/.test(c))) rows.push(cells);
      i++;
    }
    pushTable(rows);
    continue;
  }

  // 无序列表
  if (/^- /.test(line)) {
    children.push(new Paragraph({
      numbering: { reference: 'bullet-list', level: 0 },
      spacing: { after: 60 },
      children: inlineRuns(line.slice(2))
    }));
    i++; continue;
  }

  // 有序列表（保留字面编号）
  if (/^\d+\. /.test(line)) {
    children.push(new Paragraph({
      spacing: { after: 60, indent: { left: 360 } },
      children: inlineRuns(line)
    }));
    i++; continue;
  }

  // 引用
  if (line.startsWith('> ')) {
    children.push(new Paragraph({
      spacing: { after: 120, indent: { left: 360 } },
      border: { left: { style: BorderStyle.SINGLE, size: 12, color: PURPLE } },
      children: inlineRuns(line.slice(2), { color: GRAY, size: 20 })
    }));
    i++; continue;
  }

  // 空行
  if (line.trim() === '') { i++; continue; }

  // 普通段落
  children.push(new Paragraph({ spacing: { after: 120, line: 340 }, children: inlineRuns(line) }));
  i++;
}

const doc = new Document({
  numbering,
  features: { updateFields: true },
  styles: {
    default: { document: { run: { font: FONT, size: 22 } } }
  },
  sections: [{
    properties: { page: { margin: { top: 1440, bottom: 1440, left: 1440, right: 1440 } } },
    children
  }]
});

const buf = await Packer.toBuffer(doc);
const OUT_DIR = path.join(HERE, 'out');
fs.mkdirSync(OUT_DIR, { recursive: true });
const OUT = path.join(OUT_DIR, '纤云弄使用说明书.docx');
fs.writeFileSync(OUT, buf);
console.log('written:', OUT, buf.length, 'bytes');
