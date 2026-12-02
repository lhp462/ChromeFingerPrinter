/* ==========================================================================
   Fingerprint Chromium Studio — Frontend Controller
   ========================================================================== */

const state = {
  system: null,
  profiles: [],
  navMode: 'ALL', // 'ALL' | 'RUNNING' | 'GROUP:<name>'
  search: '',
  viewMode: localStorage.getItem('fp_view_mode') || 'cards',
  selectedIds: new Set(),
  lastProbe: null,
  activeLogProfileId: null,
  openMenuProfileId: null,
  drawerTab: 'basic',
  latencyByHash: new Map(),
  checkingHashes: new Set(),
  latencyRefreshSec: (() => {
    const saved = Number(localStorage.getItem('fp_latency_refresh_sec'));
    return Number.isFinite(saved) && saved >= 0 ? saved : 600;
  })(),
  latencyTimerId: null,
  latencyBatchCount: 0,
  manualBatchChecking: false,
  lastLatencyBatchAt: 0,
  isOffline: typeof navigator !== 'undefined' ? !navigator.onLine : false,
  didInitialLatencyProbe: false,
  loadAllSeq: 0,
  sseRefreshTimer: null,
};

const PLATFORM_VERSIONS = {
  macos: ['27.0.0', '26.4.1', '26.3.0', '26.0.0', '15.7.2', '15.6.0', '15.5.0'],
  windows: ['19.0.0', '15.0.0', '10.0.0'],
  linux: ['6.14.0', '6.8.0'],
};

const PROFILE_PALETTE = [
  '#3b82f6', '#10b981', '#f59e0b', '#8b5cf6',
  '#ec4899', '#06b6d4', '#ef4444', '#84cc16',
];

const PRESETS = {
  'macos-m3': {
    label: 'macOS M3 Pro',
    platform: 'macos', platformVersion: '27.0.0', brand: 'Chrome',
    hardwareConcurrency: 12, screenWidth: 1512, screenHeight: 982, deviceScaleFactor: 2,
    maxTouchPoints: 0,
    timezone: 'Asia/Shanghai', lang: 'zh-CN', acceptLang: 'zh-CN,zh,en-US,en',
  },
  'macos-m4': {
    label: 'macOS M4 · 美西',
    platform: 'macos', platformVersion: '26.4.1', brand: 'Chrome',
    hardwareConcurrency: 10, screenWidth: 1728, screenHeight: 1117, deviceScaleFactor: 2,
    maxTouchPoints: 0,
    timezone: 'America/Los_Angeles', lang: 'en-US', acceptLang: 'en-US,en',
  },
  'win11-chrome': {
    label: 'Windows 11 · Chrome',
    platform: 'windows', platformVersion: '19.0.0', brand: 'Chrome',
    hardwareConcurrency: 8, screenWidth: 1920, screenHeight: 1080, deviceScaleFactor: 1,
    maxTouchPoints: 0,
    timezone: 'America/New_York', lang: 'en-US', acceptLang: 'en-US,en',
  },
  'win11-edge': {
    label: 'Windows 11 · Edge',
    platform: 'windows', platformVersion: '19.0.0', brand: 'Edge',
    hardwareConcurrency: 12, screenWidth: 2560, screenHeight: 1440, deviceScaleFactor: 1.25,
    maxTouchPoints: 0,
    timezone: 'Europe/London', lang: 'en-GB', acceptLang: 'en-GB,en',
  },
  'win11-touch': {
    label: 'Windows 11 触屏笔记本 (Touch + Touchpad)',
    platform: 'windows', platformVersion: '19.0.0', brand: 'Chrome',
    hardwareConcurrency: 12, screenWidth: 1920, screenHeight: 1080, deviceScaleFactor: 1.25,
    maxTouchPoints: 10,
    timezone: 'Asia/Shanghai', lang: 'zh-CN', acceptLang: 'zh-CN,zh,en-US,en',
  },
  'linux-chrome': {
    label: 'Linux · Chrome',
    platform: 'linux', platformVersion: '6.14.0', brand: 'Chrome',
    hardwareConcurrency: 8, screenWidth: 1920, screenHeight: 1080, deviceScaleFactor: 1,
    maxTouchPoints: 0,
    timezone: 'UTC', lang: 'en-US', acceptLang: 'en-US,en',
  },
};

const SVG_ICONS = {
  sun: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2m-7.07-14.07 1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>',
  moon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>',
  folder: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>',
  dots: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="5" cy="12" r="1.3" fill="currentColor"/><circle cx="12" cy="12" r="1.3" fill="currentColor"/><circle cx="19" cy="12" r="1.3" fill="currentColor"/></svg>',
  play: '<svg viewBox="0 0 24 24" fill="currentColor"><polygon points="6 4 20 12 6 20 6 4"/></svg>',
  stop: '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>',
  shield: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/></svg>',
  focus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/></svg>',
  terminal: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="4 17 10 11 4 5"/><line x1="12" y1="19" x2="20" y2="19"/></svg>',
  copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
  broom: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="m19 6-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/></svg>',
  trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>',
};

function $(sel) { return document.querySelector(sel); }
function $$(sel) { return Array.from(document.querySelectorAll(sel)); }

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

function safeColor(c) {
  return /^#[0-9a-fA-F]{6}$/.test(String(c || '')) ? c : '#3b82f6';
}

function safeLatencyGrade(g, ms) {
  if (g === 'fast' || g === 'medium' || g === 'slow') return g;
  return ms < 150 ? 'fast' : ms <= 450 ? 'medium' : 'slow';
}

function redactProxyClient(raw) {
  const str = String(raw || '').trim();
  if (!str) return '';
  return str.replace(/((?:[a-zA-Z][a-zA-Z0-9+.-]*:\/\/)|(?:^|[\s：]))([^/\s]+)@([^\s/]+)/g, '$1***@$3');
}

function randomSeed() {
  const buf = new Uint32Array(2);
  crypto.getRandomValues(buf);
  return String((BigInt(buf[0]) << 16n) ^ BigInt(buf[1]));
}

function toast(msg, kind = 'ok') {
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  const dot = document.createElement('span');
  dot.className = `status-dot ${kind === 'err' ? 'err' : 'ok'}`;
  const text = document.createElement('span');
  text.textContent = msg;
  el.appendChild(dot);
  el.appendChild(text);
  $('#toastContainer').appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transform = 'translateY(4px)';
    el.style.transition = 'opacity 0.16s ease, transform 0.16s ease';
    setTimeout(() => el.remove(), 170);
  }, 3200);
}

