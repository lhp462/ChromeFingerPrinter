import http from 'node:http';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import net from 'node:net';
import crypto from 'node:crypto';
import { spawn, execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  parseProxySpec,
  isIpLiteral,
  hashProxyKey,
  redactProxyUrl,
  createLocalAuthProxyRelay,
  probeProxyExitIp,
  probeProxyLatency,
} from './proxy-helper.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const STUDIO_ROOT = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(__dirname, 'public');
const DATA_DIR = path.join(__dirname, 'data');
const PROFILES_FILE = path.join(DATA_DIR, 'profiles.json');
const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');
const USER_DATA_ROOT = path.join(DATA_DIR, 'user-data');

const HOST = process.env.HOST || '127.0.0.1';
const PORT = Number(process.env.PORT || 17890);

const IS_WIN = process.platform === 'win32';
const IS_MAC = process.platform === 'darwin';
const HOST_FP_PLATFORM = IS_WIN ? 'windows' : (IS_MAC ? 'macos' : 'linux');

const CANDIDATE_BINARIES = IS_WIN
  ? [
      path.join(STUDIO_ROOT, 'windows-build/build/src/out/Default/chrome.exe'),
      path.join(STUDIO_ROOT, 'windows-build/build/src/out/Release/chrome.exe'),
      path.join(STUDIO_ROOT, 'chrome-win64/chrome.exe'),
      path.join(STUDIO_ROOT, 'out/Default/chrome.exe'),
      ...(process.env.LOCALAPPDATA ? [path.join(process.env.LOCALAPPDATA, 'Chromium/Application/chrome.exe')] : []),
      ...(process.env.ProgramFiles ? [path.join(process.env.ProgramFiles, 'Chromium/Application/chrome.exe')] : []),
      ...(process.env['ProgramFiles(x86)'] ? [path.join(process.env['ProgramFiles(x86)'], 'Chromium/Application/chrome.exe')] : []),
    ]
  : IS_MAC
    ? [
        path.join(STUDIO_ROOT, 'macos-build/build/src/out/Default/Chromium.app/Contents/MacOS/Chromium'),
        path.join(STUDIO_ROOT, 'chrome-macos-arm64/Chromium.app/Contents/MacOS/Chromium'),
        path.join(STUDIO_ROOT, 'Chromium.app/Contents/MacOS/Chromium'),
        '/Applications/Chromium.app/Contents/MacOS/Chromium',
        path.join(os.homedir(), 'Applications/Chromium.app/Contents/MacOS/Chromium'),
      ]
    : [
        path.join(STUDIO_ROOT, 'linux-build/build/src/out/Default/chrome'),
        '/usr/bin/chromium',
        '/usr/bin/chromium-browser',
      ];

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

// Runtime state
/** @type {Map<string, { proc: import('node:child_process').ChildProcess, pid: number, cdpPort: number, startedAt: string, args: string[], logs: string[] }>} */
const runningInstances = new Map();
/** @type {Map<string, Promise<any>>} */
const launchingProfiles = new Map();
/** @type {Set<number>} */
const reservedCdpPorts = new Set();
/** @type {Set<import('node:http').ServerResponse>} */
const sseClients = new Set();
/** @type {Map<string, any>} */
const latestAuditReports = new Map();
/** @type {Map<string, { result: any, updatedAtMs: number }>} */
const proxyLatencyCache = new Map();
/** @type {Map<string, Promise<any>>} */
const proxyLatencyInFlight = new Map();
/** @type {Map<string, Promise<any>>} */
const fileWriteLocks = new Map();

function withFileLock(filePath, fn) {
  const prev = fileWriteLocks.get(filePath) || Promise.resolve();
  const next = prev.then(fn, fn);
  const settled = next.then(() => {}, () => {});
  fileWriteLocks.set(filePath, settled);
  return next;
}

const ALLOWED_BINARY_NAMES = new Set([
  'chrome.exe', 'chromium.exe', 'msedge.exe', 'brave.exe',
  'chromium', 'chrome', 'google chrome', 'microsoft edge', 'brave browser',
]);

function isAllowedBrowserBinaryPath(binPath) {
  if (!binPath) return false;
  const base = path.basename(String(binPath)).toLowerCase();
  return ALLOWED_BINARY_NAMES.has(base);
}

const BLOCKED_CUSTOM_FLAGS = new Set([
  '--gpu-launcher',
  '--renderer-cmd-prefix',
  '--utility-cmd-prefix',
  '--browser-cmd-prefix',
  '--plugin-launcher',
  '--nacl-loader-cmd-prefix',
  '--user-data-dir',
  '--remote-debugging-port',
  '--remote-debugging-address',
  '--remote-debugging-pipe',
  '--remote-allow-origins',
  '--load-extension',
  '--disable-extensions-except',
  '--no-sandbox',
  '--disable-web-security',
  '--allow-file-access-from-files',
  '--proxy-pac-url',
  '--disk-cache-dir',
]);

function sanitizeCustomArgs(raw) {
  const tokens = splitShellArgs(String(raw || '').trim());
  const safe = [];
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (!tok.startsWith('-')) continue;
    const eqIdx = tok.indexOf('=');
    const flagName = (eqIdx !== -1 ? tok.slice(0, eqIdx) : tok).toLowerCase();
    if (BLOCKED_CUSTOM_FLAGS.has(flagName) || flagName.endsWith('-cmd-prefix') || flagName.endsWith('-launcher')) {
      if (eqIdx === -1 && i + 1 < tokens.length && !tokens[i + 1].startsWith('-')) {
        i++; // skip paired value argument
      }
      continue;
    }
    safe.push(tok);
  }
  return safe.join(' ');
}

function sanitizeStartupUrl(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (s.toLowerCase() === 'about:blank') return 'about:blank';
  try {
    const u = new URL(s);
    if (u.protocol === 'http:' || u.protocol === 'https:') {
      return u.toString();
    }
  } catch {}
  return '';
}

function generateSecureSeed() {
  const buf = crypto.randomBytes(6);
  const val = BigInt(`0x${buf.toString('hex')}`);
  return String(val || 100000001n);
}

function canonicalizeSeed(seed) {
  const s = String(seed || '').trim();
  if (/^\d+$/.test(s)) {
    try {
      const n = BigInt(s);
      if (n <= 18446744073709551615n) return n.toString();
    } catch {}
  }
  return s;
}

const WIN_RESERVED_NAMES = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
function resolveProfileDataDir(profileId) {
  const id = String(profileId || '').trim();
  if (!id || !/^[a-zA-Z0-9_-]{1,64}$/.test(id) || WIN_RESERVED_NAMES.test(id)) {
    throw new Error('无效的环境 ID');
  }
  const dir = path.resolve(USER_DATA_ROOT, id);
  const root = path.resolve(USER_DATA_ROOT);
  if (dir === root || !isPathInsideDir(dir, root)) {
    throw new Error('非法的环境数据目录路径');
  }
  return dir;
}

function clampInt(val, min, max, fallback = 0) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  const i = Math.round(n);
  return i >= min && i <= max ? i : fallback;
}

function clampFloat(val, min, max, fallback = 0) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return n >= min && n <= max ? n : fallback;
}

function buildDirectLatency() {
  return { ok: false, status: 'direct', latencyMs: null, checkedAt: null, proxyHash: '' };
}

function getCachedProxyLatency(proxyServer) {
  const key = String(proxyServer || '').trim();
  if (!key) return buildDirectLatency();
  return proxyLatencyCache.get(key)?.result || null;
}

async function checkProxyLatencyDeduped(proxyRaw, { force = false, minFreshMs = 4000, timeoutMs = 4500 } = {}) {
  const key = String(proxyRaw || '').trim();
  if (!key) return buildDirectLatency();

  if (!force) {
    const cached = proxyLatencyCache.get(key);
    if (cached && Date.now() - cached.updatedAtMs < minFreshMs) {
      return { ...cached.result, cached: true };
    }
  }

  const existing = proxyLatencyInFlight.get(key);
  if (existing) {
    return existing;
  }

  const task = (async () => {
    try {
      const result = await probeProxyLatency(key, timeoutMs);
      proxyLatencyCache.set(key, { result, updatedAtMs: Date.now() });
      broadcastEvent('proxy-latency', {
        proxyHash: result.proxyHash,
        result,
      });
      return result;
    } finally {
      proxyLatencyInFlight.delete(key);
    }
  })();

  proxyLatencyInFlight.set(key, task);
  return task;
}

async function checkProfilesProxyLatency(profiles, {
  targetIds = null,
  force = false,
  minFreshMs = 4000,
  concurrency = 5,
} = {}) {
  const now = Date.now();
  const activeProxyKeys = new Set(
    profiles.map((p) => String(p.proxyServer || '').trim()).filter(Boolean)
  );
  // Garbage-collect stale cache entries for deleted/changed proxies
  for (const [key, entry] of proxyLatencyCache) {
    if (!activeProxyKeys.has(key) && now - entry.updatedAtMs > 10 * 60 * 1000) {
      proxyLatencyCache.delete(key);
    }
  }

  const idSet = Array.isArray(targetIds) && targetIds.length ? new Set(targetIds) : null;
  const targetProfiles = idSet ? profiles.filter((p) => idSet.has(p.id)) : profiles;

  const uniqueKeys = [];
  const seen = new Set();
  for (const p of targetProfiles) {
    const key = String(p.proxyServer || '').trim();
    if (key && !seen.has(key)) {
      seen.add(key);
      uniqueKeys.push(key);
    }
  }

  const keyResults = new Map();
  let cursor = 0;
  const workerCount = Math.min(Math.max(1, concurrency), uniqueKeys.length);
  const workers = Array.from({ length: workerCount }, async () => {
    while (cursor < uniqueKeys.length) {
      const idx = cursor++;
      const key = uniqueKeys[idx];
      const result = await checkProxyLatencyDeduped(key, { force, minFreshMs });
      keyResults.set(key, result);
    }
  });
  await Promise.all(workers);

  const resultsByProfileId = {};
  for (const p of targetProfiles) {
    const key = String(p.proxyServer || '').trim();
    resultsByProfileId[p.id] = key ? (keyResults.get(key) || getCachedProxyLatency(key)) : buildDirectLatency();
  }
  return {
    checkedUnique: uniqueKeys.length,
    totalTargets: targetProfiles.length,
    results: resultsByProfileId,
  };
}

async function ensureDirs() {
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.mkdir(USER_DATA_ROOT, { recursive: true });
}

function broadcastEvent(type, payload) {
  const msg = `event: ${type}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const res of [...sseClients]) {
    if (res.writableEnded || res.destroyed) {
      sseClients.delete(res);
      continue;
    }
    try {
      res.write(msg);
    } catch {
      sseClients.delete(res);
    }
  }
}

async function readJsonFile(filePath, fallback) {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

async function writeJsonFile(filePath, data) {
  const tmp = `${filePath}.${process.pid}.${Date.now()}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(data, null, 2), 'utf8');
  const maxAttempts = IS_WIN ? 5 : 1;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      await fs.rename(tmp, filePath);
      return;
    } catch (err) {
      const retryable = IS_WIN && (err?.code === 'EPERM' || err?.code === 'EBUSY' || err?.code === 'EACCES');
      if (!retryable || attempt === maxAttempts) {
        if (retryable) {
          try {
            await fs.copyFile(tmp, filePath);
            await fs.unlink(tmp).catch(() => {});
            return;
          } catch {}
        }
        await fs.unlink(tmp).catch(() => {});
        throw err;
      }
      await new Promise((r) => setTimeout(r, 40 * attempt));
    }
  }
}

async function removeDirSafe(dirPath) {
  await fs.rm(dirPath, {
    recursive: true,
    force: true,
    ...(IS_WIN ? { maxRetries: 6, retryDelay: 200 } : {}),
  });
}

function isPathInsideDir(childPath, parentDir) {
  const resolvedChild = path.resolve(childPath);
  const resolvedParent = path.resolve(parentDir);
  const rel = IS_WIN
    ? path.relative(resolvedParent.toLowerCase(), resolvedChild.toLowerCase())
    : path.relative(resolvedParent, resolvedChild);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function execFileText(cmd, args, timeoutMs = 5000) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout: timeoutMs, windowsHide: true, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) resolve({ ok: false, output: (stderr || err.message || '').trim() });
      else resolve({ ok: true, output: stdout.trim() });
    });
  });
}

function runPowerShell(script, timeoutMs = 6000) {
  const fullScript = `$ProgressPreference = 'SilentlyContinue'\n${script}`;
  const encoded = Buffer.from(fullScript, 'utf16le').toString('base64');
  return execFileText(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
    timeoutMs
  );
}

async function detectPeArch(binPath) {
  let fh = null;
  try {
    fh = await fs.open(binPath, 'r');
    const dos = Buffer.alloc(64);
    const r1 = await fh.read(dos, 0, 64, 0);
    if (r1.bytesRead < 64 || dos[0] !== 0x4d || dos[1] !== 0x5a) {
      return { arch: os.arch(), fileInfo: 'Windows executable (non-PE or script)' };
    }
    const peOffset = dos.readUInt32LE(0x3c);
    const peHead = Buffer.alloc(6);
    const r2 = await fh.read(peHead, 0, 6, peOffset);
    if (r2.bytesRead < 6 || peHead.toString('ascii', 0, 4) !== 'PE\0\0') {
      return { arch: os.arch(), fileInfo: 'Windows executable' };
    }
    const machine = peHead.readUInt16LE(4);
    if (machine === 0x8664) return { arch: 'x64', fileInfo: 'PE32+ executable (x86-64 / x64) for MS Windows' };
    if (machine === 0xaa64) return { arch: 'arm64', fileInfo: 'PE32+ executable (ARM64) for MS Windows' };
    if (machine === 0x014c) return { arch: 'x86', fileInfo: 'PE32 executable (x86 / 32-bit) for MS Windows' };
    return { arch: `0x${machine.toString(16)}`, fileInfo: `PE executable (machine=0x${machine.toString(16)})` };
  } catch {
    return { arch: os.arch(), fileInfo: 'Windows executable' };
  } finally {
    if (fh) try { await fh.close(); } catch {}
  }
}

