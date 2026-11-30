#!/usr/bin/env node
/**
 * Automated verification harness for ChromeFingerPrinter (Chromium 148.0.7778.215 Win64 / macOS arm64).
 * Launches the compiled or portable Chromium against the local WebUI /audit endpoint across 5
 * cross-OS & touchscreen scenarios and verifies all 27 audit checks (PASS=27, WARN=0, FAIL=0) end-to-end.
 */
import { spawn, execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const STUDIO_ROOT = path.resolve(__dirname, '..');
const IS_WIN = process.platform === 'win32';
const IS_MAC = process.platform === 'darwin';
const WEBUI_BASE = process.env.WEBUI_BASE || 'http://127.0.0.1:17890';

function resolveChromiumBin() {
  if (process.env.CHROMIUM_BIN) return process.env.CHROMIUM_BIN;
  const candidates = IS_WIN
    ? [
        path.join(STUDIO_ROOT, 'windows-build/build/src/out/Default/chrome.exe'),
        path.join(STUDIO_ROOT, 'chrome-win64/chrome.exe'),
      ]
    : IS_MAC
      ? [
          path.join(STUDIO_ROOT, 'macos-build/build/src/out/Default/Chromium.app/Contents/MacOS/Chromium'),
          path.join(STUDIO_ROOT, 'chrome-macos-arm64/Chromium.app/Contents/MacOS/Chromium'),
          path.join(STUDIO_ROOT, 'Chromium.app/Contents/MacOS/Chromium'),
        ]
      : [
          path.join(STUDIO_ROOT, 'linux-build/build/src/out/Default/chrome'),
          path.join(STUDIO_ROOT, 'chrome-linux64/chrome'),
        ];
  for (const c of candidates) {
    if (fsSync.existsSync(c)) return c;
  }
  return candidates[0];
}

const CHROMIUM_BIN = resolveChromiumBin();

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
    extraArgs: ['--fingerprint=1002', '--fingerprint-brand=Chrome', '--lang=en-US', '--accept-lang=en-US,en'],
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
    expect: { timezone: 'Asia/Shanghai', screen: '1512×982', dpr: 2, maxTouchPoints: 0 },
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
      '--fingerprint-max-touch-points=0',
      '--timezone=America/Los_Angeles',
      '--lang=en-US',
      '--accept-lang=en-US,en',
    ],
    expect: { timezone: 'America/Los_Angeles', screen: '1920×1080', dpr: 1, maxTouchPoints: 0 },
  },
  {
    id: 'verify-linux-spoof',
    label: 'Linux Spoof (Mesa OpenGL + Linux fonts + UTC + non-touch)',
    extraArgs: [
      '--fingerprint=778899001',
      '--fingerprint-platform=linux',
      '--fingerprint-platform-version=6.14.0',
      '--fingerprint-brand=Chrome',
      '--fingerprint-screen-width=1920',
      '--fingerprint-screen-height=1080',
      '--fingerprint-device-scale-factor=1',
      '--fingerprint-max-touch-points=0',
      '--timezone=UTC',
      '--lang=en-US',
      '--accept-lang=en-US,en',
    ],
    expect: { timezone: 'UTC', screen: '1920×1080', dpr: 1, maxTouchPoints: 0 },
  },
  {
    id: 'verify-windows-touch-laptop',
    label: 'Windows 11 Touchscreen Laptop (10-point touch + Precision Touchpad @1.25x)',
    extraArgs: [
      '--fingerprint=556677881',
      '--fingerprint-platform=windows',
      '--fingerprint-platform-version=19.0.0',
      '--fingerprint-brand=Chrome',
      '--fingerprint-screen-width=1920',
      '--fingerprint-screen-height=1080',
      '--fingerprint-device-scale-factor=1.25',
      '--fingerprint-max-touch-points=10',
      '--timezone=Asia/Shanghai',
      '--lang=zh-CN',
      '--accept-lang=zh-CN,zh,en-US,en',
    ],
    expect: { timezone: 'Asia/Shanghai', screen: '1920×1080', dpr: 1.25, maxTouchPoints: 10 },
  },
];