async function api(url, opts = {}) {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json' },
    ...opts,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

/* ==========================================================================
   Theme Switcher (Dark / Light)
   ========================================================================== */
function applyTheme(theme) {
  const resolved = theme === 'light' ? 'light' : 'dark';
  document.documentElement.dataset.theme = resolved;
  localStorage.setItem('fp_theme', resolved);
  const btn = $('#btnThemeToggle');
  if (btn) {
    btn.innerHTML = `${resolved === 'dark' ? SVG_ICONS.sun : SVG_ICONS.moon}<span id="themeToggleLabel">${resolved === 'dark' ? '浅色模式' : '深色模式'}</span>`;
  }
}

/* ==========================================================================
   Custom In-App Dialog (replaces alert / confirm / prompt)
   ========================================================================== */
let activeDialogCleanup = null;

function openDialog({
  title = '提示',
  message = '',
  mode = 'alert', // 'alert' | 'confirm' | 'prompt'
  okText = '确定',
  cancelText = '取消',
  danger = false,
  defaultValue = '',
  placeholder = '',
  returnChoice = false,
}) {
  if (activeDialogCleanup) activeDialogCleanup('dismiss');

  const backdrop = $('#uiDialogBackdrop');
  const titleEl = $('#uiDialogTitle');
  const msgEl = $('#uiDialogMessage');
  const inputEl = $('#uiDialogInput');
  const okBtn = $('#uiDialogOk');
  const cancelBtn = $('#uiDialogCancel');
  const closeBtn = $('#uiDialogClose');

  titleEl.textContent = title;
  msgEl.textContent = message;
  okBtn.textContent = okText;
  okBtn.className = `btn ${danger ? 'btn-danger' : 'btn-primary'}`;
  cancelBtn.textContent = cancelText;
  cancelBtn.classList.toggle('hidden', mode === 'alert');

  if (mode === 'prompt') {
    inputEl.classList.remove('hidden');
    inputEl.value = defaultValue;
    inputEl.placeholder = placeholder;
  } else {
    inputEl.classList.add('hidden');
    inputEl.value = '';
  }

  backdrop.classList.remove('hidden');

  return new Promise((resolve) => {
    const finish = (outcome) => {
      backdrop.classList.add('hidden');
      okBtn.removeEventListener('click', onOk);
      cancelBtn.removeEventListener('click', onCancel);
      closeBtn.removeEventListener('click', onDismiss);
      backdrop.removeEventListener('click', onBackdrop);
      inputEl.removeEventListener('keydown', onInputKey);
      activeDialogCleanup = null;

      if (mode === 'prompt') {
        resolve(outcome === 'ok' ? inputEl.value : null);
      } else if (returnChoice) {
        resolve(outcome); // 'ok' | 'cancel' | 'dismiss'
      } else {
        resolve(outcome === 'ok');
      }
    };

    const onOk = () => finish('ok');
    const onCancel = () => finish('cancel');
    const onDismiss = () => finish('dismiss');
    const onBackdrop = (e) => { if (e.target === backdrop) finish('dismiss'); };
    const onInputKey = (e) => {
      if (e.key === 'Enter') { e.preventDefault(); finish('ok'); }
    };

    okBtn.addEventListener('click', onOk);
    cancelBtn.addEventListener('click', onCancel);
    closeBtn.addEventListener('click', onDismiss);
    backdrop.addEventListener('click', onBackdrop);
    inputEl.addEventListener('keydown', onInputKey);
    activeDialogCleanup = finish;

    requestAnimationFrame(() => {
      if (mode === 'prompt') {
        inputEl.focus();
        inputEl.select();
      } else {
        okBtn.focus();
      }
    });
  });
}

function uiAlert(title, message, okText = '知道了') {
  return openDialog({ title, message, mode: 'alert', okText });
}

function uiConfirm(title, message, opts = {}) {
  return openDialog({ title, message, mode: 'confirm', ...opts });
}

function uiPrompt(title, message, opts = {}) {
  return openDialog({ title, message, mode: 'prompt', ...opts });
}

/* ==========================================================================
   Fingerprint Consistency Linter
   ========================================================================== */
function lintProfile(p) {
  const warns = [];
  if (p.brand === 'Chromium') {
    warns.push('品牌设为 Chromium 易被风控识别为非主流/自动化浏览器，建议改为 Chrome 或 Edge。');
  }
  if (p.platform === 'windows' && Number(p.deviceScaleFactor) >= 2) {
    warns.push('Windows 桌面端 DPR=2 较少见，建议设为 1 或 1.25。');
  }
  if (p.platform === 'macos' && Number(p.screenWidth) > 0 && Number(p.deviceScaleFactor) === 1) {
    warns.push('Apple Silicon Mac 内置屏通常为 Retina (DPR=2)，若非外接低分屏建议设为 2。');
  }
  if (p.timezone && p.timezone.startsWith('America/') && p.lang && p.lang.startsWith('zh')) {
    warns.push('时区为美洲但界面语言为中文，跨区场景下建议保持时区与语言一致。');
  }
  if (p.platform === 'macos' && Number(p.maxTouchPoints) > 0) {
    warns.push('macOS 设备不存在触控屏，建议将触控点数设为「自动」或「0 点」。');
  }
  if ((Number(p.screenWidth) > 0 && Number(p.screenHeight) === 0) ||
      (Number(p.screenHeight) > 0 && Number(p.screenWidth) === 0)) {
    warns.push('自定义屏幕分辨率需要同时填写宽度与高度。');
  }
  return warns;
}

/* ==========================================================================
   Filtering, Sidebar, Header & Running Dock Rendering
   ========================================================================== */
function getGroupCounts() {
  const map = new Map();
  for (const p of state.profiles) {
    const g = p.group || '默认分组';
    map.set(g, (map.get(g) || 0) + 1);
  }
  return map;
}

function getFilteredProfiles() {
  const q = state.search.trim().toLowerCase();
  return state.profiles.filter((p) => {
    if (state.navMode === 'RUNNING' && !p.runtime?.running) return false;
    if (state.navMode.startsWith('GROUP:')) {
      const targetGroup = state.navMode.slice(6);
      if ((p.group || '默认分组') !== targetGroup) return false;
    }
    if (!q) return true;
    return [p.name, p.group, p.notes, p.fingerprint, p.platform, p.brand, p.proxyServer, p.timezone, `#${p.slotNumber}`]
      .join(' ').toLowerCase().includes(q);
  });
}

function renderSystem() {
  const sys = state.system;
  if (!sys) return;
  const host = sys.host || {};
  const bin = sys.binary || {};
  const running = state.profiles.filter((p) => p.runtime?.running);
  const totalMemMB = running.reduce((acc, p) => acc + (Number(p.runtime.memoryMB) || 0), 0);

  const dot = $('#sidebarKernelDot');
  const ver = $('#sidebarKernelVer');
  const sub = $('#kernelPathSub');
  const isWinHost = host.platform === 'win32';
  const isMacHost = host.platform === 'darwin';
  const defaultArch = host.arch || (isWinHost ? 'x64' : 'arm64');

  const kbdHint = $('#searchShortcutHint');
  if (kbdHint) kbdHint.textContent = isMacHost ? '⌘K' : 'Ctrl+K';

  const binLabel = $('#binaryPathLabel');
  const binInput = $('#settingsForm [name="binaryPath"]');
  if (binLabel) {
    binLabel.textContent = isWinHost
      ? `Chromium 可执行文件路径（留空优先使用本地自编译 ${defaultArch} chrome.exe）`
      : isMacHost
        ? `Chromium 可执行文件路径（留空优先使用本地自编译 ${defaultArch} 版本）`
        : 'Chromium 可执行文件路径（留空优先使用本地自编译版本）';
  }
  if (binInput) {
    binInput.placeholder = isWinHost
      ? '自动检测 windows-build\\...\\chrome.exe 或系统安装路径'
      : isMacHost
        ? '自动检测本地自编译 Chromium.app'
        : '自动检测本地自编译 chrome';
  }

  if (bin.found) {
    dot.className = 'status-dot ok';
    ver.textContent = `Chromium 148 · ${bin.arch || defaultArch}`;
    sub.textContent = bin.isLocalBuild ? '本地自编译优化内核就绪' : `系统内核就绪 (${bin.arch || 'local'})`;
    sub.title = bin.path || '';
  } else if (sys.buildStatus?.active) {
    dot.className = 'status-dot warn pulse';
    ver.textContent = '源码编译进行中...';
    sub.textContent = `正在本地构建 Chromium 148 ${defaultArch}`;
    sub.title = '';
  } else {
    dot.className = 'status-dot err';
    ver.textContent = '未检测到内核';
    sub.textContent = '请在「内核与全局设置」中检查路径';
    sub.title = '';
  }

  const cpuShort = (host.cpuModel || host.platform || 'Host').replace(/^Apple\s+/i, 'Apple ').trim();
  $('#hostCpuLabel').textContent = `${cpuShort} · ${host.totalMemGB || '?'}GB`;
  $('#hostMemUsage').textContent = totalMemMB > 0
    ? (totalMemMB >= 1024 ? `${(totalMemMB / 1024).toFixed(2)} GB` : `${totalMemMB} MB`)
    : '空闲';

  const totalHostMB = (Number(host.totalMemGB) || 16) * 1024;
  const pct = totalMemMB > 0 ? Math.min(100, Math.max(4, Math.round((totalMemMB / totalHostMB) * 100))) : 0;
  $('#ramMeterFill').style.width = `${pct}%`;
}

function renderSidebarNav() {
  const runningCount = state.profiles.filter((p) => p.runtime?.running).length;
  $('#navCountAll').textContent = String(state.profiles.length);
  $('#navCountRun').textContent = String(runningCount);

  const groupCounts = getGroupCounts();
  if (state.navMode.startsWith('GROUP:') && !groupCounts.has(state.navMode.slice(6))) {
    state.navMode = 'ALL';
  }

  $$('#primaryNav .nav-item').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.nav === state.navMode);
  });

  const groupListEl = $('#groupNavList');
  if (!groupCounts.size) {
    groupListEl.innerHTML = '<div style="padding:4px 10px;font-size:12px;color:var(--text-muted);">暂无分组</div>';
  } else {
    groupListEl.innerHTML = [...groupCounts.entries()].map(([name, count]) => {
      const navVal = `GROUP:${name}`;
      const active = state.navMode === navVal ? 'active' : '';
      return `
        <button class="nav-item ${active}" data-nav="${escapeHtml(navVal)}">
          <span class="nav-item-left">${SVG_ICONS.folder}<span>${escapeHtml(name)}</span></span>
          <span class="nav-count">${count}</span>
        </button>
      `;
    }).join('');
  }
}

function renderTopbarHeading(filteredCount) {
  const runningCount = state.profiles.filter((p) => p.runtime?.running).length;
  let title = '全部环境';
  if (state.navMode === 'RUNNING') title = '运行中实例';
  else if (state.navMode.startsWith('GROUP:')) title = state.navMode.slice(6);

  $('#viewHeading').textContent = title;
  const subParts = [];
  if (state.search.trim()) {
    subParts.push(`搜索匹配 ${filteredCount} 个`);
  } else {
    subParts.push(`共 ${filteredCount} 个环境`);
  }
  if (runningCount > 0) subParts.push(`${runningCount} 个运行中`);
  $('#viewSubtext').textContent = subParts.join(' · ');

  $$('#viewSegmented button').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.view === state.viewMode);
  });
}

function renderBatchBar(filteredList) {
  const bar = $('#batchBar');
  const validIds = new Set(state.profiles.map((p) => p.id));
  for (const id of [...state.selectedIds]) {
    if (!validIds.has(id)) state.selectedIds.delete(id);
  }
  const count = state.selectedIds.size;
  bar.classList.toggle('hidden', count === 0);
  $('#batchCountText').textContent = `已选 ${count} 个`;
  const chkAll = $('#chkSelectAll');
  if (chkAll) {
    chkAll.checked = filteredList.length > 0 && filteredList.every((p) => state.selectedIds.has(p.id));
  }
}

function renderRunningDock() {
  const dock = $('#runningDock');
  const running = state.profiles.filter((p) => p.runtime?.running);
  if (!running.length) {
    dock.classList.add('hidden');
    dock.innerHTML = '';
    return;
  }
  const totalMem = running.reduce((acc, p) => acc + (Number(p.runtime.memoryMB) || 0), 0);
  const memLabel = totalMem > 0
    ? (totalMem >= 1024 ? `${(totalMem / 1024).toFixed(2)} GB` : `${totalMem} MB`)
    : '采集中';

  dock.classList.remove('hidden');
  dock.innerHTML = `
    <div class="dock-header">
      <div class="dock-title">
        <span class="status-dot ok pulse"></span>
        <span>运行中窗口 (${running.length})</span>
        <span class="dock-metrics">· 进程树总内存 ${memLabel}</span>
      </div>
      <div class="dock-ops">
        <button class="btn btn-secondary btn-xs" data-dock="tile">一键平铺窗口</button>
        <button class="btn btn-secondary btn-xs" data-dock="open-url-all">批量打开网址</button>
        <button class="btn btn-danger btn-xs" data-dock="stop-all">全部停止</button>
      </div>
    </div>
    <div class="dock-pills">
      ${running.map((p) => {
        const color = safeColor(p.color);
        const memText = p.runtime.memoryMB != null ? `${Number(p.runtime.memoryMB) || 0}MB` : '';
        const cpuText = p.runtime.cpuPercent != null ? `${Number(p.runtime.cpuPercent) || 0}%` : '';
        return `
          <div class="dock-pill" style="border-left: 3px solid ${color}">
            <span class="slot-tag" style="background:${color};height:20px;min-width:24px;font-size:10.5px;">#${Number(p.slotNumber) || '?'}</span>
            <span class="dock-pill-name" title="${escapeHtml(p.name)}">${escapeHtml(p.name)}</span>
            <span class="mono" style="font-size:11px;color:var(--text-muted);">:${Number(p.runtime.cdpPort) || 0}${memText ? ` · ${memText}` : ''}${cpuText ? ` · ${cpuText}` : ''}</span>
            ${renderLatencyChipHtml(p, { compact: true })}
            <button class="btn btn-primary btn-xs" data-act="focus" data-id="${escapeHtml(p.id)}">聚焦</button>
            <button class="btn btn-secondary btn-xs" data-act="open-audit" data-id="${escapeHtml(p.id)}">自检</button>
            <button class="btn btn-danger btn-xs" data-act="stop" data-id="${escapeHtml(p.id)}">停止</button>
          </div>
        `;
      }).join('')}
    </div>
  `;
}

function formatPlatformLabel(p) {
  const osMap = { macos: 'macOS', windows: 'Windows', linux: 'Linux' };
  const osName = osMap[p.platform] || p.platform || 'macOS';
  return `${osName} ${p.platformVersion || 'auto'} · ${p.brand || 'Chrome'}`;
}

function formatProxyAndLeak(p) {
  const proxy = p.proxyServer ? redactProxyClient(p.proxyServer) : '直连';
  const leak = p.webrtcMode === 'spoof_public_ip'
    ? 'WebRTC伪装'
    : p.webrtcMode === 'default'
      ? 'WebRTC默认'
      : '零泄露保护';
  return `${proxy} · ${leak}`;
}

/* ==========================================================================
   Proxy Latency Monitoring, Surgical DOM Patching & Edge-Case Safe Scheduler
   ========================================================================== */
function hasAnyProxyProfiles() {
  return state.profiles.some((p) => Boolean(String(p.proxyServer || '').trim()));
}

function getProfileLatency(p) {
  if (!String(p?.proxyServer || '').trim()) {
    return { ok: false, status: 'direct', latencyMs: null, checkedAt: null, proxyHash: '' };
  }
  const hash = p.proxyHash || '';
  if (hash && state.latencyByHash.has(hash)) {
    return state.latencyByHash.get(hash);
  }
  return p.proxyLatency || null;
}

function isLatencyStale(lat) {
  if (!lat?.checkedAt) return false;
  const ts = Date.parse(lat.checkedAt);
  if (!Number.isFinite(ts)) return false;
  const thresholdMs = Math.max(90_000, (state.latencyRefreshSec || 600) * 2500);
  return Date.now() - ts > thresholdMs;
}

function formatIntervalShort(sec) {
  if (sec <= 0) return '关闭自动';
  return sec % 60 === 0 ? `每 ${sec / 60}m` : `每 ${sec}s`;
}

function formatIntervalLong(sec) {
  if (sec <= 0) return '已关闭';
  return sec % 60 === 0 ? `每 ${sec / 60} 分钟` : `每 ${sec} 秒`;
}