async function expandBinaryCandidates(rawPath) {
  if (!rawPath) return [];
  let cleaned = String(rawPath).trim();
  // Strip surrounding quotes (e.g. Windows Explorer "Copy as path" adds "...")
  if ((cleaned.startsWith('"') && cleaned.endsWith('"')) || (cleaned.startsWith("'") && cleaned.endsWith("'"))) {
    cleaned = cleaned.slice(1, -1).trim();
  }
  if (!cleaned) return [];
  if (cleaned.startsWith('~/') || cleaned.startsWith('~\\')) {
    cleaned = path.join(os.homedir(), cleaned.slice(2));
  }
  const resolved = path.isAbsolute(cleaned) ? cleaned : path.resolve(STUDIO_ROOT, cleaned);
  const out = [resolved];
  try {
    const stat = await fs.stat(resolved);
    if (stat.isDirectory()) {
      if (IS_WIN) {
        out.push(
          path.join(resolved, 'chrome.exe'),
          path.join(resolved, 'chrome-win64/chrome.exe'),
          path.join(resolved, 'Application/chrome.exe')
        );
      } else if (IS_MAC) {
        out.push(
          path.join(resolved, 'Contents/MacOS/Chromium'),
          path.join(resolved, 'Chromium.app/Contents/MacOS/Chromium'),
          path.join(resolved, 'chrome-macos-arm64/Chromium.app/Contents/MacOS/Chromium')
        );
      } else {
        out.push(path.join(resolved, 'chrome'), path.join(resolved, 'chromium'));
      }
    }
  } catch {
    // non-existent path; caller will ignore
  }
  return out;
}

async function discoverLocalPortableBinaries() {
  const found = [];
  const skipDirs = new Set([
    '.git', 'node_modules', 'scripts', 'windows-build', 'macos-build', 'linux-build',
  ]);
  const probeRoots = [STUDIO_ROOT, path.join(STUDIO_ROOT, 'dist'), path.join(STUDIO_ROOT, 'webui')];
  for (const root of probeRoots) {
    let entries;
    try {
      entries = await fs.readdir(root, { withFileTypes: true });
    } catch {
      continue;
    }
    if (IS_WIN) {
      found.push(path.join(root, 'chrome.exe'));
    }
    for (const ent of entries) {
      if (!ent.isDirectory()) continue;
      if (root === STUDIO_ROOT && skipDirs.has(ent.name)) continue;
      if (root.endsWith(`${path.sep}webui`) && (ent.name === 'data' || ent.name === 'public')) continue;
      const sub = path.join(root, ent.name);
      if (IS_WIN) {
        found.push(
          path.join(sub, 'chrome.exe'),
          path.join(sub, 'chrome-win64/chrome.exe')
        );
      } else if (IS_MAC) {
        found.push(
          path.join(sub, 'Contents/MacOS/Chromium'),
          path.join(sub, 'Chromium.app/Contents/MacOS/Chromium'),
          path.join(sub, 'chrome-macos-arm64/Chromium.app/Contents/MacOS/Chromium')
        );
      } else {
        found.push(path.join(sub, 'chrome'));
      }
    }
  }
  return found;
}

async function detectBinary(customPath = '') {
  const customCandidates = customPath ? await expandBinaryCandidates(customPath) : [];
  const localPortable = await discoverLocalPortableBinaries();
  const seen = new Set();
  const pathsToCheck = [];
  for (const p of [...customCandidates, ...CANDIDATE_BINARIES, ...localPortable]) {
    if (!p) continue;
    const key = IS_WIN ? path.resolve(p).toLowerCase() : path.resolve(p);
    if (!seen.has(key)) {
      seen.add(key);
      pathsToCheck.push(p);
    }
  }
  for (const binPath of pathsToCheck) {
    if (!binPath || !isAllowedBrowserBinaryPath(binPath)) continue;
    try {
      const stat = await fs.stat(binPath);
      if (!stat.isFile()) continue;
      await fs.access(binPath, IS_WIN ? fsSync.constants.F_OK : fsSync.constants.X_OK);
      const isLocalBuild = isPathInsideDir(binPath, STUDIO_ROOT);
      if (IS_WIN) {
        const pe = await detectPeArch(binPath);
        return {
          found: true,
          path: binPath,
          isLocalBuild,
          arch: pe.arch,
          fileInfo: pe.fileInfo,
        };
      }
      const fileInfo = await execFileText('file', [binPath]);
      const isArm64 = fileInfo.output.includes('arm64') || fileInfo.output.includes('aarch64');
      return {
        found: true,
        path: binPath,
        isLocalBuild,
        arch: isArm64 ? 'arm64' : (fileInfo.output.includes('x86_64') ? 'x86_64' : 'unknown'),
        fileInfo: fileInfo.output,
      };
    } catch {
      // continue
    }
  }
  return {
    found: false,
    path: customPath || CANDIDATE_BINARIES[0],
    isLocalBuild: false,
    arch: 'none',
    fileInfo: IS_WIN
      ? '未检测到 chrome.exe（请从 Releases 下载 Win64 便携包解压到仓库根目录，或在设置中指定 chrome.exe 路径）'
      : '未检测到可执行文件（请从 Releases 下载对应平台便携包解压到仓库根目录，或在设置中指定路径）',
  };
}

async function getSettings() {
  const defaults = {
    binaryPath: '',
    defaultStartupUrl: `http://${HOST}:${PORT}/audit`,
    baseCdpPort: 19222,
    proxyLatencyRefreshSec: 600,
  };
  const stored = await readJsonFile(SETTINGS_FILE, {});
  return { ...defaults, ...stored };
}

function defaultProfiles() {
  const macPrimary = {
    id: 'macos-m3-primary',
    name: 'macOS Apple Silicon · 日常工作',
    group: 'macOS',
    color: '#3b82f6',
    notes: '匹配 Apple M3 Pro (arm64)，与优化后的 WebGL/WebGPU/屏幕画像完全一致',
    fingerprint: '1002847361',
    platform: 'macos',
    platformVersion: '27.0.0',
    brand: 'Chrome',
    brandVersion: '',
    hardwareConcurrency: 12,
    screenWidth: 1512,
    screenHeight: 982,
    deviceScaleFactor: 2,
    maxTouchPoints: 0,
    timezone: 'Asia/Shanghai',
    lang: 'zh-CN',
    acceptLang: 'zh-CN,zh,en-US,en',
    location: '',
    proxyServer: '',
    proxyLeakProtection: true,
    webrtcMode: 'disable_non_proxied_udp',
    webrtcPublicIp: '',
    lowMemoryMode: false,
    disableSpoofing: [],
    stealthCdp: false,
    startupUrl: `http://${HOST}:${PORT}/audit`,
    customArgs: '',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  const winUsWest = {
    id: 'win11-us-west',
    name: IS_WIN ? 'Windows 11 · 日常默认环境' : 'Windows 11 · 美西独立环境',
    group: 'Windows',
    color: '#10b981',
    notes: IS_WIN
      ? '匹配 Windows 11 + Chrome + 1080p 桌面显示器，适合 Windows 宿主机原生运行'
      : '模拟 Windows 11 + Chrome + 1080p 桌面显示器 + 洛杉矶时区',
    fingerprint: '2048917324',
    platform: 'windows',
    platformVersion: '19.0.0',
    brand: 'Chrome',
    brandVersion: '',
    hardwareConcurrency: 8,
    screenWidth: 1920,
    screenHeight: 1080,
    deviceScaleFactor: 1,
    maxTouchPoints: -1,
    timezone: IS_WIN ? 'Asia/Shanghai' : 'America/Los_Angeles',
    lang: IS_WIN ? 'zh-CN' : 'en-US',
    acceptLang: IS_WIN ? 'zh-CN,zh,en-US,en' : 'en-US,en',
    location: IS_WIN ? '' : '34.0522,-118.2437,50',
    proxyServer: '',
    proxyLeakProtection: true,
    webrtcMode: 'disable_non_proxied_udp',
    webrtcPublicIp: '',
    lowMemoryMode: false,
    disableSpoofing: [],
    stealthCdp: false,
    startupUrl: `http://${HOST}:${PORT}/audit`,
    customArgs: '',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  return IS_WIN ? [winUsWest, macPrimary] : [macPrimary, winUsWest];
}

async function getProfiles() {
  const profiles = await readJsonFile(PROFILES_FILE, null);
  if (!Array.isArray(profiles)) {
    const initial = defaultProfiles();
    await writeJsonFile(PROFILES_FILE, initial);
    return initial;
  }
  return profiles;
}

function sanitizeProfile(input, existing = null) {
  const now = new Date().toISOString();
  const id = existing?.id || input.id || `prof-${crypto.randomBytes(4).toString('hex')}`;
  let safeId = String(id).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  if (!safeId || WIN_RESERVED_NAMES.test(safeId)) {
    safeId = `prof-${crypto.randomBytes(4).toString('hex')}`;
  }
  const platform = ['macos', 'windows', 'linux'].includes(String(input.platform || '').toLowerCase())
    ? String(input.platform).toLowerCase()
    : HOST_FP_PLATFORM;
  const disableSpoofing = Array.isArray(input.disableSpoofing)
    ? [...new Set(input.disableSpoofing.map((s) => String(s).trim().toLowerCase()).filter(Boolean))]
    : [];
  const rawTouch = input.maxTouchPoints;
  const parsedTouch = (rawTouch === '' || rawTouch === null || rawTouch === undefined) ? -1 : Number(rawTouch);
  const maxTouchPoints = Number.isInteger(parsedTouch) && parsedTouch >= 0 && parsedTouch <= 20 ? parsedTouch : -1;

  const rawSw = Number(input.screenWidth || 0);
  const rawSh = Number(input.screenHeight || 0);
  const screenWidth = rawSw > 0 ? clampInt(rawSw, 320, 7680, 0) : 0;
  const screenHeight = rawSh > 0 ? clampInt(rawSh, 240, 4320, 0) : 0;

  return {
    id: safeId,
    name: String(input.name || '未命名环境').trim().slice(0, 80),
    group: String(input.group || '默认分组').trim().slice(0, 40),
    color: /^#[0-9a-fA-F]{6}$/.test(String(input.color || '')) ? input.color : '#3b82f6',
    notes: String(input.notes || '').slice(0, 500),
    fingerprint: String(input.fingerprint || generateSecureSeed()).trim(),
    platform,
    platformVersion: String(input.platformVersion || '').trim().slice(0, 32),
    brand: String(input.brand || 'Chrome').trim().slice(0, 32),
    brandVersion: String(input.brandVersion || '').trim().slice(0, 32),
    hardwareConcurrency: Number(input.hardwareConcurrency || 0) > 0 ? clampInt(input.hardwareConcurrency, 1, 128, 0) : 0,
    screenWidth,
    screenHeight,
    deviceScaleFactor: Number(input.deviceScaleFactor || 0) > 0 ? clampFloat(input.deviceScaleFactor, 0.5, 4, 0) : 0,
    maxTouchPoints,
    timezone: String(input.timezone || '').trim().slice(0, 64),
    lang: String(input.lang || '').trim().slice(0, 32),
    acceptLang: String(input.acceptLang || '').trim().slice(0, 128),
    location: String(input.location || '').trim().slice(0, 64),
    proxyServer: String(input.proxyServer || '').trim().slice(0, 512),
    proxyLeakProtection: input.proxyLeakProtection === undefined ? true : Boolean(input.proxyLeakProtection),
    autoSyncProxyGeo: Boolean(input.autoSyncProxyGeo),
    autoMountWidevine: input.autoMountWidevine === undefined ? true : Boolean(input.autoMountWidevine),
    webrtcMode: ['disable_non_proxied_udp', 'spoof_public_ip', 'default'].includes(String(input.webrtcMode || ''))
      ? String(input.webrtcMode)
      : 'disable_non_proxied_udp',
    webrtcPublicIp: String(input.webrtcPublicIp || '').trim().slice(0, 64),
    lowMemoryMode: Boolean(input.lowMemoryMode),
    disableSpoofing,
    stealthCdp: Boolean(input.stealthCdp),
    startupUrl: sanitizeStartupUrl(input.startupUrl),
    customArgs: sanitizeCustomArgs(input.customArgs),
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };
}

function splitShellArgs(str) {
  if (!str) return [];
  const matches = str.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) || [];
  return matches.map((s) => s.replace(/^(['"])(.*)\1$/, '$2'));
}

const PROFILE_PALETTE = [
  '#3b82f6', '#10b981', '#f59e0b', '#a855f7',
  '#ec4899', '#06b6d4', '#ef4444', '#84cc16',
];

function hexToSignedArgb(hex) {
  const m = /^#([0-9a-fA-F]{6})$/.exec(String(hex || ''));
  const rgb = m ? parseInt(m[1], 16) : 0x3b82f6;
  return (0xff000000 | rgb) | 0;
}

function buildWindowLabel(profile, slotNumber = 0) {
  const prefix = slotNumber > 0 ? `[#${slotNumber}] ` : '';
  return `${prefix}${profile.name || profile.id}`;
}

async function syncProfileChromeBranding(userDataDir, profile, slotNumber = 0) {
  const label = buildWindowLabel(profile, slotNumber);
  const argb = hexToSignedArgb(profile.color);
  const defaultDir = path.join(userDataDir, 'Default');
  await fs.mkdir(defaultDir, { recursive: true });

  // 1. Update Default/Preferences: native Chromium profile name + vibrant theme tint
  // (100% native browser chrome UI — zero DOM injection, zero web fingerprint surface)
  const prefsPath = path.join(defaultDir, 'Preferences');
  const prefs = await readJsonFile(prefsPath, {});
  prefs.profile = {
    ...(prefs.profile && typeof prefs.profile === 'object' ? prefs.profile : {}),
    name: label,
    using_default_name: false,
  };
  prefs.extensions = {
    ...(prefs.extensions && typeof prefs.extensions === 'object' ? prefs.extensions : {}),
    theme: {
      ...(prefs.extensions?.theme && typeof prefs.extensions.theme === 'object' ? prefs.extensions.theme : {}),
      id: 'user_color_theme_id',
    },
  };
  prefs.browser = {
    ...(prefs.browser && typeof prefs.browser === 'object' ? prefs.browser : {}),
    theme: {
      ...(prefs.browser?.theme && typeof prefs.browser.theme === 'object' ? prefs.browser.theme : {}),
      user_color2: argb,
      color_variant2: 1,
      follows_system_colors: false,
      is_grayscale2: false,
    },
  };
  prefs.autogenerated = {
    ...(prefs.autogenerated && typeof prefs.autogenerated === 'object' ? prefs.autogenerated : {}),
    theme: {
      ...(prefs.autogenerated?.theme && typeof prefs.autogenerated.theme === 'object' ? prefs.autogenerated.theme : {}),
      color: argb,
    },
  };
  await writeJsonFile(prefsPath, prefs);

  // 2. Update Local State: profile.info_cache.Default so Chromium displays profile name badge
  const localStatePath = path.join(userDataDir, 'Local State');
  const localState = await readJsonFile(localStatePath, {});
  localState.profile = {
    ...(localState.profile && typeof localState.profile === 'object' ? localState.profile : {}),
    last_used: 'Default',
    last_active_profiles: ['Default'],
    info_cache: {
      ...(localState.profile?.info_cache && typeof localState.profile.info_cache === 'object'
        ? localState.profile.info_cache
        : {}),
      Default: {
        ...(localState.profile?.info_cache?.Default && typeof localState.profile.info_cache.Default === 'object'
          ? localState.profile.info_cache.Default
          : {}),
        name: label,
        shortcut_name: label,
        is_using_default_name: false,
        profile_highlight_color: argb,
      },
    },
  };
  await writeJsonFile(localStatePath, localState);
}

async function focusProcessByPid(pid) {
  if (!pid) return { ok: false, reason: 'invalid_pid' };
  if (IS_MAC) {
    const jxa = `
ObjC.import("AppKit");
function run(argv) {
  var pid = parseInt(argv[0], 10);
  var app = $.NSRunningApplication.runningApplicationWithProcessIdentifier(pid);
  if (!app || app.isNil()) return "NOT_FOUND";
  var ok = app.activateWithOptions(3);
  return ok ? "OK" : "FAILED";
}
`;
    return new Promise((resolve) => {
      execFile('osascript', ['-l', 'JavaScript', '-e', jxa, String(pid)], { timeout: 3000 }, (err, stdout) => {
        const out = (stdout || '').trim();
        resolve({ ok: !err && out === 'OK', output: out });
      });
    });
  }
  if (IS_WIN) {
    const targetPid = Number(pid);
    if (!Number.isInteger(targetPid) || targetPid <= 0) {
      return { ok: false, reason: 'invalid_pid' };
    }
    const ps = `
Add-Type -TypeDefinition @"
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class WinFocusHelper {
  public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc cb, IntPtr lParam);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern int GetWindowTextLength(IntPtr hWnd);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetClassName(IntPtr hWnd, StringBuilder sb, int maxCount);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern void SwitchToThisWindow(IntPtr hWnd, bool fAltTab);
  public static bool FocusPid(uint targetPid) {
    IntPtr visibleChrome = IntPtr.Zero;
    IntPtr hiddenChrome = IntPtr.Zero;
    IntPtr fallback = IntPtr.Zero;
    EnumWindows((hWnd, lParam) => {
      uint p;
      GetWindowThreadProcessId(hWnd, out p);
      if (p != targetPid) return true;
      int titleLen = GetWindowTextLength(hWnd);
      if (titleLen <= 0) return true;
      var cls = new StringBuilder(64);
      GetClassName(hWnd, cls, cls.Capacity);
      if (cls.ToString() == "Chrome_WidgetWin_1") {
        if (IsWindowVisible(hWnd) || IsIconic(hWnd)) {
          visibleChrome = hWnd;
          return false;
        }
        if (hiddenChrome == IntPtr.Zero) hiddenChrome = hWnd;
        return true;
      }
      if (fallback == IntPtr.Zero && IsWindowVisible(hWnd)) {
        fallback = hWnd;
      }
      return true;
    }, IntPtr.Zero);
    IntPtr found = visibleChrome != IntPtr.Zero ? visibleChrome : (hiddenChrome != IntPtr.Zero ? hiddenChrome : fallback);
    if (found == IntPtr.Zero) return false;
    if (IsIconic(found)) ShowWindow(found, 9);
    else if (!IsWindowVisible(found)) ShowWindow(found, 5);
    BringWindowToTop(found);
    SwitchToThisWindow(found, true);
    SetForegroundWindow(found);
    return true;
  }
}
"@
if ([WinFocusHelper]::FocusPid(${targetPid})) { Write-Output "OK" } else { Write-Output "NOT_FOUND" }
`;
    const res = await runPowerShell(ps, 4000);
    return { ok: res.ok && res.output === 'OK', output: res.output };
  }
  return { ok: false, reason: 'unsupported' };
}

async function sendCdpCommand(wsUrl, method, params = {}) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const ws = new WebSocket(wsUrl);
    const finish = (err, val) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { ws.close(); } catch {}
      if (err) reject(err);
      else resolve(val);
    };
    const timer = setTimeout(() => {
      finish(new Error(`CDP timeout: ${method}`));
    }, 4000);
    ws.onopen = () => {
      ws.send(JSON.stringify({ id: 1, method, params }));
    };
    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(String(ev.data));
        if (msg.id === 1) {
          if (msg.error) finish(new Error(msg.error.message || JSON.stringify(msg.error)));
          else finish(null, msg.result);
        }
      } catch {}
    };
    ws.onerror = (e) => {
      finish(new Error(`CDP websocket error: ${e?.message || 'failed'}`));
    };
    ws.onclose = () => {
      finish(new Error(`CDP websocket closed before reply: ${method}`));
    };
  });
}