async function preflight() {
  if (!fsSync.existsSync(CHROMIUM_BIN)) {
    console.error(`ERROR: Chromium binary not found: ${CHROMIUM_BIN}`);
    console.error('Set CHROMIUM_BIN or extract the prebuilt portable ZIP into the repo root.');
    process.exit(1);
  }
  try {
    const res = await fetch(`${WEBUI_BASE}/api/system`, { signal: AbortSignal.timeout(3000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
  } catch (err) {
    console.error(`ERROR: WebUI server is not reachable at ${WEBUI_BASE} (${err.message}).`);
    console.error('Start it first with: node webui/server.mjs');
    process.exit(1);
  }
}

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
    '--',
    url,
  ];

  console.log(`\n=== [${sc.id}] ${sc.label} ===`);
  const beforeTs = Date.now();
  let spawnErr = null;
  const proc = spawn(CHROMIUM_BIN, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  proc.stdout.resume();
  let stderrTail = '';
  proc.stderr.on('data', (d) => {
    stderrTail = (stderrTail + d.toString('utf8')).slice(-2000);
  });
  proc.on('error', (err) => {
    spawnErr = err;
  });

  let report = null;
  try {
    const deadline = Date.now() + 25_000;
    while (Date.now() < deadline && !spawnErr) {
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
  } finally {
    await killProcessTree(proc);
    await fs.rm(userDataDir, { recursive: true, force: true, ...(IS_WIN ? { maxRetries: 6, retryDelay: 200 } : {}) }).catch(() => {});
  }

  if (spawnErr) {
    console.error(`FAILED: spawn error: ${spawnErr.message}`);
    return false;
  }
  if (!report) {
    console.error(`FAILED: No audit report received within timeout. stderr:\n${stderrTail}`);
    return false;
  }

  console.log(`Summary: PASS=${report.summary.pass} WARN=${report.summary.warn} FAIL=${report.summary.fail}`);
  let extraOk = true;
  if (sc.expect) {
    const tzCheck = report.checks.find((c) => c.id === 'M4-screen-tz-wd');
    const mmCheck = report.checks.find((c) => c.id === 'M7-matchMedia');
    if (sc.expect.timezone && tzCheck?.data?.tz !== sc.expect.timezone) {
      console.error(`  [FAIL] expected timezone=${sc.expect.timezone}, got ${tzCheck?.data?.tz}`);
      extraOk = false;
    }
    if (sc.expect.screen) {
      const actualScreen = tzCheck?.data?.screen ? `${tzCheck.data.screen.w}×${tzCheck.data.screen.h}` : 'unknown';
      if (actualScreen !== sc.expect.screen) {
        console.error(`  [FAIL] expected screen=${sc.expect.screen}, got ${actualScreen}`);
        extraOk = false;
      }
    }
    if (sc.expect.dpr && Math.abs((tzCheck?.data?.screen?.dpr ?? 0) - sc.expect.dpr) > 0.01) {
      console.error(`  [FAIL] expected dpr=${sc.expect.dpr}, got ${tzCheck?.data?.screen?.dpr}`);
      extraOk = false;
    }
    if (sc.expect.maxTouchPoints !== undefined && mmCheck?.data?.touchPts !== sc.expect.maxTouchPoints) {
      console.error(`  [FAIL] expected maxTouchPoints=${sc.expect.maxTouchPoints}, got ${mmCheck?.data?.touchPts}`);
      extraOk = false;
    }
  }
  for (const c of report.checks) {
    if (c.status !== 'PASS') {
      console.log(`  [${c.status}] ${c.id}: ${c.detail}`);
    }
  }
  return report.summary.fail === 0 && report.summary.warn === 0 && extraOk;
}

await preflight();
let allOk = true;
for (const sc of SCENARIOS) {
  const ok = await runScenario(sc);
  if (!ok) allOk = false;
}
process.exit(allOk ? 0 : 1);