function formatRelativeTime(iso) {
  if (!iso) return '未知';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '未知';
  const sec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (sec < 5) return '刚刚';
  if (sec < 60) return `${sec} 秒前`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min} 分钟前`;
  return `${Math.floor(min / 60)} 小时前`;
}

function formatClockTime(iso) {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleTimeString('zh-CN', { hour12: false });
}

function renderLatencyChipHtml(p, { compact = false } = {}) {
  const hasProxy = Boolean(String(p.proxyServer || '').trim());
  const hash = p.proxyHash || '';
  const slotAttr = `data-latency-slot="${escapeHtml(p.id)}" data-proxy-hash="${escapeHtml(hash)}" data-latency-compact="${compact ? '1' : '0'}"`;

  if (!hasProxy) {
    if (compact) return '';
    return `<span class="latency-chip direct" ${slotAttr} title="未配置代理，当前直连网络">直连</span>`;
  }

  if (hash && state.checkingHashes.has(hash)) {
    return `<button type="button" class="latency-chip checking" data-act="check-latency" data-id="${escapeHtml(p.id)}" ${slotAttr} title="正在通过代理进行端到端测速..."><span class="latency-dot"></span>${compact ? '...' : '测速中'}</button>`;
  }

  const lat = getProfileLatency(p);
  if (lat?.ok && typeof lat.latencyMs === 'number') {
    const ms = Math.round(lat.latencyMs);
    const grade = safeLatencyGrade(lat.grade, ms);
    const gradeLabel = grade === 'fast' ? '极快' : grade === 'medium' ? '良好' : '偏慢';
    const stale = isLatencyStale(lat);
    const tip = [
      `代理端到端延迟：${ms} ms（${gradeLabel}）`,
      `测速目标：${lat.endpoint || '204'}${lat.scheme ? ` · ${lat.scheme.toUpperCase()}` : ''}`,
      `检测时间：${formatClockTime(lat.checkedAt)}（${formatRelativeTime(lat.checkedAt)}）${stale ? ' · 已过期' : ''}`,
      '点击立即重新测速',
    ].join('\n');
    return `<button type="button" class="latency-chip ${grade}${stale ? ' stale' : ''}" data-act="check-latency" data-id="${escapeHtml(p.id)}" ${slotAttr} title="${escapeHtml(tip)}"><span class="latency-dot"></span>${ms}ms</button>`;
  }

  if (lat && lat.status && lat.status !== 'direct') {
    const stale = isLatencyStale(lat);
    const label = lat.errorLabel || (lat.status === 'invalid' ? '格式无效' : '不可用');
    const tip = [
      `代理测速失败：${lat.error || label}`,
      `检测时间：${formatClockTime(lat.checkedAt)}（${formatRelativeTime(lat.checkedAt)}）${stale ? ' · 已过期' : ''}`,
      '点击立即重试',
    ].join('\n');
    return `<button type="button" class="latency-chip error${stale ? ' stale' : ''}" data-act="check-latency" data-id="${escapeHtml(p.id)}" ${slotAttr} title="${escapeHtml(tip)}"><span class="latency-dot"></span>${escapeHtml(label)}</button>`;
  }

  return `<button type="button" class="latency-chip idle" data-act="check-latency" data-id="${escapeHtml(p.id)}" ${slotAttr} title="尚未测速 · 点击立即测试该代理延迟"><span class="latency-dot"></span>${compact ? '—' : '待测速'}</button>`;
}

function patchLatencySlotsByPredicate(matchFn) {
  const byId = new Map(state.profiles.map((p) => [p.id, p]));
  $$('[data-latency-slot]').forEach((el) => {
    const id = el.dataset.latencySlot;
    const p = byId.get(id);
    if (!p || !matchFn(p)) return;
    const compact = el.dataset.latencyCompact === '1';
    const html = renderLatencyChipHtml(p, { compact });
    if (!html) {
      el.remove();
      return;
    }
    const tpl = document.createElement('template');
    tpl.innerHTML = html.trim();
    const nextEl = tpl.content.firstElementChild;
    if (nextEl) el.replaceWith(nextEl);
  });
  renderLatencyControlBar();
}

function renderLatencyControlBar() {
  const btn = $('#btnCheckLatency');
  const txt = $('#latencyBtnText');
  const sel = $('#latencyIntervalSelect');
  if (!btn || !txt || !sel) return;

  // Keep interval select in sync (support custom values saved via settings modal)
  const secStr = String(state.latencyRefreshSec);
  if (!Array.from(sel.options).some((o) => o.value === secStr)) {
    const opt = document.createElement('option');
    opt.value = secStr;
    opt.textContent = formatIntervalShort(state.latencyRefreshSec);
    sel.insertBefore(opt, sel.lastElementChild);
  }
  sel.value = secStr;

  const uniqueHashes = new Map();
  for (const p of state.profiles) {
    if (String(p.proxyServer || '').trim() && p.proxyHash) {
      uniqueHashes.set(p.proxyHash, getProfileLatency(p));
    }
  }
  const totalProxies = uniqueHashes.size;
  const checkingCount = [...uniqueHashes.keys()].filter((h) => state.checkingHashes.has(h)).length;

  if (state.isOffline) {
    btn.disabled = true;
    btn.classList.remove('spinning');
    txt.textContent = '网络离线';
    btn.title = '当前设备离线，网络恢复后将自动测速';
    return;
  }

  if (totalProxies === 0) {
    btn.disabled = true;
    btn.classList.remove('spinning');
    txt.textContent = '无代理';
    btn.title = '当前没有任何环境配置代理服务器';
    return;
  }

  // Only show spinning / "测速中" when explicitly triggered by manual user click
  if (state.manualBatchChecking || checkingCount > 0) {
    btn.disabled = state.manualBatchChecking;
    btn.classList.add('spinning');
    txt.textContent = checkingCount > 0 ? `测速中 (${checkingCount})` : '测速中...';
    btn.title = '正在手动检测代理延迟...';
    return;
  }

  btn.disabled = false;
  btn.classList.remove('spinning');

  let okCount = 0;
  let errCount = 0;
  let latencySum = 0;
  let latestTs = 0;
  for (const lat of uniqueHashes.values()) {
    if (lat?.ok && typeof lat.latencyMs === 'number') {
      okCount++;
      latencySum += lat.latencyMs;
    } else if (lat && lat.status && lat.status !== 'direct') {
      errCount++;
    }
    if (lat?.checkedAt) {
      const ts = Date.parse(lat.checkedAt);
      if (Number.isFinite(ts) && ts > latestTs) latestTs = ts;
    }
  }

  if (okCount + errCount > 0) {
    const avg = okCount > 0 ? Math.round(latencySum / okCount) : null;
    txt.textContent = avg !== null ? `延迟 ${avg}ms` : `异常 ${errCount}/${totalProxies}`;
    const autoText = state.latencyRefreshSec > 0 ? `${formatIntervalLong(state.latencyRefreshSec)}静默刷新` : '自动刷新已关闭';
    const lastStr = latestTs ? `${formatClockTime(new Date(latestTs).toISOString())}（${formatRelativeTime(new Date(latestTs).toISOString())}）` : '-';
    btn.title = `唯一代理节点：${okCount}/${totalProxies} 在线${errCount ? `，${errCount} 个异常` : ''}${avg !== null ? ` · 平均 ${avg}ms` : ''}\n最近刷新：${lastStr} · ${autoText}\n点击立即手动测速`;
  } else {
    txt.textContent = '代理测速';
    btn.title = `点击立即测试全部 ${totalProxies} 个代理节点延迟`;
  }
}

function clearLatencyTimer() {
  if (state.latencyTimerId !== null) {
    clearTimeout(state.latencyTimerId);
    state.latencyTimerId = null;
  }
}

function scheduleNextLatencyRefresh(overrideDelayMs = null) {
  clearLatencyTimer();
  if (state.latencyRefreshSec <= 0 || document.hidden || state.isOffline || !hasAnyProxyProfiles()) {
    return;
  }
  const delayMs = overrideDelayMs !== null
    ? Math.max(250, overrideDelayMs)
    : state.latencyRefreshSec * 1000;
  state.latencyTimerId = setTimeout(async () => {
    state.latencyTimerId = null;
    if (document.hidden || state.isOffline || state.latencyRefreshSec <= 0 || !hasAnyProxyProfiles()) {
      return;
    }
    await checkAllProxyLatencies({ force: false, silent: true });
    scheduleNextLatencyRefresh();
  }, delayMs);
}

function mergeLatencyResult(proxyHash, result) {
  if (!proxyHash || !result || result.proxyHash !== proxyHash) return false;
  const prev = state.latencyByHash.get(proxyHash);
  const prevTs = prev?.checkedAt ? Date.parse(prev.checkedAt) : 0;
  const nextTs = result.checkedAt ? Date.parse(result.checkedAt) : Date.now();
  if (prev && Number.isFinite(prevTs) && Number.isFinite(nextTs) && nextTs < prevTs) {
    return false;
  }
  state.latencyByHash.set(proxyHash, result);
  return true;
}

async function checkAllProxyLatencies({ force = false, silent = false, showProgress = !silent } = {}) {
  if (state.isOffline) {
    if (!silent) toast('当前网络离线，无法测速', 'err');
    renderLatencyControlBar();
    return;
  }
  const proxyProfiles = state.profiles.filter((p) => Boolean(String(p.proxyServer || '').trim()) && p.proxyHash);
  if (!proxyProfiles.length) {
    if (!silent) toast('当前没有配置代理的环境');
    renderLatencyControlBar();
    return;
  }
  if (state.latencyBatchCount > 0 && !showProgress) {
    return;
  }
  if (state.manualBatchChecking && showProgress) {
    return;
  }

  const targetHashes = [...new Set(proxyProfiles.map((p) => p.proxyHash))];
  const minFreshMs = force ? 0 : Math.min(30_000, Math.max(5000, Math.floor((state.latencyRefreshSec || 600) * 100)));

  state.latencyBatchCount++;
  if (showProgress) {
    state.manualBatchChecking = true;
    for (const h of targetHashes) {
      state.checkingHashes.add(h);
    }
    patchLatencySlotsByPredicate((p) => Boolean(p.proxyHash && state.checkingHashes.has(p.proxyHash)));
  }

  try {
    const res = await api('/api/proxy/latency/check', {
      method: 'POST',
      body: JSON.stringify({ force, minFreshMs }),
    });
    const map = res.results || {};
    let okCount = 0;
    let errCount = 0;
    let sumMs = 0;
    const countedHashes = new Set();

    for (const p of state.profiles) {
      const r = map[p.id];
      if (r && p.proxyHash && r.proxyHash === p.proxyHash) {
        mergeLatencyResult(p.proxyHash, r);
        if (!countedHashes.has(p.proxyHash)) {
          countedHashes.add(p.proxyHash);
          if (r.ok && typeof r.latencyMs === 'number') {
            okCount++;
            sumMs += r.latencyMs;
          } else if (r.status !== 'direct') {
            errCount++;
          }
        }
      }
    }
    state.lastLatencyBatchAt = Date.now();
    if (!silent) {
      const total = okCount + errCount;
      if (total > 0) {
        const avg = okCount > 0 ? `，平均 ${Math.round(sumMs / okCount)}ms` : '';
        toast(
          `代理测速完成：${okCount}/${total} 在线${avg}${errCount ? `，${errCount} 个异常` : ''}`,
          errCount === total ? 'err' : 'ok'
        );
      }
    }
  } catch (err) {
    if (!silent) toast(`代理测速失败：${err.message}`, 'err');
  } finally {
    state.latencyBatchCount = Math.max(0, state.latencyBatchCount - 1);
    if (showProgress) {
      state.manualBatchChecking = false;
      for (const h of targetHashes) state.checkingHashes.delete(h);
    }
    patchLatencySlotsByPredicate((p) => Boolean(p.proxyHash && targetHashes.includes(p.proxyHash)));
  }
}

async function checkSingleProfileLatency(profileId, { silent = false, showProgress = !silent } = {}) {
  const profile = state.profiles.find((p) => p.id === profileId);
  if (!profile || !String(profile.proxyServer || '').trim() || !profile.proxyHash) return;
  if (state.isOffline) {
    if (!silent) toast('当前网络离线，无法测速', 'err');
    return;
  }
  const hash = profile.proxyHash;
  if (showProgress && state.checkingHashes.has(hash)) return;

  if (showProgress) {
    state.checkingHashes.add(hash);
    patchLatencySlotsByPredicate((p) => p.proxyHash === hash);
  }

  try {
    const res = await api('/api/proxy/latency/check', {
      method: 'POST',
      body: JSON.stringify({ profileIds: [profileId], force: true, minFreshMs: 0 }),
    });
    const r = res.results?.[profileId];
    if (r && r.proxyHash === hash) {
      mergeLatencyResult(hash, r);
      if (!silent) {
        if (r.ok) {
          toast(`[${profile.name}] 代理延迟 ${r.latencyMs}ms`);
        } else {
          toast(`[${profile.name}] 代理${r.errorLabel || '异常'}：${r.error || ''}`, 'err');
        }
      }
    }
  } catch (err) {
    if (!silent) toast(`代理测速失败：${err.message}`, 'err');
  } finally {
    if (showProgress) {
      state.checkingHashes.delete(hash);
    }
    patchLatencySlotsByPredicate((p) => p.proxyHash === hash);
  }
}

function renderProfiles() {
  renderSystem();
  renderSidebarNav();
  renderRunningDock();
  renderLatencyControlBar();

  const list = getFilteredProfiles();
  renderTopbarHeading(list.length);
  renderBatchBar(list);

  const container = $('#profilesGrid');
  if (!list.length) {
    container.className = 'profiles-grid';
    if (!state.profiles.length) {
      container.innerHTML = `
        <div class="empty-state">
          <div style="font-size:15px;font-weight:600;color:var(--text);">还没有指纹环境</div>
          <div style="font-size:12.5px;">点击右上角「新建环境」一键套用 macOS / Windows 真实设备预设。</div>
          <button class="btn btn-primary" id="btnEmptyCreate" style="margin-top:4px;">新建第一个环境</button>
        </div>
      `;
      const btnEmpty = $('#btnEmptyCreate');
      if (btnEmpty) btnEmpty.addEventListener('click', () => openProfileDrawer(null));
    } else {
      container.innerHTML = `
        <div class="empty-state">
          <div style="font-size:14.5px;font-weight:600;color:var(--text);">没有匹配当前筛选条件的环境</div>
          <div style="font-size:12.5px;">可以清空搜索关键词或切回「全部环境」查看。</div>
          <button class="btn btn-secondary btn-sm" id="btnResetFilter" style="margin-top:4px;">重置筛选条件</button>
        </div>
      `;
      const btnReset = $('#btnResetFilter');
      if (btnReset) {
        btnReset.addEventListener('click', () => {
          state.navMode = 'ALL';
          state.search = '';
          $('#searchInput').value = '';
          renderProfiles();
        });
      }
    }
    return;
  }

  if (state.viewMode === 'table') {
    renderTableView(container, list);
  } else {
    renderCardsView(container, list);
  }
}

function renderTableView(container, list) {
  container.className = 'table-shell';
  container.innerHTML = `
    <table class="data-table">
      <thead>
        <tr>
          <th style="width:34px;"></th>
          <th>环境名称</th>
          <th>系统 / 品牌</th>
          <th>Seed</th>
          <th>代理 / 防泄露</th>
          <th>状态 / 资源</th>
          <th>自检</th>
          <th style="text-align:right;">操作</th>
        </tr>
      </thead>
      <tbody>
        ${list.map((p) => {
          const running = Boolean(p.runtime?.running);
          const color = safeColor(p.color);
          const checked = state.selectedIds.has(p.id) ? 'checked' : '';
          const audit = p.latestAudit?.summary;
          const aPass = Number(audit?.pass) || 0;
          const aTotal = Number(audit?.total) || 0;
          const aFail = Number(audit?.fail) || 0;
          const auditHtml = audit
            ? `<span class="pill pill-mono ${aFail === 0 ? 'pill-live' : 'pill-fail'}">${aPass}/${aTotal}</span>`
            : '<span style="color:var(--text-muted)">—</span>';
          const touchTag = Number(p.maxTouchPoints) > 0
            ? ` <span class="pill">${Number(p.maxTouchPoints)}点触控</span>`
            : '';
          const statusHtml = running
            ? `<span class="pill pill-live"><span class="status-dot ok pulse" style="width:5px;height:5px;"></span>PID ${Number(p.runtime.pid) || 0}</span>${p.runtime.memoryMB != null ? ` <span class="pill pill-mono">${Number(p.runtime.memoryMB) || 0}MB</span>` : ''}`
            : '<span style="color:var(--text-muted);font-size:12px;">未启动</span>';
          return `
            <tr class="${running ? 'running' : ''}">
              <td><input type="checkbox" class="card-check" data-sel-id="${escapeHtml(p.id)}" ${checked} /></td>
              <td>
                <div style="display:flex;align-items:center;gap:8px;white-space:nowrap;">
                  <span class="slot-tag" style="background:${color}">#${Number(p.slotNumber) || '?'}</span>
                  <div style="min-width:0;">
                    <div style="font-weight:600;color:var(--text);max-width:190px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${escapeHtml(p.name)}">${escapeHtml(p.name)}</div>
                    <div style="font-size:11px;color:var(--text-muted);">${escapeHtml(p.group || '默认分组')}</div>
                  </div>
                </div>
              </td>
              <td><span class="pill pill-os">${escapeHtml(formatPlatformLabel(p))}</span>${touchTag}</td>
              <td><span class="mono spec-val clickable" data-copy-seed="${escapeHtml(p.fingerprint)}" title="点击复制 Seed">${escapeHtml(p.fingerprint)}</span></td>
              <td>
                <div class="table-proxy-cell">
                  <span class="mono table-proxy-text" title="${escapeHtml(formatProxyAndLeak(p))}">${escapeHtml(formatProxyAndLeak(p))}</span>
                  ${renderLatencyChipHtml(p)}
                </div>
              </td>
              <td>${statusHtml}</td>
              <td>${auditHtml}</td>
              <td>
                <div style="display:flex;align-items:center;justify-content:flex-end;gap:5px;">
                  ${running
                    ? `<button class="btn btn-primary btn-xs" data-act="focus" data-id="${escapeHtml(p.id)}">聚焦</button>
                       <button class="btn btn-secondary btn-xs" data-act="open-audit" data-id="${escapeHtml(p.id)}">自检</button>
                       <button class="btn btn-danger btn-xs" data-act="stop" data-id="${escapeHtml(p.id)}">停止</button>`
                    : `<button class="btn btn-success btn-xs" data-act="launch" data-id="${escapeHtml(p.id)}">启动</button>
                       <button class="btn btn-secondary btn-xs" data-act="open-audit" data-id="${escapeHtml(p.id)}">自检</button>`}
                  <button class="btn btn-ghost btn-xs" data-act="edit" data-id="${escapeHtml(p.id)}">编辑</button>
                  <button class="btn btn-ghost btn-xs" data-act="logs" data-id="${escapeHtml(p.id)}">日志</button>
                  <button class="btn btn-ghost btn-xs" style="color:var(--red);" data-act="delete" data-id="${escapeHtml(p.id)}">删除</button>
                </div>
              </td>
            </tr>
          `;
        }).join('')}
      </tbody>
    </table>
  `;
}

function renderCardsView(container, list) {
  container.className = 'profiles-grid';
  container.innerHTML = list.map((p) => {
    const running = Boolean(p.runtime?.running);
    const isSelected = state.selectedIds.has(p.id);
    const warns = lintProfile(p);
    const color = safeColor(p.color);
    const slotNum = Number(p.slotNumber) || '?';
    const touchPts = Number(p.maxTouchPoints);
    const screenText = p.screenWidth && p.screenHeight
      ? `${Number(p.screenWidth)}×${Number(p.screenHeight)}${p.deviceScaleFactor ? ` @${Number(p.deviceScaleFactor)}x` : ''}${touchPts > 0 ? ` · ${touchPts}点触控` : ''}`
      : (touchPts > 0 ? `系统默认 · ${touchPts}点触控` : '系统默认');
    const hcLabel = escapeHtml(p.hardwareConcurrency || 'auto');

    const audit = p.latestAudit?.summary;
    const aPass = Number(audit?.pass) || 0;
    const aTotal = Number(audit?.total) || 0;
    const aFail = Number(audit?.fail) || 0;
    const auditPill = audit
      ? `<span class="pill pill-mono ${aFail === 0 ? 'pill-live' : 'pill-fail'}" title="最近自检：${escapeHtml(p.latestAudit.receivedAt || '')}">${aFail === 0 ? '✓' : '✗'} ${aPass}/${aTotal}</span>`
      : '';

    const tabs = running && Array.isArray(p.runtime.cdp?.tabs) ? p.runtime.cdp.tabs : [];
    const runtimeHtml = running
      ? `
        <div class="card-runtime-panel">
          <div class="runtime-row">
            <span>PID ${Number(p.runtime.pid) || 0} · CDP :${Number(p.runtime.cdpPort) || 0}${p.runtime.memoryMB != null ? ` · ${Number(p.runtime.memoryMB) || 0}MB` : ''}${p.runtime.cpuPercent != null ? ` (${Number(p.runtime.cpuPercent) || 0}%)` : ''}</span>
            <span>${tabs.length} 个页签</span>
          </div>
          ${tabs.length ? `
            <div class="tabs-row">
              ${tabs.slice(0, 4).map((t) => {
                const label = (t.title || t.url || '新标签页').slice(0, 30);
                return `<button type="button" class="tab-pill" data-act="focus-tab" data-id="${escapeHtml(p.id)}" data-tab-id="${escapeHtml(t.id)}" title="置顶并切到此标签页：${escapeHtml(t.url || '')}">↗ ${escapeHtml(label)}</button>`;
              }).join('')}
              ${tabs.length > 4 ? `<span class="tab-pill" style="cursor:default;">+${tabs.length - 4}</span>` : ''}
            </div>
          ` : ''}
        </div>
      `
      : '';

    const menuOpen = state.openMenuProfileId === p.id;

    return `
      <article class="profile-card ${running ? 'running' : ''} ${isSelected ? 'selected' : ''} ${menuOpen ? 'menu-open' : ''}">
        <div class="card-accent-bar" style="background:${color}"></div>

        <div class="card-top">
          <div class="card-identity">
            <input type="checkbox" class="card-check" data-sel-id="${escapeHtml(p.id)}" ${isSelected ? 'checked' : ''} title="选中用于批量操作" />
            <span class="slot-tag" style="background:${color}" title="对应浏览器窗口染色与标题 [#${slotNum}]">#${slotNum}</span>
            <div class="card-title-block">
              <h3 class="card-name" title="${escapeHtml(p.name)}">${escapeHtml(p.name)}</h3>
              <div class="card-badges">
                <span class="pill pill-os">${escapeHtml(formatPlatformLabel(p))}</span>
                <span class="pill">${escapeHtml(p.group || '默认分组')}</span>
                ${touchPts > 0 ? `<span class="pill">${touchPts}点触控</span>` : ''}
                ${running ? '<span class="pill pill-live"><span class="status-dot ok pulse" style="width:5px;height:5px;"></span>运行中</span>' : ''}
                ${p.lowMemoryMode ? '<span class="pill">省内存</span>' : ''}
                ${auditPill}
                ${warns.length ? `<span class="pill pill-warn" title="${escapeHtml(warns.join('\n'))}">${warns.length} 项提示</span>` : ''}
              </div>
            </div>
          </div>
        </div>

        <div class="card-specs">
          <div class="spec-row">
            <span class="spec-label">Fingerprint Seed</span>
            <span class="spec-val clickable" data-copy-seed="${escapeHtml(p.fingerprint)}" title="点击复制 Seed">${escapeHtml(p.fingerprint)}</span>
          </div>
          <div class="spec-row">
            <span class="spec-label">硬件 / 屏幕</span>
            <span class="spec-val" title="${hcLabel} 核 · ${escapeHtml(screenText)}">${hcLabel} 核 · ${escapeHtml(screenText)}</span>
          </div>
          <div class="spec-row">
            <span class="spec-label">时区 / 语言</span>
            <span class="spec-val" title="${escapeHtml(p.timezone || '系统')} · ${escapeHtml(p.lang || '系统')}">${escapeHtml(p.timezone || '系统')} · ${escapeHtml(p.lang || '系统')}</span>
          </div>
          <div class="spec-row">
            <div class="spec-label-row">
              <span class="spec-label">代理 / 防泄露</span>
              ${renderLatencyChipHtml(p)}
            </div>
            <span class="spec-val" title="${escapeHtml(formatProxyAndLeak(p))}">${escapeHtml(formatProxyAndLeak(p))}</span>
          </div>
        </div>

        ${p.notes ? `<p class="card-notes" title="${escapeHtml(p.notes)}">${escapeHtml(p.notes)}</p>` : ''}
        ${runtimeHtml}

        <div class="card-footer">
          <div class="card-footer-left">
            ${running
              ? `<button class="btn btn-danger btn-sm" data-act="stop" data-id="${escapeHtml(p.id)}">${SVG_ICONS.stop}停止</button>
                 <button class="btn btn-primary btn-sm" data-act="focus" data-id="${escapeHtml(p.id)}">${SVG_ICONS.focus}聚焦</button>
                 <button class="btn btn-secondary btn-sm" data-act="open-audit" data-id="${escapeHtml(p.id)}">${SVG_ICONS.shield}自检</button>`
              : `<button class="btn btn-success btn-sm" data-act="launch" data-id="${escapeHtml(p.id)}">${SVG_ICONS.play}启动</button>
                 <button class="btn btn-secondary btn-sm" data-act="open-audit" data-id="${escapeHtml(p.id)}">${SVG_ICONS.shield}启动并自检</button>`}
          </div>
          <div class="card-footer-right">
            <button class="btn btn-ghost btn-sm" data-act="edit" data-id="${escapeHtml(p.id)}">编辑</button>
            <div class="menu-wrap">
              <button type="button" class="icon-only" data-toggle-menu="${escapeHtml(p.id)}" title="更多操作" aria-expanded="${menuOpen}">
                ${SVG_ICONS.dots}
              </button>
              <div class="dropdown-menu ${menuOpen ? '' : 'hidden'}">
                <button type="button" class="dropdown-item" data-act="logs" data-id="${escapeHtml(p.id)}">${SVG_ICONS.terminal}<span>命令与实时日志</span></button>
                <button type="button" class="dropdown-item" data-act="clone" data-id="${escapeHtml(p.id)}">${SVG_ICONS.copy}<span>克隆此环境</span></button>
                <button type="button" class="dropdown-item" data-act="wipe" data-id="${escapeHtml(p.id)}">${SVG_ICONS.broom}<span>清空缓存与 Cookie</span></button>
                <div class="dropdown-sep"></div>
                <button type="button" class="dropdown-item danger" data-act="delete" data-id="${escapeHtml(p.id)}">${SVG_ICONS.trash}<span>删除环境</span></button>
              </div>
            </div>
          </div>
        </div>
      </article>
    `;
  }).join('');
}

/* ==========================================================================
   Right Slide-Over Profile Drawer (4 Tabs + Color Swatches + Presets)
   ========================================================================== */
function initColorSwatches() {
  const row = $('#colorSwatches');
  const colorInput = row.querySelector('input[type="color"]');
  for (const hex of PROFILE_PALETTE) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'swatch';
    btn.dataset.color = hex;
    btn.style.background = hex;
    btn.title = hex;
    btn.addEventListener('click', () => {
      colorInput.value = hex;
      syncActiveSwatch(hex);
    });
    row.insertBefore(btn, colorInput);
  }
  colorInput.addEventListener('input', () => syncActiveSwatch(colorInput.value));
}

function syncActiveSwatch(hex) {
  const target = String(hex || '').toLowerCase();
  $$('#colorSwatches .swatch').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.color.toLowerCase() === target);
  });
}

function setDrawerTab(tabName) {
  state.drawerTab = tabName;
  $$('#drawerTabs .drawer-tab').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === tabName);
  });
  $$('#profileForm .drawer-pane').forEach((pane) => {
    pane.classList.toggle('hidden', pane.dataset.pane !== tabName);
  });
}

function updateVersionDatalist(platform) {
  const list = PLATFORM_VERSIONS[platform] || [];
  $('#platformVersionList').innerHTML = list.map((v) => `<option value="${v}"></option>`).join('');
}

function readFormProfile() {
  const form = $('#profileForm');
  const fd = new FormData(form);
  return {
    id: fd.get('id') || undefined,
    name: String(fd.get('name') || '').trim(),
    group: String(fd.get('group') || '').trim(),
    color: fd.get('color'),
    notes: fd.get('notes'),
    fingerprint: String(fd.get('fingerprint') || '').trim(),
    platform: fd.get('platform'),
    platformVersion: fd.get('platformVersion'),
    brand: fd.get('brand'),
    brandVersion: fd.get('brandVersion'),
    hardwareConcurrency: Number(fd.get('hardwareConcurrency') || 0),
    screenWidth: Number(fd.get('screenWidth') || 0),
    screenHeight: Number(fd.get('screenHeight') || 0),
    deviceScaleFactor: Number(fd.get('deviceScaleFactor') || 0),
    maxTouchPoints: (() => {
      const raw = fd.get('maxTouchPoints');
      if (raw === null || raw === '') return -1;
      const n = Number(raw);
      return Number.isInteger(n) && n >= 0 && n <= 20 ? n : -1;
    })(),
    timezone: fd.get('timezone'),
    lang: fd.get('lang'),
    acceptLang: fd.get('acceptLang'),
    location: fd.get('location'),
    proxyServer: fd.get('proxyServer'),
    proxyLeakProtection: form.querySelector('[name="proxyLeakProtection"]').checked,
    autoSyncProxyGeo: form.querySelector('[name="autoSyncProxyGeo"]').checked,
    autoMountWidevine: form.querySelector('[name="autoMountWidevine"]').checked,
    webrtcMode: fd.get('webrtcMode') || 'disable_non_proxied_udp',
    webrtcPublicIp: fd.get('webrtcPublicIp'),
    startupUrl: fd.get('startupUrl'),
    customArgs: fd.get('customArgs'),
    disableSpoofing: fd.getAll('disableSpoofing'),
    lowMemoryMode: form.querySelector('[name="lowMemoryMode"]').checked,
    stealthCdp: form.querySelector('[name="stealthCdp"]').checked,
  };
}

function refreshFormLint() {
  const warns = lintProfile(readFormProfile());
  const box = $('#consistencyWarnings');
  if (!warns.length) {
    box.classList.add('hidden');
    box.innerHTML = '';
    return;
  }
  box.classList.remove('hidden');
  box.innerHTML = `<strong>指纹一致性检查提示：</strong><ul>${warns.map((w) => `<li>${escapeHtml(w)}</li>`).join('')}</ul>`;
}

function openProfileDrawer(profile = null) {
  const form = $('#profileForm');
  form.reset();
  const isEdit = Boolean(profile);
  $('#modalTitle').textContent = isEdit ? `编辑环境 · ${profile.name}` : '新建指纹环境';
  const nextColor = PROFILE_PALETTE[state.profiles.length % PROFILE_PALETTE.length];
  const hostPlatform = state.system?.host?.platform;
  const isWinHost = hostPlatform === 'win32';
  const defaults = profile || (isWinHost
    ? {
        name: '',
        group: 'Windows',
        color: nextColor,
        fingerprint: randomSeed(),
        platform: 'windows',
        platformVersion: '19.0.0',
        brand: 'Chrome',
        hardwareConcurrency: 8,
        screenWidth: 1920,
        screenHeight: 1080,
        deviceScaleFactor: 1,
        maxTouchPoints: -1,
        timezone: 'Asia/Shanghai',
        lang: 'zh-CN',
        acceptLang: 'zh-CN,zh,en-US,en',
        startupUrl: state.system?.settings?.defaultStartupUrl || `${location.origin}/audit`,
        proxyLeakProtection: true,
        autoSyncProxyGeo: false,
        autoMountWidevine: true,
        webrtcMode: 'disable_non_proxied_udp',
        webrtcPublicIp: '',
        disableSpoofing: [],
        lowMemoryMode: false,
        stealthCdp: false,
      }
    : {
        name: '',
        group: 'macOS',
        color: nextColor,
        fingerprint: randomSeed(),
        platform: 'macos',
        platformVersion: '27.0.0',
        brand: 'Chrome',
        hardwareConcurrency: 12,
        screenWidth: 1512,
        screenHeight: 982,
        deviceScaleFactor: 2,
        maxTouchPoints: -1,
        timezone: 'Asia/Shanghai',
        lang: 'zh-CN',
        acceptLang: 'zh-CN,zh,en-US,en',
        startupUrl: state.system?.settings?.defaultStartupUrl || `${location.origin}/audit`,
        proxyLeakProtection: true,
        autoSyncProxyGeo: false,
        autoMountWidevine: true,
        webrtcMode: 'disable_non_proxied_udp',
        webrtcPublicIp: '',
        disableSpoofing: [],
        lowMemoryMode: false,
        stealthCdp: false,
      });

  // Remove any previously injected temporary custom options before hydrating selects
  form.querySelectorAll('option[data-custom-opt="1"]').forEach((opt) => opt.remove());

  for (const key of [
    'id', 'name', 'group', 'color', 'notes', 'fingerprint', 'platform',
    'platformVersion', 'brand', 'brandVersion', 'hardwareConcurrency',
    'screenWidth', 'screenHeight', 'deviceScaleFactor', 'maxTouchPoints', 'timezone',
    'lang', 'acceptLang', 'location', 'proxyServer', 'webrtcMode',
    'webrtcPublicIp', 'startupUrl', 'customArgs',
  ]) {
    const el = form.querySelector(`[name="${key}"]`);
    if (!el) continue;
    const valStr = key === 'maxTouchPoints' ? String(defaults.maxTouchPoints ?? -1) : String(defaults[key] ?? '');
    if (el.tagName === 'SELECT' && valStr !== '' && !Array.from(el.options).some((o) => o.value === valStr)) {
      const opt = document.createElement('option');
      opt.value = valStr;
      opt.dataset.customOpt = '1';
      opt.textContent = key === 'maxTouchPoints' ? `${valStr} 点触控（自定义）`
        : key === 'hardwareConcurrency' ? `${valStr} 核（自定义）`
        : key === 'deviceScaleFactor' ? `${valStr}x（自定义）`
        : valStr;
      el.appendChild(opt);
    }
    el.value = valStr;
  }

  const disabledSet = new Set(defaults.disableSpoofing || []);
  form.querySelectorAll('[name="disableSpoofing"]').forEach((cb) => {
    cb.checked = disabledSet.has(cb.value);
  });
  form.querySelector('[name="proxyLeakProtection"]').checked = defaults.proxyLeakProtection !== false;
  form.querySelector('[name="autoSyncProxyGeo"]').checked = Boolean(defaults.autoSyncProxyGeo);
  form.querySelector('[name="autoMountWidevine"]').checked = defaults.autoMountWidevine !== false;
  form.querySelector('[name="lowMemoryMode"]').checked = Boolean(defaults.lowMemoryMode);
  form.querySelector('[name="stealthCdp"]').checked = Boolean(defaults.stealthCdp);

  syncActiveSwatch(defaults.color || nextColor);
  state.lastProbe = null;
  $('#proxyProbeHint').textContent = '';
  $('#btnSyncProxyGeo').classList.add('hidden');
  $('#webrtcPublicIpField').classList.toggle('hidden', (defaults.webrtcMode || 'disable_non_proxied_udp') !== 'spoof_public_ip');

  updateVersionDatalist(defaults.platform || 'macos');
  setDrawerTab('basic');
  refreshFormLint();
  $('#profileDrawerBackdrop').classList.remove('hidden');

  if (!isEdit) {
    requestAnimationFrame(() => {
      const nameInput = form.querySelector('[name="name"]');
      if (nameInput) nameInput.focus();
    });
  }
}

function closeProfileDrawer() {
  $('#profileDrawerBackdrop').classList.add('hidden');
}

async function openLogsDrawer(profileId) {
  state.activeLogProfileId = profileId;
  const profile = state.profiles.find((p) => p.id === profileId);
  $('#logsTitle').textContent = `命令与实时日志 · ${profile?.name || profileId}`;
  $('#cmdPreview').textContent = '加载中...';
  $('#logOutput').textContent = '加载中...';
  $('#logsDrawerBackdrop').classList.remove('hidden');
  try {
    const [cmdData, logData] = await Promise.all([
      api(`/api/profiles/${encodeURIComponent(profileId)}/preview-cmd`),
      api(`/api/profiles/${encodeURIComponent(profileId)}/logs`),
    ]);
    if (state.activeLogProfileId !== profileId) return;
    $('#cmdPreview').textContent = cmdData.command;
    $('#logOutput').textContent = logData.logs.length
      ? logData.logs.slice(-300).join('\n')
      : '暂无运行日志（点击“启动”后此处实时推送进程输出）';
  } catch (err) {
    if (state.activeLogProfileId === profileId) toast(err.message, 'err');
  }
}

function closeLogsDrawer() {
  state.activeLogProfileId = null;
  $('#logsDrawerBackdrop').classList.add('hidden');
}

function closeAllMenus() {
  if (!state.openMenuProfileId) return;
  state.openMenuProfileId = null;
  $$('.dropdown-menu').forEach((m) => {
    m.classList.add('hidden');
    m.classList.remove('up');
  });
  $$('.profile-card.menu-open').forEach((c) => c.classList.remove('menu-open'));
  $$('[data-toggle-menu]').forEach((b) => b.setAttribute('aria-expanded', 'false'));
}

/* ==========================================================================
   Data Loading & Profile Actions
   ========================================================================== */
async function loadAll({ silentIfMenuOpen = false } = {}) {
  const reqSeq = ++state.loadAllSeq;
  const [sys, profRes] = await Promise.all([api('/api/system'), api('/api/profiles')]);
  if (reqSeq !== state.loadAllSeq) return;
  state.system = sys;
  state.profiles = profRes.profiles;

  // Sync persisted auto-refresh interval from server settings
  const srvSec = Number(sys?.settings?.proxyLatencyRefreshSec);
  if (Number.isFinite(srvSec) && srvSec >= 0) {
    state.latencyRefreshSec = srvSec;
    localStorage.setItem('fp_latency_refresh_sec', String(srvSec));
  }

  // Hydrate latency cache from server (never clobbering fresher client SSE results)
  const activeHashes = new Set();
  for (const p of state.profiles) {
    if (p.proxyHash) {
      activeHashes.add(p.proxyHash);
      if (p.proxyLatency) mergeLatencyResult(p.proxyHash, p.proxyLatency);
    }
  }
  for (const h of [...state.latencyByHash.keys()]) {
    if (!activeHashes.has(h)) state.latencyByHash.delete(h);
  }

  if (silentIfMenuOpen && state.openMenuProfileId) {
    renderSystem();
    renderSidebarNav();
    renderLatencyControlBar();
    return;
  }

  renderProfiles();

  // Trigger initial latency check once if any proxy lacks a fresh cached reading
  if (!state.didInitialLatencyProbe && hasAnyProxyProfiles() && !state.isOffline && !document.hidden) {
    state.didInitialLatencyProbe = true;
    const needsProbe = state.profiles.some((p) => {
      if (!p.proxyHash) return false;
      const lat = getProfileLatency(p);
      return !lat?.checkedAt || isLatencyStale(lat);
    });
    if (needsProbe) {
      checkAllProxyLatencies({ force: false, silent: true }).finally(() => scheduleNextLatencyRefresh());
    } else {
      scheduleNextLatencyRefresh();
    }
  } else if (state.latencyTimerId === null) {
    scheduleNextLatencyRefresh();
  }
}

async function handleProfileAction(btn) {
  const act = btn.dataset.act;
  const id = btn.dataset.id;
  if (act === 'check-latency') {
    await checkSingleProfileLatency(id, { silent: false });
    return;
  }
  const profile = state.profiles.find((p) => p.id === id);
  closeAllMenus();
  if (btn.disabled) return;
  const shouldDisable = ['launch', 'stop', 'open-audit', 'clone', 'wipe', 'delete'].includes(act);
  if (shouldDisable) btn.disabled = true;
  try {
    if (act === 'launch') {
      await api(`/api/profiles/${encodeURIComponent(id)}/launch`, { method: 'POST', body: '{}' });
      toast(`已启动 [#${profile?.slotNumber}] ${profile?.name}`);
      await loadAll();
    } else if (act === 'stop') {
      await api(`/api/profiles/${encodeURIComponent(id)}/stop`, { method: 'POST' });
      toast(`正在停止：${profile?.name}`);
      setTimeout(loadAll, 500);
    } else if (act === 'focus') {
      await api(`/api/profiles/${encodeURIComponent(id)}/focus`, { method: 'POST', body: '{}' });
      toast(`已置顶窗口：[#${profile?.slotNumber}] ${profile?.name}`);
    } else if (act === 'focus-tab') {
      const tabId = btn.dataset.tabId || '';
      await api(`/api/profiles/${encodeURIComponent(id)}/focus`, {
        method: 'POST',
        body: JSON.stringify({ tabId }),
      });
      toast(`已切换到 [#${profile?.slotNumber}] ${profile?.name}`);
    } else if (act === 'open-audit') {
      const res = await api(`/api/profiles/${encodeURIComponent(id)}/open-audit`, {
        method: 'POST',
        body: '{}',
      });
      toast(res.launched
        ? `已在「${profile?.name}」环境窗口中启动并打开自检页`
        : `已在「${profile?.name}」环境窗口中置顶自检页`);
      setTimeout(loadAll, 700);
    } else if (act === 'edit') {
      openProfileDrawer(profile);
    } else if (act === 'logs') {
      await openLogsDrawer(id);
    } else if (act === 'clone') {
      await api(`/api/profiles/${encodeURIComponent(id)}/clone`, { method: 'POST' });
      toast('已克隆环境并分配新主题色与随机 Seed');
      await loadAll();
    } else if (act === 'wipe') {
      const ok = await uiConfirm(
        '清空缓存与用户目录',
        `确认清理「${profile?.name}」的浏览器用户目录？\n这将清除该环境的 Cookie、登录态、本地存储与缓存，保留指纹配置。`,
        { okText: '确认清空', danger: true }
      );
      if (!ok) return;
      await api(`/api/profiles/${encodeURIComponent(id)}/wipe-data`, { method: 'POST' });
      toast('用户目录已清空');
    } else if (act === 'delete') {
      const ok = await uiConfirm(
        '删除指纹环境',
        `确认永久删除环境「${profile?.name}」及其本地用户数据目录？此操作不可撤销。`,
        { okText: '确认删除', danger: true }
      );
      if (!ok) return;
      await api(`/api/profiles/${encodeURIComponent(id)}?wipeData=1`, { method: 'DELETE' });
      state.selectedIds.delete(id);
      toast('环境已删除');
      await loadAll();
    }
  } catch (err) {
    toast(err.message, 'err');
  } finally {
    if (shouldDisable) btn.disabled = false;
  }
}

