import { promises as fs } from 'fs';
import { join } from 'path';
import { app } from 'electron';

export interface Solution {
  id: string;
  name: string;
  description: string;
  agents: string[];
  skills: string[];
  createdAt: number;
}

function solutionsPath(): string {
  return join(app.getPath('userData'), 'solutions.json');
}

export async function listSolutions(): Promise<Solution[]> {
  try {
    return JSON.parse(await fs.readFile(solutionsPath(), 'utf-8')) as Solution[];
  } catch {
    return [];
  }
}

export async function saveSolution(sol: Solution): Promise<void> {
  const all = await listSolutions();
  const idx = all.findIndex((s) => s.id === sol.id);
  if (idx >= 0) all[idx] = sol;
  else all.push(sol);
  await fs.writeFile(solutionsPath(), JSON.stringify(all, null, 2), 'utf-8');
}

export async function deleteSolution(id: string): Promise<void> {
  const all = await listSolutions();
  await fs.writeFile(solutionsPath(), JSON.stringify(all.filter((s) => s.id !== id), null, 2), 'utf-8');
}