async function openUrlInRunningInstance(inst, targetUrl, reusePathPrefix = '') {
  const base = `http://127.0.0.1:${inst.cdpPort}`;
  // Wait briefly if browser just launched (cold userDataDir can take ~3-4s)
  let pages = null;
  for (let i = 0; i < 30; i++) {
    try {
      const res = await fetch(`${base}/json/list`, { signal: AbortSignal.timeout(1200) });
      if (res.ok) {
        pages = await res.json();
        break;
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 300));
  }
  if (!Array.isArray(pages)) {
    throw new Error(`无法连接到该环境浏览器的 CDP 端口 :${inst.cdpPort}`);
  }

  // Reuse existing audit tab in this browser instance if requested
  if (reusePathPrefix) {
    const existing = pages.find((t) => t.type === 'page' && typeof t.url === 'string' && t.url.includes(reusePathPrefix));
    if (existing) {
      await fetch(`${base}/json/activate/${encodeURIComponent(existing.id)}`, { signal: AbortSignal.timeout(1500) }).catch(() => {});
      if (existing.webSocketDebuggerUrl) {
        await sendCdpCommand(existing.webSocketDebuggerUrl, 'Page.navigate', { url: targetUrl }).catch(() => {});
      }
      await focusProcessByPid(inst.pid);
      return { reused: true, tabId: existing.id, url: targetUrl };
    }
  }

  // Open a new tab directly inside THIS Chromium instance via CDP PUT /json/new
  let created = null;
  try {
    const newRes = await fetch(`${base}/json/new?${encodeURIComponent(targetUrl)}`, {
      method: 'PUT',
      signal: AbortSignal.timeout(2000),
    });
    if (newRes.ok) {
      created = await newRes.json();
    }
  } catch {}

  // Fallback via browser-level CDP WebSocket Target.createTarget
  if (!created) {
    const verRes = await fetch(`${base}/json/version`, { signal: AbortSignal.timeout(1500) });
    if (verRes.ok) {
      const ver = await verRes.json();
      if (ver.webSocketDebuggerUrl) {
        const res = await sendCdpCommand(ver.webSocketDebuggerUrl, 'Target.createTarget', { url: targetUrl });
        created = { id: res?.targetId };
      }
    }
  }

  if (created?.id) {
    await fetch(`${base}/json/activate/${encodeURIComponent(created.id)}`, { signal: AbortSignal.timeout(1500) }).catch(() => {});
  }
  await focusProcessByPid(inst.pid);
  return { reused: false, tabId: created?.id || null, url: targetUrl };
}

function normalizeAuditUrl(rawUrl, profileId) {
  if (!rawUrl) return rawUrl;
  try {
    const u = new URL(rawUrl);
    if ((u.hostname === '127.0.0.1' || u.hostname === 'localhost') && u.port === String(PORT) && (u.pathname === '/audit' || u.pathname === '/audit.html')) {
      if (!u.searchParams.get('profileId')) {
        u.searchParams.set('profileId', profileId);
      }
      return u.toString();
    }
  } catch {}
  return rawUrl;
}

function buildLaunchArgs(profile, cdpPort, startupUrlOverride = '', slotNumber = 0, runtimeOverrides = {}) {
  const userDataDir = resolveProfileDataDir(profile.id);
  const windowLabel = buildWindowLabel(profile, slotNumber);
  const args = [
    `--user-data-dir=${userDataDir}`,
    `--remote-debugging-port=${cdpPort}`,
    `--window-name=${windowLabel}`,
    ...(IS_MAC ? ['--use-mock-keychain'] : []),
    '--no-first-run',
    '--no-default-browser-check',
  ];

  // Gently stagger window position when multiple profiles are launched so windows don't fully overlap
  const extraCustom = splitShellArgs(sanitizeCustomArgs(profile.customArgs));
  const hasCustomPos = extraCustom.some((a) => a.startsWith('--window-position'));
  if (!hasCustomPos && slotNumber > 0) {
    const x = 60 + ((slotNumber - 1) % 8) * 44;
    const y = 48 + ((slotNumber - 1) % 6) * 34;
    args.push(`--window-position=${x},${y}`);
  }
  // Keep initial physical window cleanly inside spoofed screen bounds so
  // outerHeight >= innerHeight and visualViewport match natively on large monitors.
  const hasCustomSize = extraCustom.some((a) => a.startsWith('--window-size'));
  if (!hasCustomSize && profile.screenWidth > 0 && profile.screenHeight > 0) {
    const plat = String(profile.platform || HOST_FP_PLATFORM).toLowerCase();
    const barReserve = plat === 'macos' ? 40 : 48;
    const availW = Math.max(320, profile.screenWidth - 40);
    const availH = Math.max(240, profile.screenHeight - barReserve - 20);
    const targetW = Math.min(profile.screenWidth, Math.min(1280, availW));
    const targetH = Math.min(profile.screenHeight, Math.min(800, availH));
    args.push(`--window-size=${targetW},${targetH}`);
  }

  if (profile.fingerprint) args.push(`--fingerprint=${profile.fingerprint}`);
  if (profile.platform) args.push(`--fingerprint-platform=${profile.platform.toLowerCase()}`);
  if (profile.platformVersion) args.push(`--fingerprint-platform-version=${profile.platformVersion}`);
  if (profile.brand && profile.brand.toLowerCase() !== 'chromium') {
    args.push(`--fingerprint-brand=${profile.brand}`);
  }
  if (profile.brandVersion) args.push(`--fingerprint-brand-version=${profile.brandVersion}`);
  if (profile.hardwareConcurrency > 0) {
    args.push(`--fingerprint-hardware-concurrency=${profile.hardwareConcurrency}`);
  }
  if (profile.screenWidth > 0) args.push(`--fingerprint-screen-width=${profile.screenWidth}`);
  if (profile.screenHeight > 0) args.push(`--fingerprint-screen-height=${profile.screenHeight}`);
  if (profile.deviceScaleFactor > 0) {
    args.push(`--fingerprint-device-scale-factor=${profile.deviceScaleFactor}`);
  }
  if (Number.isInteger(profile.maxTouchPoints) && profile.maxTouchPoints >= 0) {
    args.push(`--fingerprint-max-touch-points=${profile.maxTouchPoints}`);
  }
  const effectiveTimezone = runtimeOverrides.resolvedTimezone || profile.timezone || '';
  const effectiveLocation = runtimeOverrides.resolvedLocation || profile.location || '';
  if (effectiveTimezone) args.push(`--timezone=${effectiveTimezone}`);
  if (profile.lang) args.push(`--lang=${profile.lang}`);
  if (profile.acceptLang) args.push(`--accept-lang=${profile.acceptLang}`);
  if (effectiveLocation) args.push(`--fingerprint-location=${effectiveLocation}`);

  // Proxy + DNS/QUIC leak protection (Mode 2) — never emit raw credentials in args
  let parsedProxy = null;
  if (profile.proxyServer) {
    try { parsedProxy = parseProxySpec(profile.proxyServer); } catch {}
  }
  const effectiveProxyUrl = runtimeOverrides.effectiveProxyUrl || parsedProxy?.chromiumProxyUrl || '';
  if (effectiveProxyUrl) {
    args.push(`--proxy-server=${effectiveProxyUrl}`);
    if (profile.proxyLeakProtection !== false) {
      if (!extraCustom.some((a) => a === '--disable-quic')) {
        args.push('--disable-quic');
      }
      if (!extraCustom.some((a) => a.startsWith('--host-resolver-rules'))) {
        const excludes = ['127.0.0.1', 'localhost'];
        if (!runtimeOverrides.effectiveProxyUrl && parsedProxy?.host && !isIpLiteral(parsedProxy.host)) {
          excludes.push(parsedProxy.host);
        }
        const excludePart = excludes.map((h) => `EXCLUDE ${h}`).join(', ');
        args.push(`--host-resolver-rules=MAP * ~NOTFOUND , ${excludePart}`);
      }
    }
  }

  // WebRTC protection (Mode 2 default: disable_non_proxied_udp; Mode 3 optional: spoof_public_ip)
  const webrtcMode = profile.webrtcMode || 'disable_non_proxied_udp';
  if (webrtcMode === 'disable_non_proxied_udp' || webrtcMode === 'spoof_public_ip') {
    if (!extraCustom.some((a) => a.startsWith('--force-webrtc-ip-handling-policy'))) {
      args.push('--force-webrtc-ip-handling-policy=disable_non_proxied_udp');
    }
  }
  if (webrtcMode === 'spoof_public_ip') {
    const spoofIp = runtimeOverrides.resolvedWebrtcIp || profile.webrtcPublicIp || '';
    if (spoofIp) {
      args.push(`--fingerprint-webrtc-ip=${spoofIp}`);
    }
  }

  if (profile.disableSpoofing && profile.disableSpoofing.length > 0) {
    args.push(`--disable-spoofing=${profile.disableSpoofing.join(',')}`);
  }
  if (profile.stealthCdp) {
    args.push('--stealth-cdp');
  }

  // Low-memory mode for running many concurrent instances on 16-18 GB hosts
  if (profile.lowMemoryMode) {
    const lowMemFlags = [
      '--process-per-site',
      '--disable-background-networking',
      '--disable-component-update',
      '--disable-sync',
      '--disk-cache-size=67108864',
      '--renderer-process-limit=4',
    ];
    for (const f of lowMemFlags) {
      const key = f.split('=')[0];
      if (!extraCustom.some((a) => a.startsWith(key))) {
        args.push(f);
      }
    }
  }

  if (extraCustom.length > 0) {
    args.push(...extraCustom);
  }

  const rawUrl = sanitizeStartupUrl(startupUrlOverride || profile.startupUrl);
  const targetUrl = normalizeAuditUrl(rawUrl, profile.id);
  if (targetUrl) {
    args.push('--', targetUrl);
  }
  return args;
}