/* ==========================================================================
   Event Bindings
   ========================================================================== */
function bindEvents() {
  // Theme & Refresh
  $('#btnThemeToggle').addEventListener('click', () => {
    const cur = document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
    applyTheme(cur === 'dark' ? 'light' : 'dark');
  });
  $('#btnRefresh').addEventListener('click', () => loadAll().then(() => toast('已刷新实例状态')));

  // Sidebar Navigation (Workspace & Groups)
  const handleNavClick = (e) => {
    const btn = e.target.closest('.nav-item[data-nav]');
    if (!btn) return;
    state.navMode = btn.dataset.nav;
    renderProfiles();
  };
  $('#primaryNav').addEventListener('click', handleNavClick);
  $('#groupNavList').addEventListener('click', handleNavClick);

  // Proxy Latency manual check & auto-refresh interval control
  $('#btnCheckLatency').addEventListener('click', () => {
    checkAllProxyLatencies({ force: true, silent: false, showProgress: true }).finally(() => scheduleNextLatencyRefresh());
  });
  $('#latencyIntervalSelect').addEventListener('change', async (e) => {
    const nextSec = Number(e.target.value);
    if (!Number.isFinite(nextSec) || nextSec < 0) return;
    state.latencyRefreshSec = nextSec;
    localStorage.setItem('fp_latency_refresh_sec', String(nextSec));
    renderLatencyControlBar();
    scheduleNextLatencyRefresh();
    try {
      state.system = await api('/api/settings', {
        method: 'PUT',
        body: JSON.stringify({ proxyLatencyRefreshSec: nextSec }),
      });
      toast(nextSec > 0 ? `代理延迟自动刷新：${formatIntervalLong(nextSec)}（静默更新）` : '已关闭代理延迟自动刷新');
      if (nextSec > 0 && hasAnyProxyProfiles() && !state.isOffline) {
        const age = Date.now() - state.lastLatencyBatchAt;
        if (age >= nextSec * 1000) {
          checkAllProxyLatencies({ force: false, silent: true }).finally(() => scheduleNextLatencyRefresh());
        }
      }
    } catch (err) {
      toast(err.message, 'err');
    }
  });

  // Search & View Mode Switch
  $('#searchInput').addEventListener('input', (e) => {
    state.search = e.target.value;
    renderProfiles();
  });
  $('#viewSegmented').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-view]');
    if (!btn) return;
    state.viewMode = btn.dataset.view;
    localStorage.setItem('fp_view_mode', state.viewMode);
    renderProfiles();
  });

  // New Profile Drawer
  $('#btnNewProfile').addEventListener('click', () => openProfileDrawer(null));
  $('#btnCloseModal').addEventListener('click', closeProfileDrawer);
  $('#btnCancelModal').addEventListener('click', closeProfileDrawer);
  $('#profileDrawerBackdrop').addEventListener('click', (e) => {
    if (e.target === $('#profileDrawerBackdrop')) closeProfileDrawer();
  });

  // Drawer Tabs
  $('#drawerTabs').addEventListener('click', (e) => {
    const btn = e.target.closest('.drawer-tab[data-tab]');
    if (btn) setDrawerTab(btn.dataset.tab);
  });

  // Presets inside Drawer
  const DEFAULT_OS_GROUPS = new Set(['', 'macOS', 'Windows', 'Linux', '默认分组']);
  $$('.preset-card[data-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const preset = PRESETS[btn.dataset.preset];
      if (!preset) return;
      const form = $('#profileForm');
      for (const [k, v] of Object.entries(preset)) {
        if (k === 'label') continue;
        const el = form.querySelector(`[name="${k}"]`);
        if (el) el.value = String(v);
      }
      // Reset fields not defined on this preset so stale coordinates/brandVersion don't persist
      const brandVerEl = form.querySelector('[name="brandVersion"]');
      if (brandVerEl) brandVerEl.value = preset.brandVersion || '';
      const locEl = form.querySelector('[name="location"]');
      if (locEl) locEl.value = preset.location || '';
      const groupEl = form.querySelector('[name="group"]');
      if (groupEl && DEFAULT_OS_GROUPS.has(groupEl.value.trim())) {
        groupEl.value =
          preset.platform === 'macos' ? 'macOS' : preset.platform === 'windows' ? 'Windows' : 'Linux';
      }
      updateVersionDatalist(preset.platform);
      refreshFormLint();
      toast(`已套用预设：${preset.label}`);
    });
  });

  // Random seed, platform change, WebRTC mode change
  $('#btnRandSeed').addEventListener('click', () => {
    $('#profileForm [name="fingerprint"]').value = randomSeed();
  });
  $('#platformSelect').addEventListener('change', (e) => {
    updateVersionDatalist(e.target.value);
    refreshFormLint();
  });
  $('#webrtcModeSelect').addEventListener('change', (e) => {
    $('#webrtcPublicIpField').classList.toggle('hidden', e.target.value !== 'spoof_public_ip');
  });
  $('#profileForm').addEventListener('input', refreshFormLint);

  // Proxy Probe & Geo-Sync
  $('#btnProbeProxy').addEventListener('click', async () => {
    const form = $('#profileForm');
    const proxyServer = form.querySelector('[name="proxyServer"]').value.trim();
    const hint = $('#proxyProbeHint');
    const btn = $('#btnProbeProxy');
    btn.disabled = true;
    hint.textContent = '正在探测出口 IP...';
    try {
      const res = await api('/api/proxy/probe', {
        method: 'POST',
        body: JSON.stringify({ proxyServer }),
      });
      if (res.ok) {
        state.lastProbe = res;
        const loc = [res.country, res.city].filter(Boolean).join(' / ');
        hint.textContent = `出口 IP: ${res.ip}${loc ? ` (${loc})` : ''}${res.timezone ? ` · ${res.timezone}` : ''} · ${res.latencyMs}ms`;
        if (res.timezone || res.country) {
          $('#btnSyncProxyGeo').classList.remove('hidden');
        }
        if (form.querySelector('[name="webrtcMode"]').value === 'spoof_public_ip' &&
            !form.querySelector('[name="webrtcPublicIp"]').value.trim()) {
          form.querySelector('[name="webrtcPublicIp"]').value = res.ip;
        }
        toast(`出口探测成功：${res.ip}`);
      } else {
        state.lastProbe = null;
        $('#btnSyncProxyGeo').classList.add('hidden');
        hint.textContent = `探测失败：${res.error || '请检查代理配置'}`;
        toast(res.error || '代理探测失败', 'err');
      }
    } catch (err) {
      state.lastProbe = null;
      $('#btnSyncProxyGeo').classList.add('hidden');
      hint.textContent = `探测出错：${err.message}`;
      toast(err.message, 'err');
    } finally {
      btn.disabled = false;
    }
  });

  $('#btnSyncProxyGeo').addEventListener('click', () => {
    const probe = state.lastProbe;
    if (!probe) return;
    const form = $('#profileForm');
    if (probe.timezone) form.querySelector('[name="timezone"]').value = probe.timezone;
    const country = (probe.country || '').toLowerCase();
    const tz = (probe.timezone || '').toLowerCase();
    let lang = 'en-US';
    let acceptLang = 'en-US,en';
    if (country.includes('china') || tz.includes('shanghai')) { lang = 'zh-CN'; acceptLang = 'zh-CN,zh,en-US,en'; }
    else if (country.includes('hong kong') || tz.includes('hong_kong')) { lang = 'zh-HK'; acceptLang = 'zh-HK,zh-TW,zh,en-US,en'; }
    else if (country.includes('taiwan') || tz.includes('taipei')) { lang = 'zh-TW'; acceptLang = 'zh-TW,zh,en-US,en'; }
    else if (country.includes('japan') || tz.includes('tokyo')) { lang = 'ja-JP'; acceptLang = 'ja-JP,ja,en-US,en'; }
    else if (country.includes('korea') || tz.includes('seoul')) { lang = 'ko-KR'; acceptLang = 'ko-KR,ko,en-US,en'; }
    else if (country.includes('united kingdom') || tz.includes('london')) { lang = 'en-GB'; acceptLang = 'en-GB,en'; }
    else if (country.includes('germany') || tz.includes('berlin')) { lang = 'de-DE'; acceptLang = 'de-DE,de,en-US,en'; }
    else if (country.includes('france') || tz.includes('paris')) { lang = 'fr-FR'; acceptLang = 'fr-FR,fr,en-US,en'; }
    else if (country.includes('singapore')) { lang = 'en-SG'; acceptLang = 'en-SG,en,zh-CN'; }
    form.querySelector('[name="lang"]').value = lang;
    form.querySelector('[name="acceptLang"]').value = acceptLang;
    refreshFormLint();
    toast(`已按出口地区同步时区 (${probe.timezone || '-'}) 与语言 (${lang})`);
  });

  // Save Profile Form (cross-tab validation)
  $('#profileForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = readFormProfile();
    if (!payload.name) {
      setDrawerTab('basic');
      $('#profileForm [name="name"]').focus();
      toast('请填写环境名称', 'err');
      return;
    }
    if (!payload.fingerprint) {
      setDrawerTab('device');
      $('#profileForm [name="fingerprint"]').focus();
      toast('请填写 Fingerprint Seed', 'err');
      return;
    }
    if ((payload.screenWidth > 0 && payload.screenHeight === 0) ||
        (payload.screenHeight > 0 && payload.screenWidth === 0)) {
      setDrawerTab('device');
      toast('自定义屏幕分辨率需要同时填写宽度与高度', 'err');
      return;
    }
    if (payload.screenWidth > 0 && (payload.screenWidth < 320 || payload.screenWidth > 7680 || payload.screenHeight < 240 || payload.screenHeight > 4320)) {
      setDrawerTab('device');
      toast('屏幕分辨率需在 320×240 至 7680×4320 范围内', 'err');
      return;
    }
    if (payload.startupUrl && !/^(https?:\/\/|about:blank$)/i.test(payload.startupUrl.trim())) {
      setDrawerTab('advanced');
      toast('默认启动页仅允许 http://、https:// 或 about:blank', 'err');
      return;
    }
    try {
      let savedProfile = null;
      if (payload.id) {
        savedProfile = await api(`/api/profiles/${encodeURIComponent(payload.id)}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        toast('环境配置已更新');
      } else {
        savedProfile = await api('/api/profiles', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        toast('新指纹环境已创建');
      }
      closeProfileDrawer();
      await loadAll();
      if (savedProfile?.id && String(payload.proxyServer || '').trim()) {
        checkSingleProfileLatency(savedProfile.id, { silent: true }).finally(() => scheduleNextLatencyRefresh());
      } else {
        scheduleNextLatencyRefresh();
      }
    } catch (err) {
      toast(err.message, 'err');
    }
  });

  // Profiles Grid / Table delegated clicks & selection
  $('#profilesGrid').addEventListener('click', async (e) => {
    const copyEl = e.target.closest('[data-copy-seed]');
    if (copyEl) {
      const seed = copyEl.dataset.copySeed;
      try {
        await navigator.clipboard.writeText(seed);
        toast(`已复制 Seed: ${seed}`);
      } catch {
        toast('无法访问剪贴板', 'err');
      }
      return;
    }

    const menuBtn = e.target.closest('button[data-toggle-menu]');
    if (menuBtn) {
      e.stopPropagation();
      const id = menuBtn.dataset.toggleMenu;
      const willOpen = state.openMenuProfileId !== id;
      closeAllMenus();
      if (willOpen) {
        state.openMenuProfileId = id;
        const wrap = menuBtn.closest('.menu-wrap');
        const card = menuBtn.closest('.profile-card');
        const menu = wrap?.querySelector('.dropdown-menu');
        if (card) card.classList.add('menu-open');
        if (menu) {
          const rect = menuBtn.getBoundingClientRect();
          const openUp = (window.innerHeight - rect.bottom) < 200 && rect.top > 200;
          menu.classList.toggle('up', openUp);
          menu.classList.remove('hidden');
        }
        menuBtn.setAttribute('aria-expanded', 'true');
      }
      return;
    }

    const btn = e.target.closest('button[data-act]');
    if (btn) handleProfileAction(btn);
  });

  $('#profilesGrid').addEventListener('change', (e) => {
    const cb = e.target.closest('input.card-check[data-sel-id]');
    if (!cb) return;
    const id = cb.dataset.selId;
    if (cb.checked) state.selectedIds.add(id);
    else state.selectedIds.delete(id);
    const card = cb.closest('.profile-card');
    if (card) card.classList.toggle('selected', cb.checked);
    renderBatchBar(getFilteredProfiles());
  });

  // Running Dock actions
  $('#runningDock').addEventListener('click', async (e) => {
    const dockBtn = e.target.closest('button[data-dock]');
    if (dockBtn) {
      const op = dockBtn.dataset.dock;
      try {
        if (op === 'tile') {
          const res = await api('/api/windows/tile', { method: 'POST', body: '{}' });
          toast(`已按 ${res.grid || ''} 网格平铺 ${res.tiled}/${res.count} 个运行中窗口`);
        } else if (op === 'open-url-all') {
          const url = await uiPrompt(
            '批量在运行中窗口打开网址',
            '请输入完整 URL（需以 http:// 或 https:// 开头），将在所有运行中实例内打开新标签页：',
            { defaultValue: 'https://browserleaks.com/webrtc', placeholder: 'https://...', okText: '批量打开' }
          );
          if (!url || !url.trim()) return;
          const res = await api('/api/windows/open-url', { method: 'POST', body: JSON.stringify({ url: url.trim() }) });
          toast(`已在 ${res.opened}/${res.total} 个运行中窗口打开网址`);
          setTimeout(loadAll, 600);
        } else if (op === 'stop-all') {
          const ids = state.profiles.filter((p) => p.runtime?.running).map((p) => p.id);
          if (!ids.length) return;
          const ok = await uiConfirm(
            '停止全部实例',
            `确认停止全部 ${ids.length} 个运行中的浏览器窗口？`,
            { okText: '全部停止', danger: true }
          );
          if (!ok) return;
          await api('/api/profiles/batch', { method: 'POST', body: JSON.stringify({ action: 'stop', ids }) });
          toast(`正在停止 ${ids.length} 个环境`);
          setTimeout(loadAll, 600);
        }
      } catch (err) {
        toast(err.message, 'err');
      }
      return;
    }
    const btn = e.target.closest('button[data-act]');
    if (btn) handleProfileAction(btn);
  });

  // Batch Action Bar
  $('#chkSelectAll').addEventListener('change', (e) => {
    const list = getFilteredProfiles();
    if (e.target.checked) list.forEach((p) => state.selectedIds.add(p.id));
    else list.forEach((p) => state.selectedIds.delete(p.id));
    renderProfiles();
  });
  $('#btnClearSel').addEventListener('click', () => {
    state.selectedIds.clear();
    renderProfiles();
  });
  $('#batchBar').addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-batch]');
    if (!btn) return;
    const action = btn.dataset.batch;
    const ids = [...state.selectedIds];
    if (!ids.length) return;
    try {
      const payload = { action, ids };
      if (action === 'group') {
        const group = await uiPrompt(
          '批量修改分组',
          `为已选中的 ${ids.length} 个环境设置新的分组名称：`,
          { defaultValue: '默认分组', okText: '应用分组' }
        );
        if (!group || !group.trim()) return;
        payload.group = group.trim();
      } else if (action === 'delete') {
        const ok = await uiConfirm(
          '批量删除环境',
          `确认永久删除已选中的 ${ids.length} 个环境及其本地用户目录？此操作不可撤销。`,
          { okText: `删除 ${ids.length} 个环境`, danger: true }
        );
        if (!ok) return;
      }
      const res = await api('/api/profiles/batch', { method: 'POST', body: JSON.stringify(payload) });
      toast(`批量操作已执行：处理 ${res.count} 个环境`);
      if (action === 'delete') state.selectedIds.clear();
      setTimeout(loadAll, 600);
    } catch (err) {
      toast(err.message, 'err');
    }
  });

  // Sidebar Operations: Collisions, Export, Import, Settings
  $('#btnCollisions').addEventListener('click', async () => {
    try {
      const res = await api('/api/profiles/collisions');
      if (res.ok) {
        const canvasNote = res.auditedCanvasCount > 0
          ? `，其中 ${res.auditedCanvasCount} 个已自检环境无重复 Canvas 哈希`
          : '（尚未有已自检环境的 Canvas 记录）';
        toast(`碰撞体检通过：已扫描 ${res.checkedProfiles} 个环境，无重复 Seed${canvasNote}`);
      } else {
        const lines = [];
        if (res.duplicateSeeds.length) {
          lines.push(`• 重复 Seed (${res.duplicateSeeds.length} 组)：`);
          for (const g of res.duplicateSeeds) {
            lines.push(`  ${g.seed}  →  ${g.profiles.map((p) => p.name).join('、')}`);
          }
        }
        if (res.duplicateCanvas.length) {
          lines.push(`• 重复 Canvas 哈希 (${res.duplicateCanvas.length} 组)：`);
          for (const g of res.duplicateCanvas) {
            lines.push(`  ${g.hash}  →  ${g.profiles.map((p) => p.name).join('、')}`);
          }
        }
        await uiAlert('发现指纹碰撞风险', lines.join('\n'), '我知道了');
      }
    } catch (err) {
      toast(err.message, 'err');
    }
  });

  $('#btnExport').addEventListener('click', async () => {
    try {
      const choice = await uiConfirm(
        '导出环境配置 JSON',
        '请选择导出方式：\n•「脱敏导出」会自动隐藏代理串中的账号密码（推荐备份/分享）\n•「完整导出」将原样保留代理认证信息',
        { okText: '脱敏导出（推荐）', cancelText: '完整导出', returnChoice: true }
      );
      if (choice === 'dismiss') return;
      const redact = choice === 'ok';
      const data = await api(`/api/profiles/export?redactProxyAuth=${redact ? '1' : '0'}`);
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `fingerprint-profiles-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      toast(`已导出 ${data.profiles.length} 个环境配置（${redact ? '已脱敏' : '完整'}）`);
    } catch (err) {
      toast(err.message, 'err');
    }
  });

  $('#btnImport').addEventListener('click', () => $('#importFileInput').click());
  $('#importFileInput').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      const res = await api('/api/profiles/import', { method: 'POST', body: JSON.stringify(parsed) });
      toast(`成功导入 ${res.added} 个环境配置`);
      await loadAll();
      if (hasAnyProxyProfiles() && !state.isOffline) {
        checkAllProxyLatencies({ force: false, silent: true }).finally(() => scheduleNextLatencyRefresh());
      }
    } catch (err) {
      toast(`导入失败：${err.message}`, 'err');
    }
  });

  // Settings Modal
  $('#btnSettings').addEventListener('click', () => {
    const s = state.system?.settings || {};
    $('#settingsForm [name="binaryPath"]').value = s.binaryPath || '';
    $('#settingsForm [name="baseCdpPort"]').value = s.baseCdpPort || 19222;
    $('#settingsForm [name="proxyLatencyRefreshSec"]').value =
      s.proxyLatencyRefreshSec !== undefined ? s.proxyLatencyRefreshSec : state.latencyRefreshSec;
    $('#settingsForm [name="defaultStartupUrl"]').value = s.defaultStartupUrl || `${location.origin}/audit`;
    const bin = state.system?.binary || {};
    const buildTail = state.system?.buildStatus?.tail ? `\n\n最近编译日志：\n${state.system.buildStatus.tail}` : '';
    $('#binaryDetailBox').textContent =
      `检测路径：${bin.path || '-'}\n状态：${bin.found ? '就绪可用' : '未就绪'}\n架构详情：${bin.fileInfo || '-'}${buildTail}`;
    $('#settingsModal').classList.remove('hidden');
  });
  $('#btnCloseSettings').addEventListener('click', () => $('#settingsModal').classList.add('hidden'));
  $('#btnCancelSettings').addEventListener('click', () => $('#settingsModal').classList.add('hidden'));
  $('#settingsModal').addEventListener('click', (e) => {
    if (e.target === $('#settingsModal')) $('#settingsModal').classList.add('hidden');
  });
  $('#settingsForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const fd = new FormData($('#settingsForm'));
      const rawSecStr = String(fd.get('proxyLatencyRefreshSec') ?? '').trim();
      const rawSec = rawSecStr === '' ? 600 : Number(rawSecStr);
      const proxyLatencyRefreshSec = Number.isFinite(rawSec) ? (rawSec <= 0 ? 0 : Math.min(3600, Math.max(10, Math.round(rawSec)))) : 600;
      state.system = await api('/api/settings', {
        method: 'PUT',
        body: JSON.stringify({
          binaryPath: fd.get('binaryPath'),
          baseCdpPort: Number(fd.get('baseCdpPort') || 19222),
          defaultStartupUrl: fd.get('defaultStartupUrl'),
          proxyLatencyRefreshSec,
        }),
      });
      state.latencyRefreshSec = state.system.settings?.proxyLatencyRefreshSec ?? proxyLatencyRefreshSec;
      localStorage.setItem('fp_latency_refresh_sec', String(state.latencyRefreshSec));
      renderSystem();
      renderLatencyControlBar();
      scheduleNextLatencyRefresh();
      $('#settingsModal').classList.add('hidden');
      toast('全局设置已保存');
    } catch (err) {
      toast(err.message, 'err');
    }
  });

  // Logs Drawer
  $('#btnCloseLogs').addEventListener('click', closeLogsDrawer);
  $('#logsDrawerBackdrop').addEventListener('click', (e) => {
    if (e.target === $('#logsDrawerBackdrop')) closeLogsDrawer();
  });
  $('#btnCopyCmd').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText($('#cmdPreview').textContent);
      toast('已复制完整启动命令');
    } catch {
      toast('复制失败，请手动选中复制', 'err');
    }
  });

  // Close menus on outside click & Global shortcuts (Cmd+K, Esc)
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.menu-wrap')) closeAllMenus();
  });

  document.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      const input = $('#searchInput');
      input.focus();
      input.select();
      return;
    }
    if (e.key === 'Escape') {
      if (activeDialogCleanup) {
        activeDialogCleanup('dismiss');
        return;
      }
      if (!$('#profileDrawerBackdrop').classList.contains('hidden')) {
        closeProfileDrawer();
        return;
      }
      if (!$('#logsDrawerBackdrop').classList.contains('hidden')) {
        closeLogsDrawer();
        return;
      }
      if (!$('#settingsModal').classList.contains('hidden')) {
        $('#settingsModal').classList.add('hidden');
        return;
      }
      closeAllMenus();
    }
  });
}

