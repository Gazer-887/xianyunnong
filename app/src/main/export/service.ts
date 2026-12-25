import { promises as fs } from 'fs';
import { join } from 'path';
import type { ProjectProjection } from '../project/service';
import { entriesOf } from '../project/service';

/** 导出（docx / TXT） */

function stripFrontMatter(md: string): string {
  return md.replace(/^---\n[\s\S]*?\n---\n/, '');
}

/** 收集章节正文（按 fileTreeOrder 顺序） */
async function collectChapters(proj: ProjectProjection): Promise<Array<{ title: string; body: string }>> {
  const order = proj.meta.fileTreeOrder['chapters'] ?? [];
  const list = entriesOf(proj.meta, 'chapters');
  const byPath = new Map(list.map((e) => [e.relativePath, e]));
  const ordered = order.length
    ? order.map((p) => byPath.get(p)).filter((x): x is NonNullable<typeof x> => !!x)
    : list;
  const out: Array<{ title: string; body: string }> = [];
  for (const e of ordered) {
    const raw = await fs.readFile(join(proj.rootPath, e.relativePath), 'utf-8').catch(() => '');
    const body = stripFrontMatter(raw).replace(/^#\s+.*\n/, '').trim();
    if (body) out.push({ title: e.title, body });
  }
  return out;
}

export async function exportTxt(proj: ProjectProjection, targetPath: string): Promise<{ chars: number }> {
  const chapters = await collectChapters(proj);
  const text = [
    `《${proj.meta.name}》`,
    '',
    ...chapters.map((c) => `${c.title}\n\n${c.body}\n\n${'─'.repeat(20)}\n`)
  ].join('\n');
  await fs.writeFile(targetPath, text, 'utf-8');
  return { chars: text.length };
}

export async function exportDocx(proj: ProjectProjection, targetPath: string): Promise<{ chars: number }> {
  const chapters = await collectChapters(proj);
  // 动态 import 避免启动开销
  const { Document, Packer, Paragraph, TextRun, HeadingLevel } = await import('docx');
  const children: InstanceType<typeof Paragraph>[] = [];
  children.push(new Paragraph({ text: `《${proj.meta.name}》`, heading: HeadingLevel.TITLE }));
  let chars = 0;
  for (const c of chapters) {
    children.push(new Paragraph({ text: c.title, heading: HeadingLevel.HEADING_1 }));
    for (const para of c.body.split(/\n{2,}/)) {
      const t = para.trim();
      if (!t) continue;
      chars += t.length;
      children.push(
        new Paragraph({
          children: [new TextRun({ text: t, size: 24 })],
          spacing: { after: 200, line: 360 },
          indent: { firstLine: 480 }
        })
      );
    }
  }
  const doc = new Document({ sections: [{ children }] });
  const buf = await Packer.toBuffer(doc);
  await fs.writeFile(targetPath, buf);
  return { chars };
}
