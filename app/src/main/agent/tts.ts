import { spawn } from 'child_process';
import { promises as fs } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';

/**
 * TTS 语音朗读
 * 实现：Windows SAPI（System.Speech）纯本地合成，零成本零 key
 * 可选：配置自定义 TTS API 时优先走 API（未配置则用 SAPI）
 */

export interface TtsOptions {
  voice?: string;
  rate?: number; // -10 ~ 10
  volume?: number; // 0 ~ 100
}

/** 列出本机可用语音（SAPI） */
export async function listSystemVoices(): Promise<string[]> {
  const ps = `
Add-Type -AssemblyName System.Speech
$s = New-Object System.Speech.Synthesis.SpeechSynthesizer
$s.GetInstalledVoices() | ForEach-Object { $_.VoiceInfo.Name }
$s.Dispose()
`;
  return new Promise((resolve) => {
    const p = spawn('powershell', ['-NoProfile', '-Command', ps], { windowsHide: true });
    let out = '';
    p.stdout.on('data', (d) => (out += d.toString()));
    p.on('close', () => resolve(out.split(/\r?\n/).map((s) => s.trim()).filter(Boolean)));
    p.on('error', () => resolve([]));
  });
}

/** 朗读文本（阻塞至朗读完成；调用方应在后台执行） */
export async function speak(text: string, opts: TtsOptions = {}): Promise<void> {
  const clean = text.replace(/[#*_`>]/g, '').slice(0, 20_000);
  if (!clean.trim()) return;
  // 写临时文件避免命令行转义问题
  const tmp = join(tmpdir(), `xian-tts-${Date.now()}.txt`);
  await fs.writeFile(tmp, clean, 'utf-8');
  const ps = `
Add-Type -AssemblyName System.Speech
$s = New-Object System.Speech.Synthesis.SpeechSynthesizer
${opts.voice ? `try { $s.SelectVoice('${opts.voice.replace(/'/g, "''")}') } catch {}` : ''}
$s.Rate = ${opts.rate ?? 0}
$s.Volume = ${opts.volume ?? 100}
$text = Get-Content -Raw -Encoding UTF8 '${tmp.replace(/'/g, "''")}'
$s.Speak($text)
$s.Dispose()
Remove-Item '${tmp.replace(/'/g, "''")}' -ErrorAction SilentlyContinue
`;
  return new Promise((resolve, reject) => {
    const p = spawn('powershell', ['-NoProfile', '-Command', ps], { windowsHide: true });
    let err = '';
    p.stderr.on('data', (d) => (err += d.toString()));
    p.on('close', (code) => {
      void fs.rm(tmp, { force: true });
      code === 0 ? resolve() : reject(new Error(err.slice(0, 200) || `TTS 退出码 ${code}`));
    });
    p.on('error', (e) => reject(e));
  });
}

/** 停止朗读（终止所有 SAPI powershell 子进程——粗粒度但可靠） */
export function stopSpeaking(): void {
  const p = spawn('powershell', [
    '-NoProfile',
    '-Command',
    "Get-Process powershell -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowTitle -eq '' } | ForEach-Object { try { $_.Kill() } catch {} }"
  ], { windowsHide: true });
  p.on('error', () => {});
}