/* ==========================================================================
   SSE Live Updates & Initialization
   ========================================================================== */
function scheduleSseLoadAll() {
  if (state.sseRefreshTimer) clearTimeout(state.sseRefreshTimer);
  state.sseRefreshTimer = setTimeout(() => {
    state.sseRefreshTimer = null;
    loadAll({ silentIfMenuOpen: true }).catch(() => {});
  }, 180);
}

function initSse() {
  const es = new EventSource('/api/events');
  es.addEventListener('status', () => scheduleSseLoadAll());
  es.addEventListener('audit', () => scheduleSseLoadAll());
  es.addEventListener('proxy-latency', (ev) => {
    try {
      const { proxyHash, result } = JSON.parse(ev.data);
      if (!proxyHash || !result) return;
      state.checkingHashes.delete(proxyHash);
      mergeLatencyResult(proxyHash, result);
      patchLatencySlotsByPredicate((p) => p.proxyHash === proxyHash);
    } catch {}
  });
  es.addEventListener('log', (ev) => {
    try {
      const { profileId, line } = JSON.parse(ev.data);
      if (state.activeLogProfileId === profileId) {
        const box = $('#logOutput');
        if (box.textContent.startsWith('暂无运行日志')) box.textContent = '';
        const lines = box.textContent ? box.textContent.split('\n') : [];
        lines.push(String(line));
        if (lines.length > 300) lines.splice(0, lines.length - 300);
        box.textContent = lines.join('\n');
        box.scrollTop = box.scrollHeight;
      }
    } catch {}
  });
}

