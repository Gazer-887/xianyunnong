import { promises as fs } from 'fs';
import { join, dirname } from 'path';
import { app } from 'electron';
import type { ProjectProjection } from '../project/service';

/**
 * 技能系统（本地 md 存储）
 * 技能 = 工程 skills/ 目录下的 md 手册，注入智能体系统提示词
 */

export interface SkillEntry {
  id: string;
  name: string;
  relativePath: string;
  content: string;
  /** 触发条件描述（可选，帮助智能体判断何时应用） */
  trigger?: string;
  enabled: boolean;
}

function skillsDir(root: string): string {
  return join(root, 'skills');
}

/** 内置技能库：随包分发的技能（resources/skills），只读展示 + 安装到工程 */
export function builtinSkillsDir(): string {
  return app.isPackaged
    ? join(process.resourcesPath, 'skills')
    : join(app.getAppPath(), 'resources', 'skills');
}

export async function listBuiltinSkills(): Promise<Array<{ name: string; size: number; description: string }>> {
  const dir = builtinSkillsDir();
  try {
    const files = await fs.readdir(dir);
    const out: Array<{ name: string; size: number; description: string }> = [];
    for (const f of files.filter((x) => x.endsWith('.md'))) {
      const content = await fs.readFile(join(dir, f), 'utf-8').catch(() => '');
      // 描述取首个二级标题或首段非注释文本
      const body = content.replace(/^<!--[\s\S]*?-->\n?/gm, '');
      const h2 = body.match(/^## .+$/m)?.[0]?.replace(/^## /, '');
      const para = body.split('\n').map((l) => l.trim()).find((l) => l && !l.startsWith('#')) ?? '';
      out.push({ name: f.replace(/\.md$/, ''), size: content.length, description: (h2 ?? para).slice(0, 60) });
    }
    return out;
  } catch {
    return [];
  }
}

export async function installBuiltinSkill(name: string, rootPath: string): Promise<{ ok: boolean; message: string }> {
  const safe = name.replace(/[\\/:*?"<>|]/g, '_');
  const src = join(builtinSkillsDir(), safe + '.md');
  const dest = join(skillsDir(rootPath), safe + '.md');
  try {
    await fs.access(dest);
    return { ok: false, message: '工程中已存在同名技能：' + safe };
  } catch { /* 不存在，继续 */ }
  await fs.mkdir(skillsDir(rootPath), { recursive: true });
  await fs.copyFile(src, dest);
  return { ok: true, message: '已安装到工程：skills/' + safe + '.md' };
}

export async function listSkills(proj: ProjectProjection): Promise<SkillEntry[]> {
  const dir = skillsDir(proj.rootPath);
  try {
    const files = await fs.readdir(dir);
    const out: SkillEntry[] = [];
    for (const f of files.filter((x) => x.endsWith('.md'))) {
      const content = await fs.readFile(join(dir, f), 'utf-8').catch(() => '');
      const name = f.replace(/\.md$/, '');
      // 从 frontmatter 提取 trigger 和 enabled
      const triggerMatch = content.match(/<!-- trigger: (.+?) -->/);
      const enabledMatch = content.match(/<!-- enabled: (true|false) -->/);
      out.push({
        id: `skill-${f}`,
        name,
        relativePath: `skills/${f}`,
        content,
        trigger: triggerMatch?.[1],
        enabled: enabledMatch ? enabledMatch[1] === 'true' : true
      });
    }
    return out;
  } catch {
    return [];
  }
}

export async function createSkill(
  proj: ProjectProjection,
  name: string,
  content: string,
  trigger?: string
): Promise<SkillEntry> {
  const dir = skillsDir(proj.rootPath);
  await fs.mkdir(dir, { recursive: true });
  const safeName = name.replace(/[\\/:*?"<>|]/g, '_');
  const rel = `skills/${safeName}.md`;
  const header = [
    trigger ? `<!-- trigger: ${trigger} -->` : '',
    '<!-- enabled: true -->'
  ].filter(Boolean).join('\n');
  await fs.writeFile(join(dir, `${safeName}.md`), `${header}\n${content}`, 'utf-8');
  return {
    id: `skill-${safeName}.md`,
    name: safeName,
    relativePath: rel,
    content,
    trigger,
    enabled: true
  };
}

export async function updateSkill(
  proj: ProjectProjection,
  name: string,
  content: string,
  trigger?: string,
  enabled?: boolean
): Promise<void> {
  const safeName = name.replace(/[\\/:*?"<>|]/g, '_');
  const filePath = join(skillsDir(proj.rootPath), `${safeName}.md`);
  // 保留已有 frontmatter 或用新值
  const old = await fs.readFile(filePath, 'utf-8').catch(() => '');
  const oldTrigger = trigger ?? old.match(/<!-- trigger: (.+?) -->/)?.[1];
  const oldEnabled = enabled ?? (old.match(/<!-- enabled: (true|false) -->/)?.[1] === 'false' ? false : true);
  const header = [
    oldTrigger ? `<!-- trigger: ${oldTrigger} -->` : '',
    `<!-- enabled: ${oldEnabled} -->`
  ].filter(Boolean).join('\n');
  // 去掉旧的 frontmatter 行再写
  const body = content.replace(/^<!--.*?-->\n?/gm, '').trim();
  await fs.writeFile(filePath, `${header}\n${body}`, 'utf-8');
}

export async function deleteSkill(proj: ProjectProjection, name: string): Promise<void> {
  const safeName = name.replace(/[\\/:*?"<>|]/g, '_');
  await fs.rm(join(skillsDir(proj.rootPath), `${safeName}.md`), { force: true });
}

export async function toggleSkill(proj: ProjectProjection, name: string, enabled: boolean): Promise<void> {
  const safeName = name.replace(/[\\/:*?"<>|]/g, '_');
  const filePath = join(skillsDir(proj.rootPath), `${safeName}.md`);
  const content = await fs.readFile(filePath, 'utf-8').catch(() => '');
  const body = content.replace(/^<!--.*?-->\n?/gm, '').trim();
  const trigger = content.match(/<!-- trigger: (.+?) -->/)?.[1];
  const header = [
    trigger ? `<!-- trigger: ${trigger} -->` : '',
    `<!-- enabled: ${enabled} -->`
  ].filter(Boolean).join('\n');
  await fs.writeFile(filePath, `${header}\n${body}`, 'utf-8');
}

/** 收集启用的技能内容 → 注入系统提示词 */
export async function collectEnabledSkills(proj: ProjectProjection): Promise<string> {
  const skills = await listSkills(proj);
  const enabled = skills.filter((s) => s.enabled && s.content.trim());
  if (enabled.length === 0) return '';
  return enabled
    .map((s) => `### 技能：${s.name}\n${s.content.replace(/^<!--.*?-->\n?/gm, '').trim()}`)
    .join('\n\n');
}

/** 按名字定向收集技能（智能体关联 / 方案应用；应用即生效，不看 enabled 开关） */
export async function collectSkillsByNames(proj: ProjectProjection, names: string[]): Promise<string> {
  if (!names || names.length === 0) return '';
  const skills = await listSkills(proj);
  const picked = names
    .map((n) => skills.find((s) => s.name === n))
    .filter((s): s is NonNullable<typeof s> => !!s && s.content.trim().length > 0);
  if (picked.length === 0) return '';
  return picked
    .map((s) => `### 技能：${s.name}\n${s.content.replace(/^<!--.*?-->\n?/gm, '').trim()}`)
    .join('\n\n');
}
