import { promises as fs } from 'fs';
import { join } from 'path';
import { PROJECT_META_FILE, type ProjectFile } from '@xianyunnong/schema';

/** 工程元数据原子写入（tmp + rename） */
export async function writeMetaFile(rootPath: string, meta: ProjectFile): Promise<void> {
  const target = join(rootPath, PROJECT_META_FILE);
  const tmp = target + '.tmp';
  await fs.writeFile(tmp, JSON.stringify(meta, null, 2), 'utf-8');
  await fs.rename(tmp, target);
}