function isPortFree(port) {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', () => resolve(false));
    srv.listen(port, '127.0.0.1', () => {
      srv.close(() => resolve(true));
    });
  });
}

async function allocateCdpPort(basePort) {
  const safeBase = clampInt(basePort, 1024, 65000, 19222);
  const used = new Set([...runningInstances.values()].map((i) => i.cdpPort));
  for (let p = safeBase; p < Math.min(65535, safeBase + 200); p++) {
    if (!used.has(p) && !reservedCdpPorts.has(p) && (await isPortFree(p))) {
      reservedCdpPorts.add(p);
      return p;
    }
  }
  throw new Error('没有可用的本地 CDP 调试端口');
}

async function fetchCdpInfo(port) {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1200);
    const [verRes, listRes] = await Promise.all([
      fetch(`http://127.0.0.1:${port}/json/version`, { signal: controller.signal }),
      fetch(`http://127.0.0.1:${port}/json/list`, { signal: controller.signal }),
    ]);
    clearTimeout(timer);
    if (!verRes.ok) return null;
    const version = await verRes.json();
    const pages = listRes.ok ? await listRes.json() : [];
    return {
      browser: version.Browser,
      userAgent: version['User-Agent'],
      wsUrl: version.webSocketDebuggerUrl,
      tabs: pages
        .filter((t) => t.type === 'page')
        .map((t) => ({ id: t.id, title: t.title, url: t.url })),
    };
  } catch {
    return null;
  }
}

function compareDottedVersions(a, b) {
  const pa = String(a).split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b).split('.').map((n) => parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

function readValidWidevineDir(dirPath) {
  try {
    const manifestPath = path.join(dirPath, 'manifest.json');
    if (!fsSync.existsSync(manifestPath)) return null;
    const manifest = JSON.parse(fsSync.readFileSync(manifestPath, 'utf8'));
    const version = String(manifest?.version || '').trim();
    if (!/^\d+(?:\.\d+){1,4}$/.test(version)) return null;
    const archSub = IS_MAC
      ? (process.arch === 'arm64' ? 'mac_arm64' : 'mac_x64')
      : IS_WIN
        ? (process.arch === 'arm64' ? 'win_arm64' : 'win_x64')
        : 'linux_x64';
    const libName = IS_MAC ? 'libwidevinecdm.dylib' : IS_WIN ? 'widevinecdm.dll' : 'libwidevinecdm.so';
    const libPath = path.join(dirPath, '_platform_specific', archSub, libName);
    if (!fsSync.existsSync(libPath)) return null;
    return { dir: dirPath, version };
  } catch {
    return null;
  }
}

function findHostWidevineCdm() {
  const home = os.homedir();
  const directCandidates = [];
  const versionParentDirs = [];

  if (IS_MAC) {
    directCandidates.push(
      '/Applications/Google Chrome.app/Contents/Frameworks/Google Chrome Framework.framework/Versions/Current/Libraries/WidevineCdm',
      '/Applications/Microsoft Edge.app/Contents/Frameworks/Microsoft Edge Framework.framework/Versions/Current/Libraries/WidevineCdm',
      '/Applications/Brave Browser.app/Contents/Frameworks/Brave Browser Framework.framework/Versions/Current/Libraries/WidevineCdm',
    );
    versionParentDirs.push(
      path.join(home, 'Library/Application Support/Google/Chrome/WidevineCdm'),
      path.join(home, 'Library/Application Support/Microsoft Edge/WidevineCdm'),
    );
  } else if (IS_WIN) {
    const localAppData = process.env.LOCALAPPDATA || '';
    const pf = process.env.PROGRAMFILES || 'C:\\Program Files';
    const pfx86 = process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)';
    if (localAppData) {
      versionParentDirs.push(
        path.join(localAppData, 'Google', 'Chrome', 'User Data', 'WidevineCdm'),
        path.join(localAppData, 'Microsoft', 'Edge', 'User Data', 'WidevineCdm'),
      );
    }
    for (const appRoot of [
      path.join(pf, 'Google', 'Chrome', 'Application'),
      path.join(pfx86, 'Google', 'Chrome', 'Application'),
      path.join(pfx86, 'Microsoft', 'Edge', 'Application'),
      path.join(pf, 'Microsoft', 'Edge', 'Application'),
    ]) {
      try {
        if (!fsSync.existsSync(appRoot)) continue;
        const vers = fsSync.readdirSync(appRoot).filter((d) => /^\d+\.\d+/.test(d)).sort(compareDottedVersions).reverse();
        for (const v of vers.slice(0, 3)) {
          directCandidates.push(path.join(appRoot, v, 'WidevineCdm'));
        }
      } catch {}
    }
  } else {
    directCandidates.push('/opt/google/chrome/WidevineCdm', '/opt/microsoft/msedge/WidevineCdm');
    versionParentDirs.push(path.join(home, '.config/google-chrome/WidevineCdm'));
  }

  const found = [];
  for (const parent of versionParentDirs) {
    try {
      if (!fsSync.existsSync(parent)) continue;
      for (const entry of fsSync.readdirSync(parent)) {
        if (!/^\d+\.\d+/.test(entry)) continue;
        const hit = readValidWidevineDir(path.join(parent, entry));
        if (hit) found.push(hit);
      }
    } catch {}
  }
  for (const dir of directCandidates) {
    const hit = readValidWidevineDir(dir);
    if (hit) found.push(hit);
  }
  if (!found.length) return null;
  found.sort((a, b) => compareDottedVersions(b.version, a.version));
  return found[0];
}

async function syncProfileWidevineCdm(userDataDir, enabled) {
  const wvRoot = path.join(userDataDir, 'WidevineCdm');
  if (!enabled) {
    // Only remove symlinks we created; never delete non-symlink user files blindly.
    try {
      const entries = await fs.readdir(wvRoot, { withFileTypes: true });
      for (const ent of entries) {
        if (ent.isSymbolicLink()) {
          await fs.unlink(path.join(wvRoot, ent.name)).catch(() => {});
        }
      }
    } catch {}
    return { mounted: false, reason: 'disabled' };
  }
  const hostWv = findHostWidevineCdm();
  if (!hostWv) return { mounted: false, reason: 'not_found' };
  try {
    await fs.mkdir(wvRoot, { recursive: true });
    // Remove stale symlinks to older versions
    const existing = await fs.readdir(wvRoot, { withFileTypes: true });
    for (const ent of existing) {
      if (ent.name !== hostWv.version && ent.isSymbolicLink()) {
        await fs.unlink(path.join(wvRoot, ent.name)).catch(() => {});
      }
    }
    const targetLink = path.join(wvRoot, hostWv.version);
    try {
      const st = await fs.lstat(targetLink);
      if (st.isSymbolicLink()) {
        const curTarget = await fs.readlink(targetLink);
        if (path.resolve(wvRoot, curTarget) === path.resolve(hostWv.dir)) {
          return { mounted: true, version: hostWv.version, source: hostWv.dir };
        }
        await fs.unlink(targetLink);
      } else {
        return { mounted: true, version: hostWv.version, source: targetLink };
      }
    } catch {}
    await fs.symlink(hostWv.dir, targetLink, IS_WIN ? 'junction' : 'dir');
    return { mounted: true, version: hostWv.version, source: hostWv.dir };
  } catch (e) {
    return { mounted: false, reason: e.message };
  }
}

async function launchProfile(profile, startupUrlOverride = '', slotNumber = 0) {
  const inflight = launchingProfiles.get(profile.id);
  if (inflight) {
    return inflight;
  }
  const task = launchProfileImpl(profile, startupUrlOverride, slotNumber);
  launchingProfiles.set(profile.id, task);
  try {
    return await task;
  } finally {
    if (launchingProfiles.get(profile.id) === task) {
      launchingProfiles.delete(profile.id);
    }
  }
}

