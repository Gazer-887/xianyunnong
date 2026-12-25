import * as git from 'isomorphic-git';
import { promises as fs } from 'fs';
import { join } from 'path';

/**
 * 本地版本管理
 * 机制：工程根隐藏 git 仓（纯本地无远端），每次写文件自动快照，按文件查历史、单文件回滚
 */

const AUTHOR = { name: '纤云弄', email: 'xianyunnong@local' };

async function ensureRepo(dir: string): Promise<void> {
  try {
    await git.log({ fs, dir, depth: 1 });
  } catch {
    await git.init({ fs, dir, defaultBranch: 'master' });
    // .gitignore：会话、索引与缓存目录不入版本（向量库可能数十 MB，不能进 git）
    await fs.writeFile(
      join(dir, '.gitignore'),
      '.xianyunnong/sessions/\n.xianyunnong/index/\n.xianyunnong/cache/\nnode_modules/\n',
      'utf-8'
    ).catch(() => {});
  }
}

/** 全工程快照（内容不变时 git 对象去重，无膨胀） */
export async function snapshotProject(dir: string, message: string): Promise<string | null> {
  await ensureRepo(dir);
  try {
    const matrix = await git.statusMatrix({ fs, dir });
    for (const [filepath, head, workdir, stage] of matrix) {
      if (filepath === '.gitignore') continue;
      // workdir 0 = 已删除；与 stage 不一致则 add；删除则 rm
      if (workdir === 0) await git.remove({ fs, dir, filepath });
      else if (head !== workdir || stage !== workdir) await git.add({ fs, dir, filepath });
    }
    const oid = await git.commit({
      fs,
      dir,
      message,
      author: AUTHOR
    });
    return oid;
  } catch {
    return null;
  }
}

/** 单文件版本历史（新→旧） */
export async function listFileVersions(
  dir: string,
  filepath: string
): Promise<Array<{ oid: string; commitMessage: string; timestamp: number }>> {
  await ensureRepo(dir);
  try {
    const commits = await git.log({ fs, dir, filepath, depth: 100 });
    return commits.map((c) => ({
      oid: c.oid,
      commitMessage: c.commit.message.trim(),
      timestamp: c.commit.author.timestamp * 1000
    }));
  } catch {
    return [];
  }
}

/** 单文件回滚到指定版本（并立即打一个回滚快照） */
export async function restoreFileVersion(
  dir: string,
  filepath: string,
  oid: string
): Promise<{ ok: boolean; message: string }> {
  try {
    await ensureRepo(dir);
    const { guardEntryPath } = await import('../project/path-guard');
    const target = guardEntryPath(dir, filepath);
    const blob = await git.readBlob({ fs, dir, oid, filepath });
    const content = Buffer.from(blob.blob).toString('utf-8');
    await fs.writeFile(target, content, 'utf-8');
    await snapshotProject(dir, `回滚 ${filepath}`);
    return { ok: true, message: `已回滚到 ${oid.slice(0, 8)}` };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : String(err) };
  }
}
