# ChromeFingerPrinter · Fingerprint Chromium Studio

[![Chromium](https://img.shields.io/badge/Chromium-148.0.7778.215-4285F4?logo=googlechrome&logoColor=white)](https://www.chromium.org/)
[![Platform](https://img.shields.io/badge/Platform-Windows%20x64%20%7C%20macOS%20arm64-111827)](#平台支持矩阵)
[![Release](https://img.shields.io/badge/Release-v148.0.7778.215%20(Win64%20%7C%20macOS%20arm64)-2563EB?logo=github)](https://github.com/lhp462/ChromeFingerPrinter/releases/tag/v148.0.7778.215)
[![Node.js](https://img.shields.io/badge/WebUI-Node.js%20%E2%89%A5%2022%20(%E9%9B%B6%E4%BE%9D%E8%B5%96)-339933?logo=nodedotjs&logoColor=white)](#3-webui-管理控制台)
[![Audit](https://img.shields.io/badge/Audit%20Lab-140%2F140%20PASS%20(28%C3%975)-10B981)](#自动化测试与红队实测报告)

**ChromeFingerPrinter** 是一套面向 **Windows (`x64`) 与 macOS Apple Silicon (`arm64`)** 深度定制的 **C++ 内核级反检测指纹浏览器套件**。区别于基于扩展或页面脚本注入的方案，本项目将全部指纹一致性与反测谎逻辑下沉至 Chromium 148 的 Blink / V8 / Content / Embedder C++ 源码层，并配套零依赖桌面级 WebUI 多环境控制面、内置认证代理免密中转与 28 项全栈自检实验室。

- **开箱即用**：[Releases v148.0.7778.215](https://github.com/lhp462/ChromeFingerPrinter/releases/tag/v148.0.7778.215) 已提供实测通过全量审计与 **13 类红队对抗探测**的 **macOS Apple Silicon (`arm64`)**（最新 `b7f62a9`，**140/140 PASS**）与 **Windows x64**（`d3c25d6`，**135/135 PASS**）便携预编译内核，解压到仓库根目录即可被 WebUI 自动识别。
- **双端同源**：同一套 C++ 内核覆盖补丁（`scripts/src_overlay/` 73 个文件 + `scripts/apply-windows-patches.py --platform common|windows`）与同一套 WebUI 控制面同时支持 Windows 与 macOS，且支持双向跨操作系统伪装（Windows 宿主机伪装 macOS / Linux，macOS 宿主机伪装 Windows / Linux）。
- **零侵入抗测谎**：零 JS 注入、零原型链污染、主线程 / 同源与 Srcdoc Iframe / Web Worker / OffscreenCanvas / HTTP Client Hints 全链路严格一致。

---

## 目录

- [平台支持矩阵](#平台支持矩阵)
- [系统架构](#系统架构)
- [快速开始（使用预编译内核）](#快速开始使用预编译内核)
- [核心技术能力](#核心技术能力)
  - [1. C++ 内核级指纹隔离与抗测谎](#1-c-内核级指纹隔离与抗测谎)
  - [2. 网络、代理中转与免 TUN 防泄露](#2-网络代理中转与免-tun-防泄露)
  - [3. WebUI 管理控制台](#3-webui-管理控制台)
- [从源码构建](#从源码构建)
  - [Windows 10/11 (x64 / arm64)](#windows-1011-x64--arm64)
  - [macOS Apple Silicon (arm64)](#macos-apple-silicon-arm64)
- [自动化测试与红队实测报告](#自动化测试与红队实测报告)
- [内核命令行参数参考](#内核命令行参数参考)
- [WebUI HTTP & SSE API 参考](#webui-http--sse-api-参考)
- [仓库目录结构](#仓库目录结构)
- [常见问题排查 (FAQ)](#常见问题排查-faq)
- [合规与安全声明](#合规与安全声明)

---

## 平台支持矩阵

| 能力模块 | Windows 10/11 (`x64`) | macOS Apple Silicon (`arm64`) |
| :--- | :--- | :--- |
| **预编译便携内核** | ✅ [v148.0.7778.215 Win64 ZIP](https://github.com/lhp462/ChromeFingerPrinter/releases/tag/v148.0.7778.215) | ✅ [v148.0.7778.215 macOS arm64 ZIP](https://github.com/lhp462/ChromeFingerPrinter/releases/tag/v148.0.7778.215) |
| **源码自动化构建** | ✅ `scripts/build-windows-x64.ps1` + `apply-windows-patches.py --platform windows` | ✅ `scripts/build-macos-arm64.sh` + `apply-windows-patches.py --platform common` |
| **原生 & 跨 OS 伪装** | Windows 原生 / 触屏笔记本 / 伪装 macOS / 伪装 Linux | macOS 原生 / 伪装 Windows / 伪装 Linux |
| **WebUI 架构检测** | 纯 Node PE32/PE32+ 文件头解析（`x64`/`arm64`/`x86`） | `file` 命令 Mach-O 架构识别（`arm64`/`x86_64`） |
| **进程树监控 & 重连** | PowerShell `Get-CimInstance Win32_Process` | `ps -axww` 进程树解析 |
| **窗口置顶 / 网格平铺** | Win32 `EnumWindows` + `SPI_GETWORKAREA` / DPI + CDP | `osascript` (JXA / AppleScript) + CDP |
| **优雅关闭 & 清理** | CDP `Browser.close` → `taskkill /T /F` + 文件锁重试清理 | CDP `Browser.close` → `SIGTERM` / `SIGKILL` |
| **全量审计 & 红队测试** | ✅ **135/135 PASS (27×5)** · 13 类红队全绿（最新源码支持 28×5） | ✅ **140/140 PASS (28×5)** · 13 类红队 & 8 平台对抗全绿 |

---

## 系统架构

```mermaid
flowchart LR
    UI["WebUI 控制台<br/>http://127.0.0.1:17890<br/>Dark / Light · 卡片 & 表格视图"]
    SRV["Node.js 控制面 (零依赖 ESM)<br/>webui/server.mjs<br/>Win32 / macOS 双端系统适配"]
    LAT["204 端到端代理测速引擎<br/>webui/proxy-helper.mjs<br/>全局去重 · 并发限流 · 静默刷新"]
    RELAY["本地免密代理中转<br/>127.0.0.1:ephemeral<br/>SOCKS5 (RFC 1929) / HTTP Basic"]
    CHROME["定制 Chromium 148 内核<br/>Windows x64 / macOS arm64<br/>Embedder · Content · Blink · V8 C++ 补丁"]
    AUDIT["自检实验室 /audit<br/>28 项全栈一致性 & 抗测谎验证"]

    UI <-->|"REST API + SSE 实时事件流"| SRV
    SRV --> LAT
    SRV -->|"含账密代理自动拉起"| RELAY
    SRV -->|"spawn + 原生窗口染色 + CDP"| CHROME
    RELAY -.->|"远端域名解析隧道"| CHROME
    CHROME -->|"执行 28 项探针 + JSON 回传"| AUDIT
    AUDIT -->|"实时回写评分与详情"| SRV
```

---

## 快速开始（使用预编译内核）

### 前置要求
- **Node.js ≥ 22.0.0**（使用全局内置 `WebSocket`、`fetch`、`AbortSignal.timeout`，**无需 `npm install`**）
- **Windows 10/11 (x64)** 或 **macOS (Apple Silicon)**

### 第 1 步：克隆仓库并准备浏览器内核

```bash
git clone https://github.com/lhp462/ChromeFingerPrinter.git
cd ChromeFingerPrinter
```

- **Windows 用户（直接下载预编译版，免编译，可在任意 64 位 Windows 10/11 电脑直接运行）**：
  1. **注意：`git clone` 仅包含控制面与补丁源码，不包含 175 MB 浏览器本体**。请先前往 [Releases v148.0.7778.215](https://github.com/lhp462/ChromeFingerPrinter/releases/tag/v148.0.7778.215) 下载 `ChromeFingerPrinter-148.0.7778.215-win64.zip`（175.39 MB，包含最新全部 68 个 C++ 覆盖补丁与跨系统修复，静态 CRT 免安装，内含全部 76 个运行文件，请勿只单独复制 `chrome.exe`）。
  2. **解除 Windows 下载锁定**（避免 SmartScreen / Defender 拦截）：右键压缩包 → **属性** → 勾选 **「解除锁定 (Unblock)」** 后确定（或解压后在 PowerShell 执行 `Unblock-File -Path .\chrome-win64\*`）。
  3. 将压缩包**完整解压**到仓库根目录（推荐路径 `ChromeFingerPrinter\chrome-win64\chrome.exe`；若通过资源管理器「全部解压缩」生成嵌套目录如 `ChromeFingerPrinter-148.0.7778.215-win64\chrome-win64\chrome.exe`，新版 WebUI 同样会自动扫描识别）。
  4. 也可解压至任意目录，随后在 WebUI **「内核与全局设置」** 中填入 `chrome.exe` 或其所在目录路径（支持直接粘贴资源管理器带引号的路径）。

  > **SHA-256 校验值**：`9e35401754e515287135e08ec36a5b49ae871bc4c241e60148a6948c590f8091`

- **macOS Apple Silicon 用户（直接下载预编译版，免编译，仅支持 M1–M4 `arm64`）**：
  1. 前往 [Releases v148.0.7778.215](https://github.com/lhp462/ChromeFingerPrinter/releases/tag/v148.0.7778.215) 下载 `ChromeFingerPrinter-148.0.7778.215-macos-arm64.zip`（165.30 MB，包含最新 `b7f62a9` 全部 73 个 C++ 覆盖补丁与 8 大平台对抗加固，已 ad-hoc 签名并保留完整 `.app` 符号链接结构）。
  2. 将压缩包解压到仓库根目录（推荐 `ChromeFingerPrinter/chrome-macos-arm64/Chromium.app`，嵌套解压目录亦可自动识别）。
  3. **首次在另一台 Mac 上使用务必清除 Gatekeeper 下载隔离标记**（否则点击「启动」会被 macOS 静默 `SIGKILL` 拦截导致无窗口弹出）：
     ```bash
     xattr -cr chrome-macos-arm64/Chromium.app
     ```
  4. 也可拖入 `/Applications/Chromium.app` 或在 WebUI **「内核与全局设置」** 中直接填入 `.app` 路径；如需自行增量编译并重新打包，可在 Mac 宿主机执行 `./scripts/build-macos-arm64.sh overlay && JOBS=3 ./scripts/build-macos-arm64.sh compile && ./scripts/build-macos-arm64.sh package`。

  > **SHA-256 校验值**：`181e273b9aefcedeee275be0db3b63c60235cc2f18aa134c8e4626a917f5ac75`

### 第 2 步：启动 WebUI 管理台

```bash
node webui/server.mjs
# 或进入 webui 目录运行 npm start
```

启动后在浏览器访问：
- **管理控制台**：`http://127.0.0.1:17890/`
- **28 项自检实验室**：`http://127.0.0.1:17890/audit`

> 可通过环境变量 `HOST`（默认 `127.0.0.1`，仅限本机回环地址）与 `PORT`（默认 `17890`）自定义监听地址与端口。WebUI 启动后会自动检测内核路径与 PE/Mach-O 架构，并对所有请求执行本机 `Host` 校验与同源 CSRF 防护。

### 第 3 步：创建环境并运行自检

1. 点击右上角 **「新建环境」**，按需选择预设模板（`Windows 11 Chrome` / `Windows 11 Edge` / `Win 11 触屏笔记本` / `macOS M3 Pro` / `macOS M4` / `Linux Chrome`），系统会自动按当前宿主机生成合理的默认配置。
2. 如需配置代理，在 **「网络与防泄露」** 标签页填入代理地址（支持 `socks5://user:pass@host:port` / `http://...`），点击 **「探测出口 IP」** 或开启 **「启动前自动按代理出口同步地理/时区/WebRTC」**（`autoSyncProxyGeo`）自动对齐区域参数；**「本机 Widevine CDM 自动挂载」**（`autoMountWidevine`）默认开启，自动复用宿主机浏览器 Widevine 组件。
3. 保存后点击 **「启动并自检」**，浏览器将自动打开 `/audit` 完成 28 项全栈检测并把评分回传至控制台卡片。

---

## 核心技术能力

### 1. C++ 内核级指纹隔离与抗测谎

所有伪装与噪声注入均位于 Chromium C++ 内核层（`scripts/src_overlay/` 73 个覆盖文件 + `scripts/apply-windows-patches.py --platform common|windows` 集成补丁），**完全不向页面注入 JS**：
- `Function.prototype.toString.call(...)` 全部返回原生 `[native code]`；
- `navigator` / `screen` 实例无额外自有属性，`Element.prototype` 无 `fakeShadowRoot` 等非标暴露。

| 维度 | 核心机制与实测表现 |
| :--- | :--- |
| **身份 / UA / Client Hints 全栈同步** | `navigator.userAgent`、`navigator.platform`、`navigator.userAgentData`（含高熵 `architecture` / `bitness` / `platformVersion` / `fullVersionList`）、HTTP `Sec-CH-UA*` / `Sec-CH-DPR` / `DPR` / `Device-Memory` 与 Web Worker、Iframe **100% 同步**；Edge 自定义版本号时同步对齐 `Chrome/<major>`；`Intl` 默认 Locale 与 `--lang` / `--accept-lang` 跨进程同步。 |
| **Canvas 2D 确定性微扰 + 抗测谎** | 基于 `seed` 的不透明像素（`a == 255`）AA 内点与字形边缘幂等 LSB 投影，借助子区 4 边邻域条带消除 `ImageEncoder` 冗余加噪，保证 `getImageData`、子区域裁切、`toDataURL`、`toBlob`、`OffscreenCanvas.convertToBlob`、`createImageBitmap` 及 `toDataURL → drawImage` 二次回绘 **0 字节差异**，同时在**不透明与透明背景**下均产生独立且确定性的跨种子哈希；纯色与相邻双色 `fillRect` 边界 0 篡改；`putImageData` 已知像素回环 0 差异；`measureText` 精确整数宽度保真。 |
| **WebGL 1/2 & PBO 深度防护** | 内置跨平台自洽硬件库（Apple Silicon M1–M4 Metal、Windows D3D11 Intel/NVIDIA/AMD、Linux Mesa OpenGL，由 `scripts/gen_optimized_webgl_config.py` 生成）；WebGL2 `PIXEL_PACK_BUFFER`（`readPixels` → `getBufferSubData` / `copyBufferSubData` / 行切片）与 CPU `readPixels` **0 字节差异**；双向封堵 `WEBGL_debug_shaders` 中的 Metal 源码与 HLSL（`SV_Position`/`cbuffer`/`dx_Position`）泄露；跨 OS WebGL 扩展严格对齐实机 ANGLE 行为（伪装 Windows/Linux 隐藏 ASTC/ETC，伪装 Linux 隐藏 `NV_shader_noperspective_interpolation`/`OVR_multiview2`，伪装 macOS 保留 ANGLE Metal 原生扩展并隐藏 `OVR_multiview2`）及可变 GL 状态保护。 |
| **WebGPU 跨系统对齐** | `GPUAdapter.info` 与 `GPUDevice.adapterInfo` 严格一致；按 Dawn `PhysicalDeviceMTL.mm` 双向校准 `subgroupMinSize` / `subgroupMaxSize`（Apple Silicon Metal 对齐 `32..32`，非 Apple Metal 对齐 `4..64`；macOS → Windows/Linux 按 NVIDIA/AMD/Intel 反向对齐）并在 `requestDevice()` 强制钳制伪装上限；在 macOS 伪装 Windows/Linux 时屏蔽 `texture-compression-astc` / `etc2`；完整保留真实 WebGPU Compute Shader 执行能力。 |
| **双向跨系统字体、CSS 系统字体与 Emoji ZWJ** | 跨 OS 模拟时启用目标系统字体白名单并**大小写不敏感**阻断宿主机独占字体（解决 `'arial'`/`'segoe ui'` 大小写绕过）；按 seed 轮转规范槽位避免同族字体度量碰撞；模拟真实 macOS CoreText `@font-face local()` 语义（拒绝纯族名 `PingFang SC`/`Menlo`，放行 PostScript 名 `PingFangSC-Regular`/`Menlo-Regular`）且仅将 `BlinkMacSystemFont`（不含 Safari 专属 `-apple-system`）映射到 `system-ui`；CSS `font: menu / small-caption / status-bar / caption` 三系统自动对齐（Win `Segoe UI 12px` / macOS `Arial 16px` / Linux `DejaVu Sans 16px`）；macOS 跨 OS 模式下通过 `kLastResort` 保留复合 Emoji ZWJ（如 `❤️‍🔥`）不拆字；Linux 伪装彻底隔离微软核心 Web 字体并将泛族映射至 `DejaVu`；`window.queryLocalFonts()` 零宿主机泄露且中文/Unicode 零方块缺字。 |
| **Audio / ClientRects / 媒体编解码 / 滚动条 / 系统色** | `OfflineAudioContext` 对 `ConstantSourceNode` 直流信号 0 篡改（抗测谎），真实音频波形注入基于 seed 的确定性微扰；实时 `AudioContext.baseLatency` 按目标 OS 对齐；ClientRects 噪声按 Blink `LayoutUnit`（`1/64px`）量化且整数对齐盒严格 0 漂移，旋转/小数盒保持 `Element === Range` 与跨种子差异；macOS 伪装 Win/Linux 自动隐藏 VideoToolbox HEVC / WebRTC `video/H265` 并在授权后按目标系统清洗 `mediaDevices` 设备标签；跨 OS 滚动条（`ScrollbarThemeFluent` + `Aura` 伪装 macOS 强制 `0px`）与真实 Chromium 148 CSS 系统色三系统双向对齐。 |
| **屏幕 / 触控屏与触控板 / 色域 / 语音** | `screen`、`outerWidth/Height >= innerWidth/Height`、`CSS matchMedia`（`device-width` / `resolution` / `color-gamut` / `pointer` / `any-pointer` / `hover`）全链路一致；`--fingerprint-max-touch-points=<0..20>` 完整支持 **Windows 触屏/触控板笔记本**（`10` 点触控 + `'ontouchstart' in window === true` + `pointer: fine` + `any-pointer: coarse`），伪装 macOS 自动归零并关闭 `ontouchstart`；`speechSynthesis.getVoices()` 三系统双向隔离且对齐真实 Chrome 异步加载时序（首次同步返回 `[]` 后单次触发 `voiceschanged`）；Battery API 生命周期防泄露；Geolocation 原生响应 `--fingerprint-location` 并清除缓存旧坐标。 |
| **V8 Inspector / CDP 隐蔽性** | V8 Inspector `value-mirror.cc` 在序列化 `Error` 时无副作用检测 `Error.prepareStackTrace`、拦截 `Proxy` 原型链与描述符错误回退，默认免疫 Brotector / Rebrowser 的 `console.debug(new Error())` 栈陷阱；Windows 与 macOS 均通过 `RendererMain` 早期初始化支持 `--stealth-cdp`。 |

---

### 2. 网络、代理中转与免 TUN 防泄露

- **内置认证代理免密中转（`webui/proxy-helper.mjs`）**：Chromium 原生 `--proxy-server` 不支持 `socks5://user:pass@host:port`。启动带账密代理的环境时，控制面自动在 `127.0.0.1` 随机端口拉起本地中转（支持 SOCKS5 RFC 1929 鉴权与 HTTP Basic `Proxy-Authorization`，全程保持 `ATYP=0x03` 远端域名解析），进程退出自动回收。
- **方式 2（推荐默认 · 免 TUN 零泄露）**：
  - `--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1, EXCLUDE localhost` 阻断本地 DNS 泄露；
  - `--disable-quic` 阻断 HTTP/3 UDP 直连绕过；
  - `--force-webrtc-ip-handling-policy=disable_non_proxied_udp` 阻断非代理 UDP 真实 IP 泄露。
- **方式 3（可选增强 · 内核级 WebRTC 出口 IP 伪装）**：
  - 在方式 2 基础上，通过 `--fingerprint-webrtc-ip=<IP>` 在 Blink `RTCPeerConnection` 层合成与当前代理出口一致的 `srflx` 候选与 SDP（无真实 LAN/WAN IP 泄露）；留空时由控制面在启动前自动通过代理探测出口 IP。
- **204 端到端代理延迟静默监控**：
  - 通过代理隧道发起轻量 HTTP `204` 探测（主 `www.gstatic.com/generate_204`，备 `cp.cloudflare.com/generate_204`，单次约 60 B），对本机回环代理（如 Clash/Mihomo `127.0.0.1:7890`）也能测得真实端到端 RTT；
  - 默认每 10 分钟后台静默刷新（支持 `1m / 5m / 10m / 30m / 关闭`），共享代理全局去重、最大 5 并发限流、凭据严格脱敏与防竞态串写。

---

### 3. WebUI 管理控制台

纯原生 HTML / CSS / ESM 实现（零前端构建、零 CDN、零 `node_modules`）：
- **双主题 & 双视图**：Obsidian Dark 深色 / Clean Light 浅色切换，卡片视图 / 紧凑表格视图、`Ctrl+K`（macOS 为 `⌘K`）全局搜索、分组侧栏与批量操作（批量启动 / 停止 / 自检 / 改分组 / 删除）。
- **多开窗口辨识与编排**：利用 Chromium 原生 Profile 主题色与 `[#序号] 环境名` 标题标识区分窗口（零网页指纹面）；运行中 Dock 实时展示进程树内存、CPU%、打开页签直达切换；支持一键网格平铺、窗口置顶聚焦、批量打开网址与省内存多开模式。
- **体检与安全防护**：内置实时指纹一致性 Linter、全局 Seed / Canvas 碰撞扫描、配置导入与代理账密脱敏导出；服务端强制全路由本机 `Host` 校验防 DNS Rebinding、同源 `Origin` / `Referer` / `Sec-Fetch-Site` + `Content-Type: application/json` CSRF 校验、浏览器路径白名单、危险启动参数拦截（导入 JSON 自动剥离 `customArgs`）、文件锁原子写入、命令预览单引号转义及代理凭据全链路脱敏。

---

## 从源码构建

### Windows 10/11 (x64 / arm64)

> 本流程已在 **Windows 11 (26300) + AMD Ryzen 7 9800X3D + 32 GB RAM + Visual Studio 2022 Build Tools (17.14 / MSVC 14.44)** 无管理员权限环境下完整跑通。

#### 1. 环境准备
- **Visual Studio 2022**（Community / Professional / Build Tools 均可），需勾选：
  - **使用 C++ 的桌面开发**（MSVC v143）
  - **Windows 11 SDK (`10.0.26100.0`)**
  - **适用于最新 v143 生成工具的 C++ ATL (x86 和 x64)**（若本机未安装 ATL，`scripts/apply-windows-patches.py` 也支持通过 `EXTRA_ATLMFC_DIR` 注入免管理员解压的官方 ATL 目录）
- **Python 3.11+**（确保 `python` 命令可用，不要使用微软商店空别名 `WindowsApps\python3.exe`）
- **Node.js ≥ 22**、**Git**、**7-Zip**（便携版亦可）
- **磁盘空间 ≥ 100 GB**（推荐开启 Windows 长路径 `LongPathsEnabled = 1`），**内存 ≥ 16 GB**（推荐 32 GB）

#### 2. 拉取上游源码与 Windows 工具链

```powershell
# 1. 克隆 ungoogled-chromium-windows（含 ungoogled-chromium 子模块）到 windows-build/
git clone --recurse-submodules --branch 148.0.7778.215-1.1 `
  https://github.com/ungoogled-software/ungoogled-chromium-windows.git windows-build

# 2. 下载并校验 Chromium 148.0.7778.215 源码包及 Windows LLVM / Rust / Ninja / Git 工具链
python windows-build\ungoogled-chromium\utils\downloads.py retrieve `
  -i windows-build\ungoogled-chromium\downloads.ini `
  -i windows-build\downloads.ini `
  -c windows-build\build\download_cache
python windows-build\ungoogled-chromium\utils\downloads.py check `
  -i windows-build\ungoogled-chromium\downloads.ini `
  -i windows-build\downloads.ini `
  -c windows-build\build\download_cache

# 3. 解压源码与工具链到 windows-build\build\src
python windows-build\ungoogled-chromium\utils\downloads.py unpack `
  -i windows-build\ungoogled-chromium\downloads.ini `
  -c windows-build\build\download_cache windows-build\build\src
python windows-build\ungoogled-chromium\utils\downloads.py unpack `
  -i windows-build\downloads.ini `
  -c windows-build\build\download_cache windows-build\build\src
```

> 若未开启管理员/开发者模式，7-Zip 解压 `-lite.tar.xz` 内的非 Windows 符号链接会返回退出码 2（所有实际文件均已正常解出，可忽略符号链接警告并继续）。

#### 3. 执行一键适配与编译脚本

```powershell
# 全流程：prepare(裁剪/上游补丁/域名替换/rust-toolchain合并/v8 test-torque补齐/无BOM args.gn)
#        -> overlay(按内容差异增量同步 73 个 C++ 覆盖文件 + apply-windows-patches.py --platform windows)
#        -> gn(自举 gn.exe / gn gen / 编译 bindgen.exe)
#        -> compile(调用内置 ninja.exe 编译 chrome.exe)
.\scripts\build-windows-x64.ps1 -Phase all

# 日常修改 C++ overlay 后增量编译（修改普通 .cc 文件仅需约 30 秒）：
.\scripts\build-windows-x64.ps1 -Phase overlay
.\scripts\build-windows-x64.ps1 -Phase compile -Jobs 12

# 一键按 Chromium FILES.cfg 打包便携 Win64 ZIP 与 SHA-256（输出至 dist/）：
.\scripts\build-windows-x64.ps1 -Phase package
```

> **Windows 构建细节（已全部集成至脚本，无需手工处理）**：
> - 自动通过 `vswhere.exe` 定位 VS 2022（兼容 `Program Files (x86)\...\BuildTools`）并注入 `vs2022_install`、`DEPOT_TOOLS_WIN_TOOLCHAIN=0` 与 `vcvars64.bat`；
> - `args.gn` 以 **UTF-8 无 BOM** 写入（规避 PowerShell 5.1 `Set-Content -Encoding UTF8` 写入 BOM 导致 `gn` 报错）；
> - 自动生成 `python3.cmd` shim 并向 `gn gen` 传入 `--script-executable`，彻底绕过 Windows Store `python3.exe` 占位符；
> - 若使用 Chromium `-lite` 源码包导致 `v8/test/torque/test-torque.tq` 缺失，自动按 `DEPS` 中的 `v8_revision` 精确补齐；
> - 若本机缺少 Windows Debugging Tools（`dbghelp.dll`），自动回退至 `App Certification Kit` / `System32`；
> - 并发控制：16 GB 内存建议 `-Jobs 3`，32 GB 内存建议 `-Jobs 6~12`（编译重型 Blink 单元时单进程 `clang-cl` 约占 2–2.5 GB 内存）。

---

### macOS Apple Silicon (arm64)

#### 1. 环境准备
- macOS（Apple Silicon `arm64`），已安装 Xcode / Command Line Tools、Python 3、Homebrew、`depot_tools`
- 建议可用磁盘空间 ≥ 80 GB、内存 ≥ 16 GB

#### 2. 构建步骤

1. 将上游 `ungoogled-chromium-macos`（含 `ungoogled-chromium` 子模块）准备在 `macos-build/`，并将 Chromium `148.0.7778.215` 源码解压至 `macos-build/build/src`。
2. 可选：重新生成 WebGL / WebGPU 跨平台硬件参数表：
   ```bash
   python3 scripts/gen_optimized_webgl_config.py scripts/src_overlay/components/ungoogled/webgl_config_data.h
   ```
3. 执行全量或增量构建与便携打包：
   ```bash
   # 全流程：prepare -> overlay(增量同步 73 个覆盖文件 + apply-windows-patches.py --platform common) -> gn -> compile & ad-hoc 签名 -> package(生成 dist/*.zip)
   ./scripts/build-macos-arm64.sh all

   # 日常增量编译与重新打包便携 ZIP：
   ./scripts/build-macos-arm64.sh overlay
   ./scripts/build-macos-arm64.sh compile
   ./scripts/build-macos-arm64.sh package
   ```

> **16–18 GB 内存 Mac 防卡顿提示**：`build-macos-arm64.sh` 默认使用 `JOBS=3` + `nice -n 15` 并在 `out/Default/` 自动写入 `.metadata_never_index` 屏蔽 Spotlight 索引；32 GB+ 机型可通过 `JOBS=6 ./scripts/build-macos-arm64.sh compile` 加速。

---

## 自动化测试与红队实测报告

### 1. 运行 28 项 × 5 场景全量回归测试（`verify-chromium.mjs`）

先启动 WebUI 控制面（`node webui/server.mjs`），再执行：

```bash
node scripts/verify-chromium.mjs
# macOS / Linux 指定便携版二进制：
CHROMIUM_BIN=./chrome-macos-arm64/Chromium.app/Contents/MacOS/Chromium node scripts/verify-chromium.mjs
```

```powershell
# Windows PowerShell 指定便携版二进制：
$env:CHROMIUM_BIN = ".\chrome-win64\chrome.exe"; node scripts/verify-chromium.mjs
```

**最新 Windows 11 x64 全量实测结果（135 / 135 全部通过，0 WARN / 0 FAIL）**：

| 场景 ID | 测试配置 | 实测结果 |
| :--- | :--- | :--- |
| `verify-windows-default` | Windows 默认（不传 `--fingerprint-platform`，验证默认跟随宿主机 D3D11 + 原生语音） | **`PASS=27, WARN=0, FAIL=0`** |
| `verify-macos-custom-screen` | Windows 跨系统伪装 macOS + 自定义 `1512×982@2x` + `Asia/Shanghai` + 负种子 `-424242` | **`PASS=27, WARN=0, FAIL=0`** |
| `verify-windows-spoof` | 显式 Windows 11 + Edge 品牌 + 非数字种子 `my-custom-seed-abc` + `1920×1080@1x` + `America/Los_Angeles` | **`PASS=27, WARN=0, FAIL=0`** |
| `verify-linux-spoof` | 跨系统伪装 Linux（Mesa OpenGL + Linux 字体白名单 + `UTC` + 0 触控） | **`PASS=27, WARN=0, FAIL=0`** |
| `verify-windows-touch-laptop` | Windows 11 触屏笔记本（`1504×1003@1.25x` + `10` 点触控 + 精密触控板双模式指针） | **`PASS=27, WARN=0, FAIL=0`** |

### 2. 运行 13 类红队反检测套件（`redteam-detect.mjs`）

```bash
node scripts/redteam-detect.mjs
```

> 脚本自动绑定随机空闲 CDP 端口并在全部探针完成后执行严格自动断言（任一异常将返回非 0 退出码）。

**Windows 11 宿主机最新实测摘要（`exit code: 0`）**：

| 红队对抗类别 | 关键探针指标 | Windows 原生场景 | Windows 伪装 macOS + `--stealth-cdp` |
| :--- | :--- | :--- | :--- |
| **原型链与属性完整性** | `Function.toString` / `navigator` & `screen` 自有键 / `fakeShadowRoot` | `pass: true`（0 异常） | `pass: true`（0 异常） |
| **Iframe Realm 一致性** | 主窗口 vs 同源 & `srcdoc` Iframe 全属性比对 | `diffs: []` | `diffs: []` |
| **Brotector / Rebrowser CDP 陷阱** | 实时 CDP 连接下 `Error.stack` / `prepareStackTrace` / 对象 getter | `pass: true`（全部 `false`） | `pass: true`（全部 `false`） |
| **Canvas 2D 高级测谎** | `putImageData` 回环 / 纯色 / `toDataURL` 重绘双加噪 / `createImageBitmap` | 全部 0 差异，`deterministic: true` | 全部 0 差异，`deterministic: true` |
| **WebGL2 PBO & Offscreen** | PBO `getBufferSubData` vs CPU `readPixels` / 主线程与 Offscreen 渲染器一致 | `pboVsCpuDiffs: 0` · RTX 3060 D3D11 | `pboVsCpuDiffs: 0` · Apple M3 Pro Metal |
| **WebGPU 深度对齐** | `adapter.info` === `device.adapterInfo` / ASTC / Compute Shader | `nvidia/ampere` (`32..128`) · `[7,10,13,16]` | `apple/metal-3` (`32..32`) · `[7,10,13,16]` |
| **跨系统字体嗅探** | `@font-face { src: local(...) }` + DOM 宽度测量 | 4 款 Win 字体 `true`，Mac 字体全 `false` | CoreText 语义：`PingFangSC-Regular`/`Menlo-Regular`/`Monaco`/`Lucida Grande`/`Helvetica Neue`/`Apple Color Emoji` `true`，纯族名 `PingFang SC`/`Menlo` 与 4 款 Win 字体全 `false`；`baseMono(1008.14) ≠ baseSans(1088.02)`，`menlo(987.75)` / `pingFang(864)` 独立可区分，中文/Unicode 零方块缺字 |
| **ClientRects 数学一致性** | `getBoundingClientRect` / `getClientRects[0]` / `Range` / 零点保护 | 全部 `true` | 全部 `true` |
| **Web Worker 深度同步** | Worker 内 UA / 高熵 CH / `Intl` / 时区 / Offscreen WebGL & WebGPU | 100% 与主线程一致 | 100% 与主线程一致 |
| **时区与夏令时 (DST)** | Jan vs Jul 偏移量与 `Intl` 本地化格式 | `America/Los_Angeles` (`480 / 420`) | `Asia/Shanghai` (`-480 / -480`) |
| **SpeechSynthesis 语音** | 跨平台语音隔离与异步加载 | 原生 Microsoft SAPI 语音（`sync: 0 / async: 3`） | 12 款 macOS 语音异步加载（`sync: 0 / async: 12`），0 Windows 泄露 |
| **WebRTC 深度防泄露** | ICE 候选 / `getStats()` / SDP | Mode 3 准确输出 `srflx 198.51.100.42`，0 局域网泄露 | Mode 2 `candidates: []`，0 真实 IP 泄露 |
| **跨系统样式 / 触控 / 字体大小写** | `Highlight` / `SelectedItem` / `maxTouchPoints` / `ontouchstart` / `outer>=inner` / 小写 `'arial'` / `BlinkMacSystemFont` | `Highlight: rgb(0, 120, 212)`，`caseInsensitiveArialMatch: true`，`outerGeInner: true` | `Highlight: rgba(128, 188, 254, 0.6)`，`SelectedItem: rgb(179, 215, 255)`，`maxTouchPoints: 0`，`ontouchstart: false`，`BlinkMacSystemFont === system-ui` 且 `-apple-system !== system-ui` |

---

## 内核命令行参数参考

### 身份与系统环境
| 参数 | 说明 | 示例 |
| :--- | :--- | :--- |
| `--fingerprint=<seed>` | 核心指纹种子（支持任意整数或字符串，内部 FNV/SplitMix 映射为 `uint64`） | `--fingerprint=2048917324` |
| `--fingerprint-platform=<os>` | 目标操作系统：`windows` / `macos` / `linux`（缺省跟随宿主机） | `--fingerprint-platform=macos` |
| `--fingerprint-platform-version=<ver>` | 目标系统版本号（同步至 Client Hints） | `--fingerprint-platform-version=27.0.0` |
| `--fingerprint-brand=<brand>` | 浏览器品牌：`Chrome` / `Edge` / `Opera` / `Vivaldi` / `Chromium` | `--fingerprint-brand=Edge` |
| `--fingerprint-brand-version=<ver>` | 可选，自定义品牌版本号 | `--fingerprint-brand-version=148.0.7778.215` |

### 硬件、屏幕与区域
| 参数 | 说明 | 示例 |
| :--- | :--- | :--- |
| `--fingerprint-hardware-concurrency=<n>` | 伪装逻辑 CPU 核心数（主线程 + Worker 同步） | `--fingerprint-hardware-concurrency=8` |
| `--fingerprint-screen-width=<px>` | 伪装屏幕宽度（同步 `screen`、`outerWidth`、`CSS matchMedia`） | `--fingerprint-screen-width=1920` |
| `--fingerprint-screen-height=<px>` | 伪装屏幕高度（同步 `screen`、`outerHeight`、`CSS matchMedia`） | `--fingerprint-screen-height=1080` |
| `--fingerprint-device-scale-factor=<dpr>` | 伪装 DPR（同步 `devicePixelRatio`、`Sec-CH-DPR`、`matchMedia`） | `--fingerprint-device-scale-factor=2` |
| `--fingerprint-max-touch-points=<n>` | 伪装触控点数（`0..20`）与 `pointer`/`any-pointer` 能力；缺省在伪装 macOS 时自动归 0，在 Windows/Linux 保留本机硬件；`10` 对应 Windows 触屏笔记本 | `--fingerprint-max-touch-points=10` |
| `--timezone=<iana>` | 强制 IANA 时区（同步 `Date`、`Intl`、Worker） | `--timezone=America/Los_Angeles` |
| `--lang=<bcp47>` | 界面语言与 ICU `Intl` 默认 Locale | `--lang=en-US` |
| `--accept-lang=<list>` | HTTP `Accept-Language` 与 `navigator.languages` | `--accept-lang=en-US,en` |
| `--fingerprint-location=<lat,lon,acc>` | Geolocation 伪装经纬度与精度（米） | `--fingerprint-location=34.0522,-118.2437,50` |

### 网络、WebRTC 与隐身控制
| 参数 | 说明 | 示例 |
| :--- | :--- | :--- |
| `--fingerprint-webrtc-ip=<ip>` | Mode 3 内核级 WebRTC `srflx` 公网出口 IP 伪装 | `--fingerprint-webrtc-ip=198.51.100.42` |
| `--force-webrtc-ip-handling-policy=disable_non_proxied_udp` | 阻断非代理 UDP 候选泄露真实 IP | 推荐常开 |
| `--stealth-cdp` | 启用严格静默 CDP Runtime 模式（Windows & macOS 均支持） | `--stealth-cdp` |
| `--disable-spoofing=<list>` | 逗号分隔关闭指定模块：`canvas,gpu,webgpu,audio,font,clientrects,screen,webrtc` | `--disable-spoofing=audio,font` |

---

## WebUI HTTP & SSE API 参考

默认监听 `http://127.0.0.1:17890`（全部 `/api/*` 均启用 `Host` 校验与同源 CSRF 防护）：

| 方法与路径 | 说明 |
| :--- | :--- |
| `GET /api/system` / `PUT /api/settings` | 读取宿主机信息、本地/便携内核架构与构建状态；更新内核路径、起始 CDP 端口、默认启动页及 `proxyLatencyRefreshSec` |
| `GET /api/profiles` / `POST /api/profiles` | 获取环境列表（含实时进程树内存/CPU%、CDP 页签、最近自检摘要、缓存 `proxyLatency`）；新建环境 |
| `GET/PUT/DELETE /api/profiles/:id` | 查询/更新/删除指定环境（`DELETE ?wipeData=1` 同步清除浏览器用户目录） |
| `GET /api/profiles/:id/logs` | 读取指定环境的实时运行日志流（上限保留最近记录） |
| `GET /api/profiles/:id/preview-cmd` | 生成脱敏后的安全单引号启动命令预览（含 `--` 分隔符，不含代理明文密码） |
| `POST /api/profiles/:id/{launch,stop,focus,open-audit,open-url,clone,wipe-data}` | 启动 / 优雅停止 / 窗口置顶 / 打开 28 项自检 / 打开网址 / 克隆 / 清空缓存目录 |
| `POST /api/profiles/batch` | 批量执行 `launch` / `stop` / `audit` / `group` / `delete` |
| `GET /api/profiles/collisions` | 检测所有环境的重复 Seed 与 Canvas 哈希碰撞（返回 `auditedCanvasCount`） |
| `GET /api/profiles/export` / `POST /api/profiles/import` | 导出配置 JSON（`?redactProxyAuth=1` 脱敏代理账密）/ 批量导入（自动剥离 `customArgs` 防注入） |
| `GET /api/echo-headers` | 回显真实 HTTP 请求头与 Client Hints（下发 `Accept-CH` 含 `Sec-CH-DPR` / `DPR`） |
| `GET/POST /api/audit-report` | 读取或回传自检实验室 28 项评分与详情报告（严格数值清洗） |
| `POST /api/proxy/probe` | 经由代理探测出口公网 IP、国家/城市与推荐时区 |
| `POST /api/proxy/latency/check` | 去重并发 204 测速（支持 `{ profileIds, force, minFreshMs }` 或单代理 `{ proxyServer }`） |
| `POST /api/windows/{tile,open-url}` | 一键网格平铺所有运行中窗口 / 批量打开网址 |
| `GET /api/events` | SSE 实时事件流：`status`、`log`、`audit`、`proxy-latency` |

---

## 仓库目录结构

```text
ChromeFingerPrinter/
├── README.md
├── .gitattributes                       # 强制 .sh/.py/.cc/.mjs LF、.ps1/.cmd CRLF 换行规范
├── .gitignore
├── scripts/
│   ├── build-windows-x64.ps1            # Windows x64/arm64 准备、增量 overlay、GN/bindgen、Ninja 编译与 FILES.cfg 便携打包
│   ├── apply-windows-patches.py         # 跨平台幂等集成补丁（--platform common|windows：头文件 / BUILD.gn / 滚动条 / 字体 / ATL）
│   ├── build-macos-arm64.sh             # macOS Apple Silicon 内存安全构建、overlay + common 补丁应用、ad-hoc 签名与打包脚本
│   ├── gen_optimized_webgl_config.py    # WebGL1/2 & WebGPU 跨平台硬件参数池生成器（含 SelectWebGLConfig）
│   ├── verify-chromium.mjs              # 28 项 × 5 场景自动化回归测试（140 项断言，双端自适应）
│   ├── redteam-detect.mjs               # 13 类红队反检测探测与严格自动断言套件（含实时 CDP 陷阱验证）
│   └── src_overlay/                     # 73 个 Chromium 148 C++ / GN 内核级覆盖源码文件
│       ├── components/                  # fingerprint_config / switches / webgl_config_data / user_agent_utils
│       ├── content/                     # Client Hints 同步 / renderer 进程开关透传与早期初始化
│       ├── third_party/blink/           # Canvas / WebGL2 PBO / WebGPU / Audio / Font / CSS SysFont / Media / Screen / WebRTC / Speech / Battery / Scrollbar
│       └── v8/src/inspector/            # V8 Inspector Error.prepareStackTrace & Proxy/Getter & --stealth-cdp 隐身防护
└── webui/
    ├── package.json                     # 零依赖 Node.js ≥ 22 ESM 配置
    ├── server.mjs                       # 跨平台控制面 HTTP/SSE 服务、安全防护、Widevine 自动挂载、Win32/macOS 窗口与进程树编排
    ├── proxy-helper.mjs                 # SOCKS5/HTTP(S) 认证代理中转、出口 IP/地理探测与 204 端到端测速引擎
    └── public/
        ├── index.html                   # WebUI 控制台主界面
        ├── app.js                       # 前端交互控制器（静默定时测速、双视图、双端默认预设、防 XSS）
        ├── styles.css                   # Obsidian Dark / Clean Light 主题样式
        └── audit.html                   # 28 项全栈指纹自检实验室
```

> 注：`chrome-win64/`、`chrome-macos-arm64/`、`Chromium.app/`、`dist/`、`windows-build/`、`macos-build/`、`linux-build/` 及 `webui/data/` 均已加入 `.gitignore`，不会被提交到 Git 仓库。预编译二进制请通过 [GitHub Releases](https://github.com/lhp462/ChromeFingerPrinter/releases) 获取。

---

## 常见问题排查 (FAQ)

- **在另一台电脑上点击「启动」没有弹出浏览器怎么办？**
  1. **确认已下载预编译内核且顶栏显示绿色「已就绪」**：`git clone` 仅包含源码与 WebUI，不包含 175 MB 浏览器内核。请从 [Releases v148.0.7778.215](https://github.com/lhp462/ChromeFingerPrinter/releases/tag/v148.0.7778.215) 下载对应系统的 ZIP 并**完整解压**（不要只复制单个 `chrome.exe`）。
  2. **确认已拉取最新代码（含 `windowsHide: false` 修复）**：旧版本 `server.mjs` 在 Windows 下会以隐藏模式启动主窗口；在另一台电脑执行 `git pull` 并重启 `node webui/server.mjs` 即可。
  3. **macOS 另一台电脑必须清除下载隔离标记**：浏览器下载的 ZIP 会带有 `com.apple.quarantine`，POSIX 启动时会被 Gatekeeper 静默 `SIGKILL` 杀掉，执行一次 `xattr -cr chrome-macos-arm64/Chromium.app` 即可（仅支持 Apple Silicon `arm64`，不支持 Intel Mac）。
  4. **Windows 另一台电脑如遇下载拦截**：对 ZIP 右键 → 属性勾选 **「解除锁定」**，或对解压目录执行 `Unblock-File -Path .\chrome-win64\*`。新版 WebUI 会在启动失败或 650ms 内异常退出时直接弹出红色错误提示及具体排查命令。
- **Windows 下下载预编译 ZIP 后需要安装 Visual C++ 运行库吗？**
  - 不需要。预编译内核采用静态 CRT (`/MT`) 编译并打包了完整的 Chromium 运行时文件，解压后直接运行即可。
- **使用 SOCKS5 代理且同时开启 Clash / Mihomo TUN 模式时，流量怎么走？**
  - Chromium 通过 `--proxy-server=socks5://...` 将应用层请求发往该 SOCKS5 代理；若该代理位于远端公网 IP，则到远端服务器的 TCP 连接会经过系统 TUN 路由（建议在 Clash 规则中将该代理服务器 IP 设为 `DIRECT` 避免套娃）。若关闭 TUN，本项目的 **方式 2** 已在内核与启动参数层阻断本地 DNS 与非代理 UDP/QUIC，可独立做到零泄露。
- **Windows 编译时提示 `atldef.h file not found`？**
  - 说明 Visual Studio 2022 未勾选 **C++ ATL** 组件。打开 Visual Studio Installer 安装 `适用于最新 v143 生成工具的 C++ ATL (x86 和 x64)` 即可；若无管理员权限，可将官方对应版本 ATL VSIX 解压至 `windows-build/tools/atlmfc/`，`build-windows-x64.ps1` 会自动通过 `EXTRA_ATLMFC_DIR` 注入。
- **Windows 编译 Blink 时出现 `LLVM ERROR: out of memory`？**
  - 编译单个 Blink core 文件时 `clang-cl` 峰值约 2–2.5 GB。若同时运行游戏或其他高内存程序，可通过 `.\scripts\build-windows-x64.ps1 -Phase compile -Jobs 6` 降低并发即可恢复增量编译（已编译的 `.obj` 会完整保留）。

---

## 合规与安全声明

本项目仅用于**浏览器指纹安全研究、隐私防护评估、自动化 QA 测试与多账号开发环境隔离**。请严格遵守所在地区法律法规与目标网站服务条款，切勿将本项目用于任何违规、欺诈或滥用场景。