async function launchProfileImpl(profile, startupUrlOverride = '', slotNumber = 0) {
  if (runningInstances.has(profile.id)) {
    const existing = runningInstances.get(profile.id);
    if (startupUrlOverride) {
      await openUrlInRunningInstance(existing, startupUrlOverride);
    } else {
      await focusProcessByPid(existing.pid);
    }
    return existing;
  }
  const settings = await getSettings();
  const binary = await detectBinary(settings.binaryPath);
  if (!binary.found) {
    throw new Error(`未找到浏览器可执行文件：${binary.path}`);
  }

  const userDataDir = resolveProfileDataDir(profile.id);
  await fs.mkdir(userDataDir, { recursive: true });
  await syncProfileChromeBranding(userDataDir, profile, slotNumber);
  const wvMount = await syncProfileWidevineCdm(userDataDir, profile.autoMountWidevine !== false);

  // If proxy has username:password authentication, spin up a local loopback auth relay
  let relay = null;
  let cdpPort = 0;
  let handedOffToEntry = false;
  try {
    let effectiveProxyUrl = '';
    const startupNotices = [];
    if (wvMount.mounted) {
      startupNotices.push(`[Widevine] 已自动挂载本机 Widevine CDM ${wvMount.version} (${wvMount.source})`);
    }
    if (profile.proxyServer) {
      const spec = parseProxySpec(profile.proxyServer);
      if (spec?.hasAuth) {
        relay = await createLocalAuthProxyRelay(spec);
        effectiveProxyUrl = relay.chromiumProxyUrl;
        startupNotices.push(`[ProxyRelay] 已为认证代理启动本地免密中转 ${effectiveProxyUrl} -> ${spec.scheme}://${spec.host}:${spec.port}`);
      }
    }

    // Optional pre-launch exit probe: shared between autoSyncProxyGeo (timezone/location/WebRTC IP)
    // and WebRTC Mode 3 auto-detection so we only dial the proxy once.
    let resolvedWebrtcIp = '';
    let resolvedTimezone = '';
    let resolvedLocation = '';
    const wantGeoSync = Boolean(profile.autoSyncProxyGeo && profile.proxyServer);
    const wantMode3AutoIp = profile.webrtcMode === 'spoof_public_ip' && (!profile.webrtcPublicIp || wantGeoSync);

    if (wantGeoSync || wantMode3AutoIp) {
      const probe = await probeProxyExitIp(profile.proxyServer || '', 6500);
      if (probe.ok && probe.ip) {
        if (wantGeoSync) {
          if (probe.timezone) resolvedTimezone = probe.timezone;
          if (Number.isFinite(probe.lat) && Number.isFinite(probe.lon)) {
            resolvedLocation = `${probe.lat.toFixed(4)},${probe.lon.toFixed(4)}`;
          }
          startupNotices.push(
            `[ProxyGeoSync] 已按代理出口自动同步: IP=${probe.ip}${probe.timezone ? `, TZ=${probe.timezone}` : ''}${resolvedLocation ? `, Geo=${resolvedLocation}` : ''} (${probe.latencyMs}ms)`
          );
        }
        if (profile.webrtcMode === 'spoof_public_ip') {
          resolvedWebrtcIp = probe.ip;
          startupNotices.push(`[WebRTC Mode 3] 自动探测出口 IP 成功: ${resolvedWebrtcIp}${probe.country ? ` (${probe.country} ${probe.city || ''})` : ''} (${probe.latencyMs}ms)`);
        }
      } else {
        if (wantGeoSync) {
          startupNotices.push(`[ProxyGeoSync] 出口探测失败 (${redactProxyUrl(probe.error || 'unknown')})，沿用环境预设时区与定位`);
        }
        if (profile.webrtcMode === 'spoof_public_ip' && !profile.webrtcPublicIp) {
          startupNotices.push(`[WebRTC Mode 3] 自动探测出口 IP 失败 (${redactProxyUrl(probe.error || 'unknown')})，已降级为 Mode 2 零泄露保护`);
        }
      }
    }
    if (profile.webrtcMode === 'spoof_public_ip' && !resolvedWebrtcIp && profile.webrtcPublicIp) {
      resolvedWebrtcIp = profile.webrtcPublicIp;
      startupNotices.push(`[WebRTC Mode 3] 使用指定公网伪装 IP: ${resolvedWebrtcIp}`);
    }

    cdpPort = await allocateCdpPort(settings.baseCdpPort || 19222);
    const args = buildLaunchArgs(profile, cdpPort, startupUrlOverride, slotNumber, {
      effectiveProxyUrl,
      resolvedWebrtcIp,
      resolvedTimezone,
      resolvedLocation,
    });

    const childEnv = { ...process.env };
    if (profile.lang && !IS_WIN) {
      const posixLocale = `${profile.lang.replace(/-/g, '_')}.UTF-8`;
      childEnv.LANG = posixLocale;
      childEnv.LC_ALL = posixLocale;
    }

    // Check obvious CPU architecture mismatch before spawning
    if (IS_MAC && os.arch() === 'x64' && binary.arch === 'arm64') {
      throw new Error(`架构不兼容：当前为 Intel Mac (x64)，无法运行 Apple Silicon (arm64) 内核 (${binary.path})`);
    }
    if (IS_WIN && os.arch() === 'x64' && binary.arch === 'arm64') {
      throw new Error(`架构不兼容：当前为 Windows x64，无法运行 ARM64 内核 (${binary.path})`);
    }

    // IMPORTANT: Never pass windowsHide: true when spawning GUI chrome.exe on Windows!
    // libuv sets STARTUPINFO.wShowWindow = SW_HIDE, which makes Chrome's main window
    // launch invisibly (IsWindowVisible=false) when combined with --window-position.
    const proc = spawn(binary.path, args, {
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: true,
      windowsHide: false,
      env: childEnv,
    });
    proc.unref();

    const entry = {
      proc,
      pid: proc.pid,
      cdpPort,
      relay,
      reattached: false,
      resolvedWebrtcIp,
      slotNumber,
      windowLabel: buildWindowLabel(profile, slotNumber),
      startedAt: new Date().toISOString(),
      args,
      logs: [...startupNotices],
    };
    handedOffToEntry = true;
    runningInstances.set(profile.id, entry);
    reservedCdpPorts.delete(cdpPort);
    cdpPort = 0;

    const earlyStderr = [];
    const pushLog = (stream, chunk) => {
      const lines = chunk.toString('utf8').split(/\r?\n/).filter(Boolean);
      for (const line of lines) {
        if (stream === 'ERR' && earlyStderr.length < 8) earlyStderr.push(line);
        const formatted = `[${new Date().toLocaleTimeString('zh-CN', { hour12: false })}] [${stream}] ${line}`;
        entry.logs.push(formatted);
        if (entry.logs.length > 300) entry.logs.shift();
        broadcastEvent('log', { profileId: profile.id, line: formatted });
      }
    };

    proc.stdout.on('data', (c) => pushLog('OUT', c));
    proc.stderr.on('data', (c) => pushLog('ERR', c));

    let resolveEarlyFail = null;
    const earlyFailPromise = new Promise((resolve) => {
      resolveEarlyFail = resolve;
    });

    const cleanupEntry = (exitInfo) => {
      if (entry.relay) {
        entry.relay.close();
        entry.relay = null;
      }
      if (runningInstances.get(profile.id) === entry) {
        runningInstances.delete(profile.id);
        broadcastEvent('status', {
          profileId: profile.id,
          running: false,
          ...exitInfo,
        });
      }
    };

    proc.on('error', (err) => {
      pushLog('ERR', Buffer.from(`spawn error: ${err?.message || err}`));
      cleanupEntry({ exitCode: -1, signal: null });
      if (resolveEarlyFail) resolveEarlyFail({ kind: 'error', err });
    });

    proc.on('exit', (code, signal) => {
      cleanupEntry({ exitCode: code, signal });
      if (resolveEarlyFail) resolveEarlyFail({ kind: 'exit', code, signal });
    });

    // Wait briefly to catch immediate launch failures (Gatekeeper SIGKILL, SmartScreen/Zone.Identifier,
    // missing DLL 0xC0000135, broken unzip, bad arch) instead of falsely reporting "已启动".
    const earlyResult = await Promise.race([
      earlyFailPromise,
      new Promise((resolve) => setTimeout(() => resolve(null), 650)),
    ]);
    resolveEarlyFail = null;

    if (earlyResult) {
      const hints = [];
      if (IS_MAC) {
        const appIdx = binary.path.indexOf('.app/');
        const appBundle = appIdx !== -1 ? binary.path.slice(0, appIdx + 4) : binary.path;
        const qCheck = await execFileText('xattr', ['-p', 'com.apple.quarantine', appBundle], 2000);
        if (qCheck.ok || earlyResult.signal === 'SIGKILL') {
          hints.push(`疑似被 macOS Gatekeeper 隔离拦截，请在终端执行：xattr -cr "${appBundle}"`);
        }
      } else if (IS_WIN) {
        const binDir = path.dirname(binary.path);
        let hasMotw = false;
        for (const f of [binary.path, path.join(binDir, 'chrome.dll')]) {
          try {
            await fs.access(`${f}:Zone.Identifier`, fsSync.constants.F_OK);
            hasMotw = true;
            break;
          } catch {}
        }
        if (hasMotw) {
          hints.push(`检测到 Windows 下载隔离标记 (Zone.Identifier)，请在 PowerShell 执行：Unblock-File -Path "${binDir}\\*"`);
        }
        if (earlyResult.code === -1073741515 || earlyResult.code === 3221225781) {
          hints.push('错误码 0xC0000135（缺少依赖 DLL）：请确认已完整解压压缩包内的全部 76 个文件，不要单独复制 chrome.exe');
        } else if (earlyResult.code === -1073741795 || earlyResult.code === 3221225501) {
          hints.push('错误码 0xC000001D（CPU 指令集不兼容）');
        }
      }
      const detail = earlyResult.kind === 'error'
        ? (earlyResult.err?.message || String(earlyResult.err))
        : `进程立即退出 (code=${earlyResult.code}, signal=${earlyResult.signal || 'none'})`;
      const stderrHint = earlyStderr.length ? ` | stderr: ${earlyStderr.slice(-2).join(' ; ')}` : '';
      const hintText = hints.length ? `\n排查建议：${hints.join('；')}` : '';
      throw new Error(`浏览器启动失败 (${binary.path})：${detail}${stderrHint}${hintText}`);
    }

    if (IS_WIN && proc.pid) {
      const launchedPid = proc.pid;
      setTimeout(() => {
        if (runningInstances.get(profile.id)?.pid === launchedPid) {
          focusProcessByPid(launchedPid).catch(() => {});
        }
      }, 1000);
    }

    broadcastEvent('status', {
      profileId: profile.id,
      running: true,
      pid: proc.pid,
      cdpPort: entry.cdpPort,
      startedAt: entry.startedAt,
    });

    return entry;
  } catch (err) {
    if (!handedOffToEntry && relay) {
      try { relay.close(); } catch {}
    }
    throw err;
  } finally {
    if (cdpPort) reservedCdpPorts.delete(cdpPort);
  }
}

async function tryGracefulCdpClose(cdpPort) {
  if (!cdpPort) return false;
  try {
    const verRes = await fetch(`http://127.0.0.1:${cdpPort}/json/version`, {
      signal: AbortSignal.timeout(1200),
    });
    if (!verRes.ok) return false;
    const ver = await verRes.json();
    if (!ver.webSocketDebuggerUrl) return false;
    await sendCdpCommand(ver.webSocketDebuggerUrl, 'Browser.close', {});
    return true;
  } catch {
    return false;
  }
}

async function forceKillPidTree(pid) {
  if (!pid) return;
  if (IS_WIN) {
    await execFileText('taskkill', ['/PID', String(pid), '/T', '/F'], 4000);
    return;
  }
  try { process.kill(-pid, 'SIGKILL'); } catch {}
  try { process.kill(pid, 'SIGKILL'); } catch {}
}

async function stopProfile(profileId, { waitForExitMs = 0 } = {}) {
  const inst = runningInstances.get(profileId);
  if (!inst) return false;
  const finishDead = () => {
    if (runningInstances.get(profileId) !== inst) return;
    if (inst.relay) {
      inst.relay.close();
      inst.relay = null;
    }
    runningInstances.delete(profileId);
    broadcastEvent('status', { profileId, running: false });
  };
  try {
    // Prefer graceful CDP Browser.close on all platforms so cookies/Preferences flush cleanly.
    const closedGracefully = await tryGracefulCdpClose(inst.cdpPort);
    if (!closedGracefully) {
      if (IS_WIN) {
        if (inst.pid) await execFileText('taskkill', ['/PID', String(inst.pid), '/T'], 3000);
      } else if (inst.proc && !inst.reattached) {
        inst.proc.kill('SIGTERM');
      } else if (inst.pid) {
        process.kill(inst.pid, 'SIGTERM');
      }
    }

    const pollMs = waitForExitMs > 0 ? waitForExitMs : (inst.reattached ? 1500 : 0);
    if (pollMs > 0 && inst.pid) {
      const deadline = Date.now() + pollMs;
      while (Date.now() < deadline) {
        if (!isPidAlive(inst.pid)) {
          finishDead();
          return true;
        }
        await new Promise((r) => setTimeout(r, 150));
      }
      if (waitForExitMs > 0 && isPidAlive(inst.pid)) {
        await forceKillPidTree(inst.pid);
        for (let i = 0; i < 10 && isPidAlive(inst.pid); i++) {
          await new Promise((r) => setTimeout(r, 150));
        }
        finishDead();
        return true;
      }
    }

    setTimeout(async () => {
      if (runningInstances.get(profileId) !== inst) return;
      if (inst.pid && isPidAlive(inst.pid)) {
        await forceKillPidTree(inst.pid);
      }
      if (runningInstances.get(profileId) === inst && (inst.reattached || !isPidAlive(inst.pid))) {
        finishDead();
      }
    }, IS_WIN ? 3000 : 3500);
  } catch {
    if (inst.reattached) finishDead();
  }
  return true;
}

function isPidAlive(pid) {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function extractUserDataDirFromCmd(cmd) {
  if (!cmd) return '';
  // Windows CreateProcess/libuv quotes entire arguments with spaces as "--user-data-dir=C:\My Path\...",
  // whereas shells/POSIX may quote only the value as --user-data-dir="...". Handle both cleanly.
  const m = cmd.match(
    /(?:"--user-data-dir=([^"]+)"|'--user-data-dir=([^']+)'|--user-data-dir=(?:"([^"]+)"|'([^']+)'|([^\s"]+)))/
  );
  return m ? (m[1] || m[2] || m[3] || m[4] || m[5] || '') : '';
}

function pruneDeadReattachedInstances() {
  for (const [profileId, inst] of runningInstances) {
    if (inst.reattached && inst.pid && !isPidAlive(inst.pid)) {
      if (inst.relay) {
        inst.relay.close();
        inst.relay = null;
      }
      runningInstances.delete(profileId);
      broadcastEvent('status', { profileId, running: false });
    }
  }
}

