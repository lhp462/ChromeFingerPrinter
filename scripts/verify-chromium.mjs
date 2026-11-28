#!/usr/bin/env node
/**
 * Automated verification harness for locally built fingerprint-chromium (148.0.7778.215 arm64).
 * Launches the compiled Chromium against the local WebUI /audit endpoint across multiple
 * configurations and verifies all audited fixes end-to-end.
 */
import { spawn, execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const IS_WIN = process.platform === 'win32';
const IS_MAC = process.platform === 'darwin';
const WEBUI_BASE = process.env.WEBUI_BASE || 'http://127.0.0.1:17890';
const DEFAULT_BIN = IS_WIN
  ? path.resolve(__dirname, '../windows-build/build/src/out/Default/chrome.exe')
  : IS_MAC
    ? path.resolve(__dirname, '../macos-build/build/src/out/Default/Chromium.app/Contents/MacOS/Chromium')
    : path.resolve(__dirname, '../linux-build/build/src/out/Default/chrome');
const CHROMIUM_BIN = process.env.CHROMIUM_BIN || DEFAULT_BIN;

async function killProcessTree(proc) {
  if (!proc || proc.exitCode !== null) return;
  if (IS_WIN && proc.pid) {
    await new Promise((resolve) => {
      execFile('taskkill', ['/PID', String(proc.pid), '/T', '/F'], { windowsHide: true, timeout: 4000 }, () => resolve());
    });
    return;
  }
  try { proc.kill('SIGTERM'); } catch {}
  await new Promise((r) => setTimeout(r, 400));
  try { proc.kill('SIGKILL'); } catch {}
}

const SCENARIOS = [
  {
    id: IS_WIN ? 'verify-windows-default' : 'verify-macos-default',
    label: IS_WIN
      ? 'Windows Default (no --fingerprint-platform -> must default to Windows D3D11)'
      : 'macOS Default (no --fingerprint-platform -> must default to Apple Metal, NOT Windows D3D11)',
    extraArgs: ['--fingerprint=1002', '--fingerprint-brand=Chrome'],
  },
  {
    id: 'verify-macos-custom-screen',
    label: IS_WIN
      ? 'macOS Spoofed on Windows + Custom Screen/DPR + Timezone + Negative Seed Safety'
      : 'macOS Explicit + Custom Screen/DPR + Timezone + Negative Seed Safety',
    extraArgs: [
      '--fingerprint=-424242',
      '--fingerprint-platform=macOS',
      '--fingerprint-platform-version=27.0.0',
      '--fingerprint-brand=Chrome',
      '--fingerprint-screen-width=1512',
      '--fingerprint-screen-height=982',
      '--fingerprint-device-scale-factor=2',
      '--timezone=Asia/Shanghai',
      '--lang=zh-CN',
    ],
  },
  {
    id: 'verify-windows-spoof',
    label: IS_WIN
      ? 'Windows 11 Explicit (non-numeric seed crash safety + Edge brand + custom screen)'
      : 'Windows 11 Spoofed on Apple Silicon Mac (non-numeric seed crash safety + Edge brand)',
    extraArgs: [
      '--fingerprint=my-custom-seed-abc',
      '--fingerprint-platform=Windows',
      '--fingerprint-platform-version=19.0.0',
      '--fingerprint-brand=Edge',
      '--fingerprint-screen-width=1920',
      '--fingerprint-screen-height=1080',
      '--fingerprint-device-scale-factor=1',
      '--timezone=America/Los_Angeles',
      '--lang=en-US',
      '--accept-lang=en-US,en',
    ],
    expect: { timezone: 'America/Los_Angeles', screen: '1920×1080', dpr: 1 },
  },
];

async function runScenario(sc) {
  const userDataDir = await fs.mkdtemp(path.join(os.tmpdir(), `fp-verify-${sc.id}-`));
  const url = `${WEBUI_BASE}/audit?profileId=${encodeURIComponent(sc.id)}`;
  const args = [
    `--user-data-dir=${userDataDir}`,
    ...(IS_MAC ? ['--use-mock-keychain'] : []),
    '--no-first-run',
    '--no-default-browser-check',
    '--headless=new',
    '--disable-gpu-sandbox',
    ...sc.extraArgs,
    url,
  ];

  console.log(`\n=== [${sc.id}] ${sc.label} ===`);
  const beforeTs = Date.now();
  const proc = spawn(CHROMIUM_BIN, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  let stderrTail = '';
  proc.stderr.on('data', (d) => {
    stderrTail = (stderrTail + d.toString('utf8')).slice(-2000);
  });

  let report = null;
  const deadline = Date.now() + 25_000;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 700));
    try {
      const r = await fetch(`${WEBUI_BASE}/api/audit-report?id=${encodeURIComponent(sc.id)}`);
      const data = await r.json();
      if (data && new Date(data.receivedAt).getTime() >= beforeTs) {
        report = data;
        break;
      }
    } catch {}
    if (proc.exitCode !== null) break;
  }

  await killProcessTree(proc);
  await fs.rm(userDataDir, { recursive: true, force: true, ...(IS_WIN ? { maxRetries: 6, retryDelay: 200 } : {}) }).catch(() => {});

  if (!report) {
    console.error(`FAILED: No audit report received within timeout. stderr:\n${stderrTail}`);
    return false;
  }

  console.log(`Summary: PASS=${report.summary.pass} WARN=${report.summary.warn} FAIL=${report.summary.fail}`);
  let extraOk = true;
  if (sc.expect) {
    const tzCheck = report.checks.find((c) => c.id === 'M4-screen-tz-wd');
    if (sc.expect.timezone && tzCheck?.data?.tz !== sc.expect.timezone) {
      console.error(`  [FAIL] expected timezone=${sc.expect.timezone}, got ${tzCheck?.data?.tz}`);
      extraOk = false;
    }
    if (sc.expect.dpr && tzCheck?.data?.screen?.dpr !== sc.expect.dpr) {
      console.error(`  [FAIL] expected dpr=${sc.expect.dpr}, got ${tzCheck?.data?.screen?.dpr}`);
      extraOk = false;
    }
  }
  for (const c of report.checks) {
    if (c.status !== 'PASS') {
      console.log(`  [${c.status}] ${c.id}: ${c.detail}`);
    }
  }
  return report.summary.fail === 0 && extraOk;
}

let allOk = true;
for (const sc of SCENARIOS) {
  const ok = await runScenario(sc);
  if (!ok) allOk = false;
}
process.exit(allOk ? 0 : 1);
