#!/usr/bin/env node
/**
 * Automated verification harness for locally built fingerprint-chromium (148.0.7778.215 arm64).
 * Launches the compiled Chromium against the local WebUI /audit endpoint across multiple
 * configurations and verifies all audited fixes end-to-end.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEBUI_BASE = process.env.WEBUI_BASE || 'http://127.0.0.1:17890';
const CHROMIUM_BIN =
  process.env.CHROMIUM_BIN ||
  path.resolve(__dirname, '../macos-build/build/src/out/Default/Chromium.app/Contents/MacOS/Chromium');

const SCENARIOS = [
  {
    id: 'verify-macos-default',
    label: 'macOS Default (no --fingerprint-platform -> must default to Apple Metal, NOT Windows D3D11)',
    extraArgs: ['--fingerprint=1002', '--fingerprint-brand=Chrome'],
  },
  {
    id: 'verify-macos-custom-screen',
    label: 'macOS Explicit + Custom Screen/DPR + Timezone + Negative Seed Safety',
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
    label: 'Windows 11 Spoofed on Apple Silicon Mac (non-numeric seed crash safety + Edge brand)',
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
    '--use-mock-keychain',
    '--no-first-run',
    '--no-default-browser-check',
    '--headless=new',
    '--disable-gpu-sandbox',
    ...sc.extraArgs,
    url,
  ];

  console.log(`\n=== [${sc.id}] ${sc.label} ===`);
  const beforeTs = Date.now();
  const proc = spawn(CHROMIUM_BIN, args, { stdio: ['ignore', 'pipe', 'pipe'] });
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

  try { proc.kill('SIGTERM'); } catch {}
  await new Promise((r) => setTimeout(r, 400));
  try { proc.kill('SIGKILL'); } catch {}
  await fs.rm(userDataDir, { recursive: true, force: true });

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