applyTheme(localStorage.getItem('fp_theme') || 'dark');
initColorSwatches();
bindEvents();
initSse();
loadAll().catch((err) => toast(err.message, 'err'));

setInterval(() => {
  if (!document.hidden) loadAll({ silentIfMenuOpen: true }).catch(() => {});
}, 15000);

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    clearLatencyTimer();
    return;
  }
  loadAll({ silentIfMenuOpen: true }).catch(() => {});
  if (state.latencyRefreshSec > 0 && hasAnyProxyProfiles() && !state.isOffline) {
    const elapsed = Date.now() - state.lastLatencyBatchAt;
    const intervalMs = state.latencyRefreshSec * 1000;
    if (elapsed >= intervalMs) {
      checkAllProxyLatencies({ force: false, silent: true }).finally(() => scheduleNextLatencyRefresh());
    } else {
      scheduleNextLatencyRefresh(intervalMs - elapsed);
    }
  }
});

window.addEventListener('offline', () => {
  state.isOffline = true;
  clearLatencyTimer();
  renderLatencyControlBar();
});

window.addEventListener('online', () => {
  state.isOffline = false;
  renderLatencyControlBar();
  if (state.latencyRefreshSec > 0 && hasAnyProxyProfiles() && !document.hidden) {
    checkAllProxyLatencies({ force: false, silent: true }).finally(() => scheduleNextLatencyRefresh());
  }
});
