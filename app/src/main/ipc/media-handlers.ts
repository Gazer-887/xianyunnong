import { ipcMain, BrowserWindow } from 'electron';
import { promises as fs } from 'fs';
import { join } from 'path';
import { app } from 'electron';
import { generateImage } from '../agent/image-gen';
import { speak, stopSpeaking, listSystemVoices } from '../agent/tts';
import { transcribeAudio } from '../agent/stt';
import { generateVideo } from '../agent/video-gen';
import { loadWritingOptions, saveWritingOptions } from '../agent/writing-options';
import { getActiveProject } from './handlers';

/** 媒体任务台：任务注册表（状态/重试/持久化） */
export interface MediaJob {
  id: string;
  kind: 'image' | 'video' | 'audio';
  prompt: string;
  status: 'running' | 'done' | 'failed';
  error?: string;
  resultPath?: string;
  createdAt: number;
  updatedAt: number;
}

const jobs = new Map<string, MediaJob>();

function jobsPath(): string {
  return join(app.getPath('userData'), 'media-jobs.json');
}

async function persistJobs(): Promise<void> {
  try {
    await fs.writeFile(jobsPath(), JSON.stringify([...jobs.values()], null, 2), 'utf-8');
  } catch {
    /* 持久化失败不阻塞任务 */
  }
}

async function loadJobs(): Promise<void> {
  try {
    const list = JSON.parse(await fs.readFile(jobsPath(), 'utf-8')) as MediaJob[];
    for (const j of list) {
      // 重启后 running 任务视为失败（进程已中断）
      jobs.set(j.id, j.status === 'running' ? { ...j, status: 'failed', error: '应用重启中断', updatedAt: Date.now() } : j);
    }
  } catch {
    /* 首次启动无文件 */
  }
}

function notifyWin(win: BrowserWindow | null): void {
  if (win && !win.isDestroyed()) win.webContents.send('media:jobs-changed', [...jobs.values()]);
}

/** 执行媒体生成并跟踪任务状态（image/video 共用） */
async function runJob(
  win: BrowserWindow | null,
  kind: MediaJob['kind'],
  prompt: string,
  existing?: MediaJob
): Promise<MediaJob> {
  const proj = getActiveProject();
  if (!proj) throw new Error('没有已打开的工程');
  const job: MediaJob = existing ?? {
    id: `job-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    kind,
    prompt,
    status: 'running',
    createdAt: Date.now(),
    updatedAt: Date.now()
  };
  job.status = 'running';
  job.error = undefined;
  job.resultPath = undefined;
  job.updatedAt = Date.now();
  jobs.set(job.id, job);
  notifyWin(win);
  void persistJobs();

  try {
    const result =
      kind === 'image'
        ? await generateImage(proj, job.prompt)
        : await generateVideo(proj, job.prompt, (status, sec) => {
            if (win && !win.isDestroyed()) win.webContents.send('media:video-progress', { jobId: job.id, status, sec });
          });
    job.status = 'done';
    job.resultPath = typeof result === 'string' ? result : (result as { relativePath?: string }).relativePath ?? String(result);
    job.updatedAt = Date.now();
  } catch (err) {
    job.status = 'failed';
    job.error = err instanceof Error ? err.message : String(err);
    job.updatedAt = Date.now();
  }
  jobs.set(job.id, job);
  notifyWin(win);
  void persistJobs();
  return job;
}

export function registerMediaIpc(): void {
  void loadJobs();

  ipcMain.handle('media:generate-image', async (e, prompt: string) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    // 不阻塞等待：任务进入台后异步执行，进度经 media:jobs-changed 推送
    void runJob(win, 'image', prompt).catch(() => {});
    return true;
  });

  ipcMain.handle('media:speak', async (_e, text: string, opts?: { voice?: string; rate?: number }) => {
    // 不阻塞调用方：后台朗读
    void speak(text, opts ?? {}).catch(() => {});
    return true;
  });

  ipcMain.handle('media:stop-speak', async () => {
    stopSpeaking();
    return true;
  });

  ipcMain.handle('media:voices', async () => listSystemVoices());

  ipcMain.handle('options:load', async () => loadWritingOptions());
  ipcMain.handle('options:save', async (_e, opts: unknown) => { await saveWritingOptions(opts as never); return true; });

  /** 视频生成（任务台跟踪 + 进度经 media:video-progress 推送） */
  ipcMain.handle('media:generate-video', async (e, prompt: string) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    void runJob(win, 'video', prompt).catch(() => {});
    return true;
  });

  /** 任务列表 + 失败重试 */
  ipcMain.handle('media:jobs', async () => [...jobs.values()].sort((a, b) => b.createdAt - a.createdAt));

  ipcMain.handle('media:retry', async (e, jobId: string) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    const job = jobs.get(jobId);
    if (!job) throw new Error('任务不存在');
    if (job.status !== 'failed') return false;
    void runJob(win, job.kind, job.prompt, job).catch(() => {});
    return true;
  });

  /** STT：渲染层录音 → ArrayBuffer → OpenAI 兼容 /audio/transcriptions（完成登记音频任务） */
  ipcMain.handle('media:transcribe', async (e, audio: ArrayBuffer, mimeType: string) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    try {
      const result = await transcribeAudio(Buffer.from(audio), mimeType);
      const job: MediaJob = {
        id: `job-${Date.now()}-stt`,
        kind: 'audio',
        prompt: `语音转写（${result.provider}/${result.model}）`,
        status: 'done',
        resultPath: result.text.slice(0, 60),
        createdAt: Date.now(),
        updatedAt: Date.now()
      };
      jobs.set(job.id, job);
      notifyWin(win);
      void persistJobs();
      return result;
    } catch (err) {
      const job: MediaJob = {
        id: `job-${Date.now()}-stt`,
        kind: 'audio',
        prompt: '语音转写',
        status: 'failed',
        error: err instanceof Error ? err.message : String(err),
        createdAt: Date.now(),
        updatedAt: Date.now()
      };
      jobs.set(job.id, job);
      notifyWin(win);
      void persistJobs();
      throw err;
    }
  });
}