async function reattachRunningInstances() {
  const profiles = await getProfiles();
  const profileMap = new Map(profiles.map((p, idx) => [p.id, { profile: p, slotNumber: idx + 1 }]));
  /** @type {Array<{ pid: number, cmd: string }>} */
  const candidates = [];

  if (IS_WIN) {
    const ps = `
$procs = Get-CimInstance Win32_Process -ErrorAction SilentlyContinue |
  Where-Object { $_.CommandLine -and $_.CommandLine -like '*--user-data-dir=*' -and $_.CommandLine -notlike '*--type=*' } |
  Select-Object ProcessId, CommandLine
if ($procs) { ConvertTo-Json -InputObject @($procs) -Compress } else { '[]' }
`;
    const res = await runPowerShell(ps, 6000);
    if (res.ok && res.output) {
      try {
        const list = JSON.parse(res.output);
        for (const item of Array.isArray(list) ? list : [list]) {
          if (item?.ProcessId && item?.CommandLine) {
            candidates.push({ pid: Number(item.ProcessId), cmd: String(item.CommandLine) });
          }
        }
      } catch {}
    }
  } else {
    const res = await execFileText('ps', ['-axww', '-o', 'pid=,command=']);
    if (res.ok && res.output) {
      for (const line of res.output.split('\n')) {
        const m = /^\s*(\d+)\s+(.+)$/.exec(line);
        if (!m) continue;
        candidates.push({ pid: Number(m[1]), cmd: m[2] });
      }
    }
  }

  for (const { pid, cmd } of candidates) {
    if (cmd.includes('--type=')) continue;
    const rawDir = extractUserDataDirFromCmd(cmd);
    if (!rawDir || !isPathInsideDir(rawDir, USER_DATA_ROOT)) continue;
    const portMatch = cmd.match(/--remote-debugging-port=(\d+)/);
    if (!portMatch) continue;
    const profileId = path.basename(rawDir);
    if (!profileMap.has(profileId) || runningInstances.has(profileId)) continue;
    const { profile, slotNumber } = profileMap.get(profileId);
    const cdpPort = Number(portMatch[1]);
    const webrtcMatch = cmd.match(/--fingerprint-webrtc-ip=([^\s"]+)/);
    runningInstances.set(profileId, {
      proc: null,
      pid,
      cdpPort,
      relay: null,
      reattached: true,
      resolvedWebrtcIp: webrtcMatch ? webrtcMatch[1] : '',
      slotNumber,
      windowLabel: buildWindowLabel(profile, slotNumber),
      startedAt: new Date().toISOString(),
      args: splitShellArgs(cmd).slice(1),
      logs: [`[Reattach] 服务重启后已自动重新接管运行中实例 (PID ${pid}, CDP :${cdpPort})`],
    });
  }
}

let metricsCache = { ts: 0, map: new Map() };
let metricsInFlight = null;
let prevWinProcCpu = { ts: 0, samples: new Map() };
async function collectProcessTreeMetrics() {
  if (runningInstances.size === 0) return new Map();
  const now = Date.now();
  if (now - metricsCache.ts < 3000) return metricsCache.map;
  if (metricsInFlight) return metricsInFlight;
  metricsInFlight = collectProcessTreeMetricsImpl(now).finally(() => {
    metricsInFlight = null;
  });
  return metricsInFlight;
}

async function collectProcessTreeMetricsImpl(now) {
  const byPpid = new Map();
  const selfInfo = new Map();

  if (IS_WIN) {
    const ps = `
$procs = Get-CimInstance Win32_Process -ErrorAction SilentlyContinue |
  Select-Object ProcessId, ParentProcessId, WorkingSetSize, KernelModeTime, UserModeTime
if ($procs) { ConvertTo-Json -InputObject @($procs) -Compress } else { '[]' }
`;
    const res = await runPowerShell(ps, 6000);
    const nextCpuSamples = new Map();
    const elapsedMs = prevWinProcCpu.ts > 0 ? Math.max(250, now - prevWinProcCpu.ts) : 0;
    if (res.ok && res.output) {
      try {
        const list = JSON.parse(res.output);
        for (const p of Array.isArray(list) ? list : [list]) {
          const pid = Number(p?.ProcessId);
          const ppid = Number(p?.ParentProcessId);
          if (!Number.isFinite(pid)) continue;
          const rssKb = Math.round(Number(p?.WorkingSetSize || 0) / 1024);
          // KernelModeTime & UserModeTime are in 100-nanosecond intervals (1e4 per ms).
          const totalTicks100ns = Number(p?.KernelModeTime || 0) + Number(p?.UserModeTime || 0);
          nextCpuSamples.set(pid, totalTicks100ns);
          let cpu = 0;
          if (elapsedMs > 0 && prevWinProcCpu.samples.has(pid)) {
            const deltaTicks = Math.max(0, totalTicks100ns - prevWinProcCpu.samples.get(pid));
            const deltaMs = deltaTicks / 10000;
            cpu = (deltaMs / elapsedMs) * 100;
          }
          selfInfo.set(pid, { rssKb, cpu });
          if (!byPpid.has(ppid)) byPpid.set(ppid, []);
          byPpid.get(ppid).push(pid);
        }
        prevWinProcCpu = { ts: now, samples: nextCpuSamples };
      } catch {}
    }
  } else {
    const res = await execFileText('ps', ['-ax', '-o', 'pid=,ppid=,rss=,%cpu=']);
    if (res.ok && res.output) {
      for (const line of res.output.split('\n')) {
        const m = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+([\d.]+)/.exec(line);
        if (!m) continue;
        const pid = Number(m[1]);
        const ppid = Number(m[2]);
        const rssKb = Number(m[3]);
        const cpu = Number(m[4]);
        selfInfo.set(pid, { rssKb, cpu });
        if (!byPpid.has(ppid)) byPpid.set(ppid, []);
        byPpid.get(ppid).push(pid);
      }
    }
  }

  const result = new Map();
  for (const [profileId, inst] of runningInstances) {
    let totalRssKb = 0;
    let totalCpu = 0;
    const queue = [inst.pid];
    const visited = new Set();
    while (queue.length) {
      const cur = queue.shift();
      if (visited.has(cur)) continue;
      visited.add(cur);
      const info = selfInfo.get(cur);
      if (info) {
        totalRssKb += info.rssKb;
        totalCpu += info.cpu;
      }
      const children = byPpid.get(cur);
      if (children) queue.push(...children);
    }
    result.set(profileId, {
      memoryMB: Math.round(totalRssKb / 1024),
      cpuPercent: Number(totalCpu.toFixed(1)),
      processCount: visited.size,
    });
  }
  metricsCache = { ts: now, map: result };
  return result;
}

async function getPrimaryScreenBounds() {
  if (IS_MAC) {
    const jxa = `
ObjC.import("AppKit");
function run() {
  var screen = $.NSScreen.mainScreen;
  if (!screen || screen.isNil()) return "0,25,1440,875";
  var full = screen.frame;
  var vis = screen.visibleFrame;
  var x = Math.round(vis.origin.x);
  var y = Math.round(full.size.height - (vis.origin.y + vis.size.height));
  var w = Math.round(vis.size.width);
  var h = Math.round(vis.size.height);
  return [x, y, w, h].join(",");
}
`;
    const res = await execFileText('osascript', ['-l', 'JavaScript', '-e', jxa]);
    if (res.ok) {
      const parts = res.output.split(',').map(Number);
      if (parts.length === 4 && parts.every(Number.isFinite) && parts[2] > 200) {
        return { x: parts[0], y: parts[1], width: parts[2], height: parts[3] };
      }
    }
  } else if (IS_WIN) {
    const ps = `
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class WinWorkArea {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
  [DllImport("user32.dll")] public static extern bool SystemParametersInfo(uint uiAction, uint uiParam, out RECT pvParam, uint fWinIni);
  [DllImport("user32.dll")] public static extern uint GetDpiForSystem();
  [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr value);
  public static string GetDipWorkArea() {
    try { SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch {}
    RECT r;
    if (!SystemParametersInfo(0x0030, 0, out r, 0)) return "0,0,1440,860";
    double scale = 1.0;
    try { uint dpi = GetDpiForSystem(); if (dpi >= 96) scale = dpi / 96.0; } catch {}
    int x = (int)Math.Round(r.Left / scale);
    int y = (int)Math.Round(r.Top / scale);
    int w = (int)Math.Round((r.Right - r.Left) / scale);
    int h = (int)Math.Round((r.Bottom - r.Top) / scale);
    return x + "," + y + "," + w + "," + h;
  }
}
"@
[WinWorkArea]::GetDipWorkArea()
`;
    const res = await runPowerShell(ps, 4000);
    if (res.ok) {
      const parts = res.output.split(',').map(Number);
      if (parts.length === 4 && parts.every(Number.isFinite) && parts[2] > 200) {
        return { x: parts[0], y: parts[1], width: parts[2], height: parts[3] };
      }
    }
    return { x: 0, y: 0, width: 1440, height: 860 };
  }
  return { x: 0, y: 28, width: 1440, height: 870 };
}

async function tileRunningWindows(targetIds = null) {
  const entries = [...runningInstances.entries()]
    .filter(([id]) => !targetIds || targetIds.includes(id))
    .sort((a, b) => (a[1].slotNumber || 0) - (b[1].slotNumber || 0));
  if (!entries.length) return { count: 0, tiled: 0 };

  const screen = await getPrimaryScreenBounds();
  const n = entries.length;
  const cols = n <= 1 ? 1 : n <= 4 ? 2 : 3;
  const rows = Math.ceil(n / cols);
  const gap = 8;
  const cellW = Math.max(360, Math.floor((screen.width - gap * (cols + 1)) / cols));
  const cellH = Math.max(300, Math.floor((screen.height - gap * (rows + 1)) / rows));

  let tiled = 0;
  for (let i = 0; i < n; i++) {
    const [, inst] = entries[i];
    const col = i % cols;
    const row = Math.floor(i / cols);
    const left = screen.x + gap + col * (cellW + gap);
    const top = screen.y + gap + row * (cellH + gap);
    try {
      const base = `http://127.0.0.1:${inst.cdpPort}`;
      const [verRes, listRes] = await Promise.all([
        fetch(`${base}/json/version`, { signal: AbortSignal.timeout(1500) }),
        fetch(`${base}/json/list`, { signal: AbortSignal.timeout(1500) }),
      ]);
      if (!verRes.ok || !listRes.ok) continue;
      const ver = await verRes.json();
      const pages = await listRes.json();
      const page = pages.find((t) => t.type === 'page');
      if (!ver.webSocketDebuggerUrl || !page?.id) continue;
      const winInfo = await sendCdpCommand(ver.webSocketDebuggerUrl, 'Browser.getWindowForTarget', {
        targetId: page.id,
      });
      if (winInfo?.windowId !== undefined) {
        await sendCdpCommand(ver.webSocketDebuggerUrl, 'Browser.setWindowBounds', {
          windowId: winInfo.windowId,
          bounds: { windowState: 'normal' },
        }).catch(() => {});
        await sendCdpCommand(ver.webSocketDebuggerUrl, 'Browser.setWindowBounds', {
          windowId: winInfo.windowId,
          bounds: { left, top, width: cellW, height: cellH },
        });
        await focusProcessByPid(inst.pid);
        tiled++;
      }
    } catch {}
  }
  return { count: n, tiled, grid: `${cols}x${rows}`, screen };
}

async function readTailLines(filePath, maxBytes = 4096, maxLines = 6) {
  let fh = null;
  try {
    fh = await fs.open(filePath, 'r');
    const stat = await fh.stat();
    const toRead = Math.min(stat.size, maxBytes);
    const offset = Math.max(0, stat.size - toRead);
    const buf = Buffer.alloc(toRead);
    if (toRead > 0) await fh.read(buf, 0, toRead, offset);
    const lines = buf.toString('utf8').trim().split('\n');
    return {
      active: Date.now() - stat.mtimeMs < 60_000,
      tail: lines.slice(-maxLines).join('\n'),
      updatedAt: stat.mtime.toISOString(),
    };
  } catch {
    return { active: false, tail: '' };
  } finally {
    if (fh) try { await fh.close(); } catch {}
  }
}

function validateApiSecurity(req, method, pathname) {
  // 1. Validate Host header on ALL routes (including HTML pages) to block DNS rebinding attacks
  const hostHeader = String(req.headers.host || '').trim().toLowerCase();
  const hostWithPort = HOST.includes(':') ? `[${HOST}]:${PORT}` : `${HOST}:${PORT}`;
  const allowedHosts = new Set([
    `127.0.0.1:${PORT}`, `localhost:${PORT}`, `[::1]:${PORT}`, hostWithPort.toLowerCase(),
    ...(PORT === 80 ? ['127.0.0.1', 'localhost', '[::1]', HOST.toLowerCase()] : []),
  ]);
  if (!hostHeader || !allowedHosts.has(hostHeader)) {
    return { ok: false, status: 403, error: 'Forbidden Host header' };
  }
  if (!pathname.startsWith('/api/')) return { ok: true };

  // 2. Block cross-site browser requests (CSRF protection) while allowing same-origin UI & local CLI
  const secFetchSite = String(req.headers['sec-fetch-site'] || '').toLowerCase();
  const origin = String(req.headers.origin || '').toLowerCase();
  const allowedOrigins = new Set([
    `http://127.0.0.1:${PORT}`,
    `http://localhost:${PORT}`,
    `http://[::1]:${PORT}`,
    `http://${hostWithPort.toLowerCase()}`,
    ...(PORT === 80 ? ['http://127.0.0.1', 'http://localhost', 'http://[::1]'] : []),
  ]);
  if (secFetchSite && secFetchSite !== 'same-origin' && secFetchSite !== 'none') {
    return { ok: false, status: 403, error: `Cross-site API request blocked (${secFetchSite})` };
  }
  if (origin && !allowedOrigins.has(origin)) {
    return { ok: false, status: 403, error: `Cross-origin API request blocked (${origin})` };
  }
  // Extra guard: mutating methods from browsers must not arrive with mismatched or malformed referer
  if (['POST', 'PUT', 'DELETE'].includes(method)) {
    if (req.headers.referer) {
      let refOrigin = '';
      try {
        refOrigin = new URL(req.headers.referer).origin.toLowerCase();
      } catch {
        return { ok: false, status: 403, error: 'Malformed Referer header blocked' };
      }
      if (!allowedOrigins.has(refOrigin)) {
        return { ok: false, status: 403, error: 'Cross-origin Referer blocked' };
      }
    }
    const contentLen = Number(req.headers['content-length'] || 0);
    const hasBody = contentLen > 0 || Boolean(req.headers['transfer-encoding']);
    if (hasBody) {
      const ct = String(req.headers['content-type'] || '').toLowerCase();
      if (!ct.startsWith('application/json')) {
        return { ok: false, status: 415, error: 'Content-Type must be application/json' };
      }
    }
  }
  return { ok: true };
}

async function readRequestBody(req) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > 2 * 1024 * 1024) throw new Error('Request body too large');
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString('utf8');
  return text ? JSON.parse(text) : {};
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

async function serveStatic(res, relPath) {
  const safePath = path.normalize(relPath).replace(/^(\.\.(\/|\\|$))+/, '');
  const fullPath = path.join(PUBLIC_DIR, safePath);
  if (!isPathInsideDir(fullPath, PUBLIC_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  try {
    const content = await fs.readFile(fullPath);
    const ext = path.extname(fullPath).toLowerCase();
    const extraHeaders = {};
    if (safePath === 'audit.html') {
      // Request all high-entropy Client Hints (including Sec-CH-DPR / DPR) so /audit
      // can verify HTTP headers against JS navigator.userAgentData & devicePixelRatio.
      extraHeaders['Accept-CH'] =
        'Sec-CH-UA, Sec-CH-UA-Arch, Sec-CH-UA-Bitness, Sec-CH-UA-Full-Version, Sec-CH-UA-Full-Version-List, Sec-CH-UA-Mobile, Sec-CH-UA-Model, Sec-CH-UA-Platform, Sec-CH-UA-Platform-Version, Device-Memory, Sec-CH-Device-Memory, Sec-CH-DPR, DPR';
      extraHeaders['Critical-CH'] =
        'Sec-CH-UA-Platform-Version, Sec-CH-UA-Full-Version-List, Sec-CH-UA-Arch, Device-Memory, Sec-CH-DPR';
    }
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': 'no-store',
      ...extraHeaders,
    });
    res.end(content);
  } catch {
    res.writeHead(404);
    res.end('Not Found');
  }
}

async function getSystemInfo() {
  const settings = await getSettings();
  const binary = await detectBinary(settings.binaryPath);
  const buildLogPath = path.join(
    STUDIO_ROOT,
    IS_WIN ? 'windows-build/build.log' : (IS_MAC ? 'macos-build/build.log' : 'linux-build/build.log')
  );
  const buildStatus = await readTailLines(buildLogPath, 4096, 6);
  return {
    host: {
      platform: os.platform(),
      arch: os.arch(),
      release: os.release(),
      cpus: os.cpus().length,
      cpuModel: os.cpus()[0]?.model || '',
      totalMemGB: Number((os.totalmem() / 1024 ** 3).toFixed(1)),
    },
    binary,
    settings,
    buildStatus,
    studioRoot: STUDIO_ROOT,
  };
}

const server = http.createServer(async (req, res) => {
  try {
    const urlObj = new URL(req.url, `http://${HOST}:${PORT}`);
    const pathname = urlObj.pathname;
    const method = req.method || 'GET';

    const sec = validateApiSecurity(req, method, pathname);
    if (!sec.ok) {
      return sendJson(res, sec.status, { error: sec.error });
    }

    // SSE stream
    if (method === 'GET' && pathname === '/api/events') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
      });
      res.write(`event: connected\ndata: ${JSON.stringify({ ok: true })}\n\n`);
      sseClients.add(res);
      const cleanupSse = () => sseClients.delete(res);
      req.on('close', cleanupSse);
      res.on('close', cleanupSse);
      res.on('error', cleanupSse);
      return;
    }

    // Echo HTTP request headers (for Self-Audit Lab Client Hints verification)
    if (method === 'GET' && pathname === '/api/echo-headers') {
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'Accept-CH':
          'Sec-CH-UA, Sec-CH-UA-Arch, Sec-CH-UA-Bitness, Sec-CH-UA-Full-Version, Sec-CH-UA-Full-Version-List, Sec-CH-UA-Mobile, Sec-CH-UA-Model, Sec-CH-UA-Platform, Sec-CH-UA-Platform-Version, Device-Memory, Sec-CH-Device-Memory, Sec-CH-DPR, DPR',
      });
      res.end(JSON.stringify({ headers: req.headers }));
      return;
    }

    // Store & retrieve latest self-audit report (strict numeric summary validation)
    if (method === 'POST' && pathname === '/api/audit-report') {
      const report = await readRequestBody(req);
      const rawId = String(report?.profileId || 'latest').trim().slice(0, 64);
      const reportId = /^[a-zA-Z0-9_-]+$/.test(rawId) ? rawId : 'latest';
      const rawSummary = report?.summary && typeof report.summary === 'object' ? report.summary : {};
      const safeSummary = {
        pass: clampInt(rawSummary.pass, 0, 500, 0),
        warn: clampInt(rawSummary.warn, 0, 500, 0),
        fail: clampInt(rawSummary.fail, 0, 500, 0),
        total: clampInt(rawSummary.total, 0, 500, 0),
      };
      const safeChecks = Array.isArray(report?.checks)
        ? report.checks.slice(0, 100).map((c) => ({
            id: String(c?.id || '').slice(0, 64),
            name: String(c?.name || '').slice(0, 160),
            status: ['PASS', 'WARN', 'FAIL'].includes(String(c?.status)) ? String(c.status) : 'WARN',
            detail: String(c?.detail || '').slice(0, 4000),
            data: c?.data,
          }))
        : [];
      const sanitizedReport = {
        profileId: reportId,
        timestamp: typeof report?.timestamp === 'string' ? report.timestamp.slice(0, 64) : new Date().toISOString(),
        summary: safeSummary,
        checks: safeChecks,
        receivedAt: new Date().toISOString(),
      };
      // Bound map growth to prevent memory exhaustion from bogus profileIds
      if (latestAuditReports.size > 500 && !latestAuditReports.has(reportId)) {
        const oldestKey = latestAuditReports.keys().next().value;
        if (oldestKey && oldestKey !== 'latest') latestAuditReports.delete(oldestKey);
      }
      latestAuditReports.set(reportId, sanitizedReport);
      latestAuditReports.set('latest', sanitizedReport);
      broadcastEvent('audit', { profileId: reportId, summary: safeSummary });
      return sendJson(res, 200, { ok: true });
    }
    if (method === 'GET' && pathname === '/api/audit-report') {
      const id = urlObj.searchParams.get('id') || 'latest';
      return sendJson(res, 200, latestAuditReports.get(id) || null);
    }

    // Probe proxy exit IP (supports socks5/http with or without user:pass auth)
    if (method === 'POST' && pathname === '/api/proxy/probe') {
      const body = await readRequestBody(req);
      const resProbe = await probeProxyExitIp(String(body.proxyServer || '').trim(), 8000);
      return sendJson(res, 200, resProbe);
    }

    // Check proxy end-to-end latency (deduplicated by proxy URL + concurrency limited)
    if (method === 'POST' && pathname === '/api/proxy/latency/check') {
      const body = await readRequestBody(req);
      const force = Boolean(body.force);
      const rawMinFresh = Number(body.minFreshMs);
      const minFreshMs = Number.isFinite(rawMinFresh) && rawMinFresh >= 0 ? Math.min(rawMinFresh, 300_000) : 4000;

      if (typeof body.proxyServer === 'string') {
        const result = await checkProxyLatencyDeduped(body.proxyServer, { force: true, minFreshMs: 0 });
        return sendJson(res, 200, { ok: true, result, checkedAt: new Date().toISOString() });
      }

      const profiles = await getProfiles();
      const targetIds = Array.isArray(body.profileIds) ? body.profileIds.map(String) : null;
      const summary = await checkProfilesProxyLatency(profiles, {
        targetIds,
        force,
        minFreshMs,
        concurrency: 5,
      });
      return sendJson(res, 200, {
        ok: true,
        ...summary,
        checkedAt: new Date().toISOString(),
      });
    }

    // System & Settings
    if (method === 'GET' && pathname === '/api/system') {
      return sendJson(res, 200, await getSystemInfo());
    }
    if (method === 'PUT' && pathname === '/api/settings') {
      const body = await readRequestBody(req);
      if (typeof body.binaryPath === 'string' && body.binaryPath.trim()) {
        const candidates = await expandBinaryCandidates(body.binaryPath.trim());
        const hasAllowed = candidates.some((c) => isAllowedBrowserBinaryPath(c));
        if (!hasAllowed) {
          return sendJson(res, 400, {
            error: '无效的浏览器路径：仅允许指向 chrome.exe / Chromium / msedge.exe 或包含浏览器的目录',
          });
        }
      }
      if (typeof body.defaultStartupUrl === 'string' && body.defaultStartupUrl.trim() &&
          !sanitizeStartupUrl(body.defaultStartupUrl)) {
        return sendJson(res, 400, { error: '默认启动页仅允许 http://、https:// 或 about:blank' });
      }
      await withFileLock(SETTINGS_FILE, async () => {
        const cur = await getSettings();
        let nextRefreshSec = cur.proxyLatencyRefreshSec ?? 600;
        if (body.proxyLatencyRefreshSec !== undefined) {
          const parsedSec = Number(body.proxyLatencyRefreshSec);
          if (Number.isFinite(parsedSec)) {
            nextRefreshSec = parsedSec <= 0 ? 0 : Math.min(3600, Math.max(10, Math.round(parsedSec)));
          }
        }
        const next = {
          binaryPath: typeof body.binaryPath === 'string' ? body.binaryPath.trim() : cur.binaryPath,
          defaultStartupUrl: typeof body.defaultStartupUrl === 'string'
            ? sanitizeStartupUrl(body.defaultStartupUrl)
            : cur.defaultStartupUrl,
          baseCdpPort: body.baseCdpPort !== undefined
            ? clampInt(body.baseCdpPort, 1024, 65000, cur.baseCdpPort)
            : cur.baseCdpPort,
          proxyLatencyRefreshSec: nextRefreshSec,
        };
        await writeJsonFile(SETTINGS_FILE, next);
      });
      return sendJson(res, 200, await getSystemInfo());
    }

    // Window management endpoints (tile windows, batch open URL)
    if (method === 'POST' && pathname === '/api/windows/tile') {
      const body = await readRequestBody(req);
      const ids = Array.isArray(body.ids) && body.ids.length ? body.ids : null;
      return sendJson(res, 200, { ok: true, ...(await tileRunningWindows(ids)) });
    }
    if (method === 'POST' && pathname === '/api/windows/open-url') {
      const body = await readRequestBody(req);
      const targetUrl = String(body.url || '').trim();
      if (!/^https?:\/\//i.test(targetUrl)) {
        return sendJson(res, 400, { error: '请输入合法的 http:// 或 https:// 地址' });
      }
      const ids = Array.isArray(body.ids) && body.ids.length ? body.ids : [...runningInstances.keys()];
      let opened = 0;
      for (const id of ids) {
        const inst = runningInstances.get(id);
        if (!inst) continue;
        try {
          await openUrlInRunningInstance(inst, targetUrl);
          opened++;
        } catch {}
      }
      return sendJson(res, 200, { ok: true, opened, total: ids.length });
    }

    // Export / Import / Collisions / Batch actions
    if (method === 'GET' && pathname === '/api/profiles/export') {
      const redact = urlObj.searchParams.get('redactProxyAuth') === '1';
      const profiles = await getProfiles();
      const payload = profiles.map((p) => ({
        ...p,
        proxyServer: redact && p.proxyServer ? redactProxyUrl(p.proxyServer) : p.proxyServer,
      }));
      return sendJson(res, 200, { version: 1, exportedAt: new Date().toISOString(), profiles: payload });
    }
    if (method === 'POST' && pathname === '/api/profiles/import') {
      const body = await readRequestBody(req);
      const incoming = Array.isArray(body) ? body : Array.isArray(body.profiles) ? body.profiles : [];
      if (!incoming.length) return sendJson(res, 400, { error: '未检测到可导入的环境列表' });
      const result = await withFileLock(PROFILES_FILE, async () => {
        const profiles = await getProfiles();
        const existingIds = new Set(profiles.map((p) => p.id));
        let added = 0;
        for (const raw of incoming) {
          // Strip customArgs on import as defense-in-depth against untrusted JSON flag injection
          let clean = sanitizeProfile({ ...raw, customArgs: '' });
          if (existingIds.has(clean.id)) {
            clean = { ...clean, id: `prof-${crypto.randomBytes(4).toString('hex')}` };
          }
          existingIds.add(clean.id);
          profiles.unshift(clean);
          added++;
        }
        await writeJsonFile(PROFILES_FILE, profiles);
        return { added, total: profiles.length };
      });
      return sendJson(res, 201, { ok: true, ...result });
    }
    if (method === 'GET' && pathname === '/api/profiles/collisions') {
      const profiles = await getProfiles();
      const seedGroups = new Map();
      const canvasGroups = new Map();
      let auditedCanvasCount = 0;
      for (const p of profiles) {
        const seed = canonicalizeSeed(p.fingerprint);
        if (seed) {
          if (!seedGroups.has(seed)) seedGroups.set(seed, []);
          seedGroups.get(seed).push({ id: p.id, name: p.name });
        }
        const rep = latestAuditReports.get(p.id);
        const canvasChk = rep?.checks?.find((c) => c.id === 'H4-canvas-consistency');
        const m = canvasChk?.detail?.match(/canvasHash=([0-9a-f]+)/i);
        if (m) {
          auditedCanvasCount++;
          if (!canvasGroups.has(m[1])) canvasGroups.set(m[1], []);
          canvasGroups.get(m[1]).push({ id: p.id, name: p.name });
        }
      }
      const duplicateSeeds = [...seedGroups.entries()]
        .filter(([, list]) => list.length > 1)
        .map(([seed, list]) => ({ seed, profiles: list }));
      const duplicateCanvas = [...canvasGroups.entries()]
        .filter(([, list]) => list.length > 1)
        .map(([hash, list]) => ({ hash, profiles: list }));
      return sendJson(res, 200, {
        ok: duplicateSeeds.length === 0 && duplicateCanvas.length === 0,
        duplicateSeeds,
        duplicateCanvas,
        checkedProfiles: profiles.length,
        auditedCanvasCount,
      });
    }
    if (method === 'POST' && pathname === '/api/profiles/batch') {
      const body = await readRequestBody(req);
      const action = String(body.action || '');
      const ids = Array.isArray(body.ids) ? body.ids : [];
      const profiles = await getProfiles();
      const idSet = new Set(ids);
      let count = 0;

      if (action === 'launch') {
        for (let i = 0; i < profiles.length; i++) {
          if (!idSet.has(profiles[i].id)) continue;
          try { await launchProfile(profiles[i], '', i + 1); count++; } catch {}
        }
      } else if (action === 'stop') {
        for (const id of ids) {
          if (await stopProfile(id)) count++;
        }
      } else if (action === 'audit') {
        for (let i = 0; i < profiles.length; i++) {
          const p = profiles[i];
          if (!idSet.has(p.id)) continue;
          const auditUrl = `http://${HOST}:${PORT}/audit?profileId=${encodeURIComponent(p.id)}`;
          const inst = runningInstances.get(p.id);
          try {
            if (inst) await openUrlInRunningInstance(inst, auditUrl, '/audit');
            else await launchProfile(p, auditUrl, i + 1);
            count++;
          } catch {}
        }
      } else if (action === 'group') {
        const group = String(body.group || '默认分组').trim().slice(0, 40) || '默认分组';
        count = await withFileLock(PROFILES_FILE, async () => {
          const curProfiles = await getProfiles();
          let updatedCount = 0;
          for (const p of curProfiles) {
            if (idSet.has(p.id)) {
              p.group = group;
              p.updatedAt = new Date().toISOString();
              updatedCount++;
            }
          }
          await writeJsonFile(PROFILES_FILE, curProfiles);
          return updatedCount;
        });
      } else if (action === 'delete') {
        const deletedIds = [];
        await withFileLock(PROFILES_FILE, async () => {
          const curProfiles = await getProfiles();
          const kept = [];
          for (const p of curProfiles) {
            if (idSet.has(p.id)) {
              if (runningInstances.has(p.id)) await stopProfile(p.id, { waitForExitMs: 3500 });
              latestAuditReports.delete(p.id);
              deletedIds.push(p.id);
              count++;
            } else {
              kept.push(p);
            }
          }
          await writeJsonFile(PROFILES_FILE, kept);
        });
        for (const delId of deletedIds) {
          try {
            await removeDirSafe(resolveProfileDataDir(delId));
          } catch {}
        }
      } else {
        return sendJson(res, 400, { error: `不支持的批量操作：${action}` });
      }
      return sendJson(res, 200, { ok: true, action, count });
    }

    // Profiles list
    if (method === 'GET' && pathname === '/api/profiles') {
      pruneDeadReattachedInstances();
      const profiles = await getProfiles();
      const metricsMap = await collectProcessTreeMetrics();
      const enriched = await Promise.all(
        profiles.map(async (p, index) => {
          const slotNumber = index + 1;
          const inst = runningInstances.get(p.id);
          const cdp = inst ? await fetchCdpInfo(inst.cdpPort) : null;
          const audit = latestAuditReports.get(p.id) || null;
          const metrics = metricsMap.get(p.id) || null;
          const proxyKey = String(p.proxyServer || '').trim();
          return {
            ...p,
            slotNumber,
            windowLabel: buildWindowLabel(p, slotNumber),
            proxyHash: hashProxyKey(proxyKey),
            proxyLatency: getCachedProxyLatency(proxyKey),
            proxyChecking: proxyKey ? proxyLatencyInFlight.has(proxyKey) : false,
            latestAudit: audit ? { summary: audit.summary, receivedAt: audit.receivedAt } : null,
            runtime: inst
              ? {
                  running: true,
                  pid: inst.pid,
                  cdpPort: inst.cdpPort,
                  reattached: Boolean(inst.reattached),
                  resolvedWebrtcIp: inst.resolvedWebrtcIp || '',
                  hasAuthRelay: Boolean(inst.relay),
                  memoryMB: metrics?.memoryMB ?? null,
                  cpuPercent: metrics?.cpuPercent ?? null,
                  processCount: metrics?.processCount ?? null,
                  windowLabel: inst.windowLabel || buildWindowLabel(p, slotNumber),
                  startedAt: inst.startedAt,
                  args: inst.args,
                  logCount: inst.logs.length,
                  cdp,
                }
              : { running: false },
          };
        })
      );
      return sendJson(res, 200, { profiles: enriched });
    }

    // Create profile
    if (method === 'POST' && pathname === '/api/profiles') {
      const body = await readRequestBody(req);
      const created = await withFileLock(PROFILES_FILE, async () => {
        const profiles = await getProfiles();
        const existingIds = new Set(profiles.map((p) => p.id));
        let clean = sanitizeProfile(body);
        if (existingIds.has(clean.id)) {
          clean = { ...clean, id: `prof-${crypto.randomBytes(4).toString('hex')}` };
        }
        profiles.unshift(clean);
        await writeJsonFile(PROFILES_FILE, profiles);
        return clean;
      });
      return sendJson(res, 201, created);
    }

    // Profile-specific routes
    const profileMatch = pathname.match(/^\/api\/profiles\/([^/]+)(?:\/([^/]+))?$/);
    if (profileMatch) {
      let id = '';
      try {
        id = decodeURIComponent(profileMatch[1]);
      } catch {
        return sendJson(res, 400, { error: 'Invalid profile ID encoding' });
      }
      const action = profileMatch[2] || '';
      const profiles = await getProfiles();
      const idx = profiles.findIndex((p) => p.id === id);
      if (idx === -1) return sendJson(res, 404, { error: 'Profile not found' });
      const profile = profiles[idx];
      const slotNumber = idx + 1;

      if (!action && method === 'GET') {
        pruneDeadReattachedInstances();
        const inst = runningInstances.get(id);
        const audit = latestAuditReports.get(id) || null;
        const proxyKey = String(profile.proxyServer || '').trim();
        return sendJson(res, 200, {
          ...profile,
          proxyServer: redactProxyUrl(profile.proxyServer),
          slotNumber,
          windowLabel: buildWindowLabel(profile, slotNumber),
          proxyHash: hashProxyKey(proxyKey),
          proxyLatency: getCachedProxyLatency(proxyKey),
          proxyChecking: proxyKey ? proxyLatencyInFlight.has(proxyKey) : false,
          latestAudit: audit ? { summary: audit.summary, receivedAt: audit.receivedAt } : null,
          hostPlatform: HOST_FP_PLATFORM,
          runtime: inst
            ? {
                running: true,
                pid: inst.pid,
                cdpPort: inst.cdpPort,
                resolvedWebrtcIp: inst.resolvedWebrtcIp || '',
                startedAt: inst.startedAt,
              }
            : { running: false },
        });
      }

      if (!action && method === 'PUT') {
        const body = await readRequestBody(req);
        const updated = await withFileLock(PROFILES_FILE, async () => {
          const curProfiles = await getProfiles();
          const curIdx = curProfiles.findIndex((p) => p.id === id);
          if (curIdx === -1) return null;
          const next = sanitizeProfile(body, curProfiles[curIdx]);
          curProfiles[curIdx] = next;
          await writeJsonFile(PROFILES_FILE, curProfiles);
          return next;
        });
        if (!updated) return sendJson(res, 404, { error: 'Profile not found' });
        return sendJson(res, 200, updated);
      }

      if (!action && method === 'DELETE') {
        if (runningInstances.has(id)) await stopProfile(id, { waitForExitMs: 3500 });
        await withFileLock(PROFILES_FILE, async () => {
          const curProfiles = await getProfiles();
          const curIdx = curProfiles.findIndex((p) => p.id === id);
          if (curIdx !== -1) {
            curProfiles.splice(curIdx, 1);
            await writeJsonFile(PROFILES_FILE, curProfiles);
          }
        });
        latestAuditReports.delete(id);
        if (urlObj.searchParams.get('wipeData') === '1') {
          await removeDirSafe(resolveProfileDataDir(id));
        }
        return sendJson(res, 200, { ok: true });
      }

      if (action === 'clone' && method === 'POST') {
        const cloned = await withFileLock(PROFILES_FILE, async () => {
          const curProfiles = await getProfiles();
          const baseProf = curProfiles.find((p) => p.id === id) || profile;
          const nextColor = PROFILE_PALETTE[curProfiles.length % PROFILE_PALETTE.length];
          const next = sanitizeProfile({
            ...baseProf,
            id: undefined,
            name: `${baseProf.name} (副本)`,
            color: nextColor === baseProf.color ? PROFILE_PALETTE[(curProfiles.length + 1) % PROFILE_PALETTE.length] : nextColor,
            fingerprint: generateSecureSeed(),
          });
          curProfiles.unshift(next);
          await writeJsonFile(PROFILES_FILE, curProfiles);
          return next;
        });
        return sendJson(res, 201, cloned);
      }

      if (action === 'launch' && method === 'POST') {
        const body = await readRequestBody(req);
        const launchUrl = body.startupUrl ? sanitizeStartupUrl(body.startupUrl) : '';
        if (body.startupUrl && !launchUrl) {
          return sendJson(res, 400, { error: '启动地址仅允许 http://、https:// 或 about:blank' });
        }
        const inst = await launchProfile(profile, launchUrl, slotNumber);
        return sendJson(res, 200, {
          ok: true,
          pid: inst.pid,
          cdpPort: inst.cdpPort,
          windowLabel: inst.windowLabel,
          args: inst.args,
        });
      }

      if (action === 'focus' && method === 'POST') {
        const inst = runningInstances.get(id);
        if (!inst) return sendJson(res, 409, { error: '该环境尚未启动' });
        const body = await readRequestBody(req);
        if (body.tabId) {
          await fetch(`http://127.0.0.1:${inst.cdpPort}/json/activate/${encodeURIComponent(body.tabId)}`, {
            signal: AbortSignal.timeout(1500),
          }).catch(() => {});
        }
        const focusRes = await focusProcessByPid(inst.pid);
        return sendJson(res, 200, { ok: true, focused: focusRes.ok, pid: inst.pid });
      }

      if (action === 'open-audit' && method === 'POST') {
        const auditUrl = `http://${HOST}:${PORT}/audit?profileId=${encodeURIComponent(id)}`;
        const inst = runningInstances.get(id);
        if (!inst) {
          const launched = await launchProfile(profile, auditUrl, slotNumber);
          return sendJson(res, 200, {
            ok: true,
            launched: true,
            pid: launched.pid,
            cdpPort: launched.cdpPort,
            url: auditUrl,
          });
        }
        const opened = await openUrlInRunningInstance(inst, auditUrl, '/audit');
        return sendJson(res, 200, { ok: true, launched: false, pid: inst.pid, ...opened });
      }

      if (action === 'open-url' && method === 'POST') {
        const body = await readRequestBody(req);
        const targetUrl = String(body.url || '').trim();
        if (!/^https?:\/\//i.test(targetUrl)) {
          return sendJson(res, 400, { error: '请输入合法的 http:// 或 https:// 地址' });
        }
        const inst = runningInstances.get(id);
        if (!inst) {
          const launched = await launchProfile(profile, targetUrl, slotNumber);
          return sendJson(res, 200, { ok: true, launched: true, pid: launched.pid, url: targetUrl });
        }
        const opened = await openUrlInRunningInstance(inst, targetUrl);
        return sendJson(res, 200, { ok: true, launched: false, pid: inst.pid, ...opened });
      }

      if (action === 'stop' && method === 'POST') {
        const stopped = await stopProfile(id);
        return sendJson(res, 200, { ok: stopped });
      }

      if (action === 'logs' && method === 'GET') {
        const inst = runningInstances.get(id);
        return sendJson(res, 200, {
          running: Boolean(inst),
          logs: inst ? inst.logs : [],
          args: inst ? inst.args : buildLaunchArgs(profile, 19222, '', slotNumber),
        });
      }

      if (action === 'wipe-data' && method === 'POST') {
        if (runningInstances.has(id)) {
          return sendJson(res, 409, { error: '请先停止运行中的浏览器实例再清理目录' });
        }
        await removeDirSafe(resolveProfileDataDir(id));
        return sendJson(res, 200, { ok: true });
      }

      if (action === 'preview-cmd' && method === 'GET') {
        const settings = await getSettings();
        const binary = await detectBinary(settings.binaryPath);
        const args = buildLaunchArgs(profile, settings.baseCdpPort || 19222, '', slotNumber);
        // Single-quoted literal escaping prevents PowerShell $(...)/$env and POSIX $(...)/`...` expansion
        const psQuote = (a) => (/^[a-zA-Z0-9_./:=,\\-]+$/.test(a) ? a : `'${a.replace(/'/g, "''")}'`);
        const shQuote = (a) => (/^[a-zA-Z0-9_./:=,-]+$/.test(a) ? a : `'${a.replace(/'/g, "'\\''")}'`);
        const escaped = IS_WIN
          ? [`& '${binary.path.replace(/'/g, "''")}'`, ...args.map(psQuote)].join(' `\n  ')
          : [binary.path, ...args].map(shQuote).join(' \\\n  ');
        return sendJson(res, 200, { command: escaped, args });
      }
    }

    // Frontend pages
    if (method === 'GET' && (pathname === '/' || pathname === '/index.html')) {
      return serveStatic(res, 'index.html');
    }
    if (method === 'GET' && (pathname === '/audit' || pathname === '/audit.html')) {
      return serveStatic(res, 'audit.html');
    }
    if (method === 'GET') {
      return serveStatic(res, pathname.replace(/^\//, ''));
    }

    sendJson(res, 404, { error: 'Not Found' });
  } catch (err) {
    const safeMsg = redactProxyUrl(err?.message || 'Internal Server Error');
    console.error('[API Error]', safeMsg);
    sendJson(res, 500, { error: safeMsg });
  }
});

await ensureDirs();
await reattachRunningInstances();

// Periodic liveness check for reattached processes so closed windows update UI promptly
setInterval(() => {
  pruneDeadReattachedInstances();
}, 5000).unref();

// Periodic SSE heartbeat to keep connections fresh and prune broken sockets
setInterval(() => {
  for (const res of [...sseClients]) {
    if (res.writableEnded || res.destroyed) {
      sseClients.delete(res);
      continue;
    }
    try {
      res.write(': ping\n\n');
    } catch {
      sseClients.delete(res);
    }
  }
}, 25000).unref();

server.listen(PORT, HOST, () => {
  console.log(`Fingerprint Chromium Studio WebUI listening on http://${HOST}:${PORT}`);
  console.log(`Self-Audit Lab available at http://${HOST}:${PORT}/audit`);
  if (runningInstances.size > 0) {
    console.log(`Reattached ${runningInstances.size} running Chromium instance(s)`);
  }
});

function shutdown() {
  // Keep detached user browser windows running across WebUI restarts; only close local auth relays, SSE & HTTP server
  for (const [, inst] of runningInstances) {
    try { inst.relay?.close(); } catch {}
  }
  for (const res of [...sseClients]) {
    try { res.end(); } catch {}
  }
  sseClients.clear();
  try { server.closeAllConnections?.(); } catch {}
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1500).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
