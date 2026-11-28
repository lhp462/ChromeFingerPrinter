# ChromeFingerPrinter · Fingerprint Chromium Studio

[![Chromium](https://img.shields.io/badge/Chromium-148.0.7778.215-4285F4?logo=googlechrome&logoColor=white)](https://www.chromium.org/)
[![Platform](https://img.shields.io/badge/macOS-Apple%20Silicon%20arm64-000000?logo=apple&logoColor=white)](#从源码构建-macos-apple-silicon)
[![Node.js](https://img.shields.io/badge/WebUI-Node.js%20%E2%89%A5%2020%20(%E9%9B%B6%E4%BE%9D%E8%B5%96)-339933?logo=nodedotjs&logoColor=white)](#webui-管理台与代理测速)
[![Audit](https://img.shields.io/badge/Self--Audit-81%2F81%20PASS%20(27%C3%973)-10B981)](#自检实验室与红队对抗测试)

一套面向 **macOS Apple Silicon (`arm64`)** 深度定制的 **C++ 内核级指纹浏览器套件**，包含：
- **Chromium 148 内核级指纹防护补丁集**（`scripts/src_overlay/` 共 59 个 C++/GN 源码覆盖文件），零 JS 注入、零原型链污染、主线程 / Iframe / Web Worker / OffscreenCanvas / HTTP Client Hints 全链路一致；
- **零外部依赖 Node.js WebUI 多环境管理台**（`webui/`），支持多开环境管理、原生窗口染色、内置认证代理免密中转、端到端代理延迟静默监控、CDP 窗口平铺与实时进程监控；
- **27 项端到端指纹自检实验室（`/audit`）** 与 **2025–2026 红队对抗探测套件**（`scripts/verify-chromium.mjs`、`scripts/redteam-detect.mjs`）。

---

## 目录

- [系统架构](#系统架构)
- [核心特性](#核心特性)
  - [1. C++ 内核级指纹一致性与抗测谎](#1-c-内核级指纹一致性与抗测谎)
  - [2. 网络、代理与免 TUN 防泄露体系](#2-网络代理与免-tun-防泄露体系)
  - [3. WebUI 管理台与代理延迟监控](#3-webui-管理台与代理延迟监控)
- [快速开始](#快速开始)
- [从源码构建 (macOS Apple Silicon)](#从源码构建-macos-apple-silicon)
- [自检实验室与红队对抗测试](#自检实验室与红队对抗测试)
- [内核命令行参数参考](#内核命令行参数参考)
- [WebUI HTTP & SSE API](#webui-http--sse-api)
- [仓库结构](#仓库结构)
- [常见问题与安全声明](#常见问题与安全声明)

---

## 系统架构

```mermaid
flowchart LR
    UI["WebUI 管理台<br/>http://127.0.0.1:17890<br/>(Obsidian Dark / Clean Light)"]
    SRV["Node.js 控制面<br/>webui/server.mjs"]
    LAT["端到端 204 代理测速引擎<br/>webui/proxy-helper.mjs<br/>去重 · 并发限流 · 静默定时刷新"]
    RELAY["本地免密代理中转<br/>127.0.0.1:ephemeral<br/>SOCKS5 / HTTP Basic Auth"]
    CHROME["自编译 Chromium 148 arm64<br/>59 个 C++ 内核覆盖补丁<br/>独立 user-data-dir + CDP 端口"]
    AUDIT["自检实验室 /audit<br/>27 项全栈一致与抗测谎检测"]

    UI <-->|"REST API + SSE 实时推送"| SRV
    SRV --> LAT
    SRV -->|"含账密代理自动拉起"| RELAY
    SRV -->|"spawn + 原生窗口染色"| CHROME
    RELAY -.->|"SOCKS5 / HTTP 隧道"| CHROME
    CHROME -->|"页面加载 + JSON 回传"| AUDIT
    AUDIT -->|"实时回写评分"| SRV
```

---

## 核心特性

### 1. C++ 内核级指纹一致性与抗测谎

所有伪装均在 Chromium Blink / V8 / Content / Embedder C++ 层实现，**完全不依赖页面脚本注入**，`Function.prototype.toString()` 均为原生 `[native code]`，且无 `Element.prototype.fakeShadowRoot` 等非标痕迹。

| 维度 | 实现细节与防护效果 |
| :--- | :--- |
| **身份与 Client Hints 全栈一致** | `navigator.userAgent`、`navigator.userAgentData`（含高熵 `getHighEntropyValues`）、HTTP `Sec-CH-UA*` / `Sec-CH-DPR` / `DPR` / `Device-Memory` 与 Web Worker、Iframe 100% 同步；Edge 品牌遵循规范精简版本号；`Intl.DateTimeFormat` / `Intl.NumberFormat` 默认 Locale 与 `--lang` 跨进程同步。 |
| **Canvas 2D 确定性微扰 + 抗测谎** | 基于 `seed` 的稀疏边缘奇偶量化扰动，`getImageData`、`toDataURL`、`toBlob`、`OffscreenCanvas.convertToBlob`、`createImageBitmap` 重绘**位级一致且防二次加噪**；纯色填充 0 篡改；针对 CreepJS/BrowserScan 已知像素回环测谎，**纯 `putImageData` → `getImageData` / `toDataURL` / `toBlob` 严格保持 0 字节篡改**，一旦发生真实光栅化绘制立即恢复确定性扰动。 |
| **WebGL / WebGL2 PBO 完整防护** | 内置去重自洽的 macOS（Apple Silicon M1–M4 Metal）/ Windows（D3D11 Intel/NVIDIA/AMD）/ Linux（Mesa OpenGL）硬件参数池（`scripts/gen_optimized_webgl_config.py`）；WebGL2 `PIXEL_PACK_BUFFER`（`readPixels` → `getBufferSubData` / `copyBufferSubData` / 行切片与换绑目标）与 CPU `readPixels` **0 字节差异**；封堵 `WEBGL_debug_shaders` 跨系统 Metal 源码泄露；移除非目标 OS 的 ASTC/ETC 压缩纹理扩展。 |
| **WebGPU 跨系统对齐** | `GPUAdapter.info` 与 `GPUDevice.adapterInfo` 严格一致；在 macOS 上模拟 Windows/Linux 时自动过滤 `texture-compression-astc` / `etc2` 并钳制 `maxColorAttachmentBytesPerSample` 等 Metal 特征上限，同时完整保留真实 WebGPU Compute Shader 执行能力。 |
| **跨系统字体隔离与 `local()` 兼容** | 跨 OS 模拟时启用目标系统字体白名单并彻底屏蔽宿主机独占字体（如 Windows 模拟下 `PingFang SC`、`Menlo`、`Monaco`、`Lucida Grande`、`BlinkMacSystemFont` 100% 不可见）；同时将目标 OS 字体（`Segoe UI`、`Consolas`、`Microsoft YaHei`、`Calibri`、`SimSun`）语义映射到独立字形，并修复 macOS CoreText 下 `@font-face { src: local("Microsoft YaHei") }` 的家族名解析。 |
| **Audio / ClientRects / 屏幕 / 硬件** | `OfflineAudioContext` 对 `ConstantSourceNode` 直流信号 0 篡改（抗测谎），真实波形注入基于 seed 的确定性微扰；实时 `AudioContext.baseLatency` 按目标 OS 对齐；`ClientRects` 保护 `position: fixed` 零点与根元素整数坐标且保证 `Range` / `Element` 数学自洽；跨系统模拟 Windows/Linux 时强制经典 `15px` 滚动条宽度；`screen.isExtended = false`、窗口外框边界钳制、`CSS matchMedia` 与 JS `screen` / `DPR` / `color-gamut` 同步；Battery API 防设备关联；SpeechSynthesis 语音列表按目标 OS 匹配；Geolocation 直接按 `--fingerprint-location` 响应。 |
| **V8 Inspector / CDP 隐蔽性** | 即使未开启 `--stealth-cdp`，V8 Inspector `value-mirror.cc` 在序列化 `Error` 对象时自动无副作用检测 `Error.prepareStackTrace` 及原型链 getter，彻底免疫 Brotector / Rebrowser 的 `console.debug(new Error())` 栈格式化陷阱，同时保留正常 DevTools 调试体验；需要极致隐蔽时可按环境勾选 `--stealth-cdp`。 |

---

### 2. 网络、代理与免 TUN 防泄露体系

- **内置认证代理免密中转**：Chromium 原生 `--proxy-server` 不支持带账密的 `socks5://user:pass@host:port`。启动此类环境时，控制面自动在 `127.0.0.1` 随机空闲端口拉起本地无认证中转（支持 SOCKS5 RFC 1929 与 HTTP Basic `Proxy-Authorization`，全程保留域名远端解析 `ATYP=0x03`），浏览器退出后自动回收。
- **方式 2（推荐默认 · 免 Clash TUN 零泄露）**：
  - 自动注入 `--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1, EXCLUDE localhost` 阻断本地 DNS 泄露；
  - 自动注入 `--disable-quic` 阻断 HTTP/3 UDP 直连绕过；
  - 自动注入 `--force-webrtc-ip-handling-policy=disable_non_proxied_udp` 阻断 WebRTC 非代理 UDP 真实 IP 泄露。
- **方式 3（可选增强 · 内核级 WebRTC 出口 IP 伪装）**：
  - 在方式 2 零泄露基础上，通过 `--fingerprint-webrtc-ip=<IP>` 在 Blink `RTCPeerConnection` 层合成与当前代理出口一致的 `srflx` 候选与 SDP；支持留空由控制面在启动前自动通过代理探测出口公网 IP，也可一键按出口地区同步时区与语言。

---

### 3. WebUI 管理台与代理延迟监控

打开 `http://127.0.0.1:17890` 即可使用（纯原生 HTML/CSS/ESM，零前端构建、零 CDN、零 `node_modules`）：

- **双主题桌面级界面**：Obsidian Dark 深色与 Clean Light 浅色主题一键切换，支持卡片视图与紧凑表格视图、`⌘K` 全局检索、分组侧栏与批量操作（批量启动 / 停止 / 自检 / 改分组 / 删除）。
- **多开窗口辨识与编排**：利用 Chromium 原生 Profile 主题色与 `[#序号] 环境名` 标题标识区分多开窗口（零网页指纹面），提供运行中 Dock（实时进程树 RSS 内存、CPU%、打开页签直达切换）、一键网格平铺窗口、批量打开网址及省内存多开模式（`--process-per-site` / `--renderer-process-limit=4` 等，适合 16–18 GB 内存 Mac）。
- **配置体检与安全导入导出**：内置实时指纹一致性 Linter、全局 Seed / Canvas 哈希碰撞体检，支持配置 JSON 导入与脱敏导出（自动隐藏代理账密）；服务端内置 Host 校验防 DNS Rebinding 与 `Sec-Fetch-Site` / `Origin` / `Referer` CSRF 防护。
- **端到端代理延迟与静默定时刷新**：
  - 通过代理隧道发起极轻量 HTTP `204` 探测（主 `www.gstatic.com/generate_204`，备 `cp.cloudflare.com/generate_204`，每次仅 ~60B 流量），对本地回环代理（如 Clash/Mihomo `127.0.0.1:PORT`）同样测出真实端到端 RTT；
  - 默认 **每 10 分钟（`600s`）后台静默刷新**（可选 `1m / 5m / 10m / 30m / 关闭自动`），自动刷新过程**不闪烁「测速中」**，拿到新数据后原地无感替换数值；仅用户手动点击顶栏测速按钮或卡片/表格/Dock 延迟标签时显示「测速中」进度与提示；
  - 完备边界处理：共享代理全局去重与在途请求合并（`proxyLatencyInFlight`）、最大 5 并发限流、凭据严格脱敏与 `proxyHash` 防竞态串写、死端口/认证失败（`407` / SOCKS5 Auth）快速失败、单调时钟单次计时、无代理环境/页面隐藏/休眠/系统断网自动暂停与恢复补测、过期缓存自动回收。

---

## 快速开始

### 前置依赖
- **Node.js ≥ 20.0.0**（使用内置 `fetch`、`WebSocket`、`AbortSignal.timeout`）
- 已编译好的 `Chromium.app`（位于 `macos-build/build/src/out/Default/Chromium.app`，或在 WebUI「内核与全局设置」中指定任意兼容二进制路径）

### 1. 启动 WebUI 管理台

```bash
cd webui
node server.mjs
# 或 npm start
```

默认监听在 `http://127.0.0.1:17890`（可通过环境变量 `HOST` / `PORT` 覆盖）：
- 管理台主页：`http://127.0.0.1:17890/`
- 27 项指纹自检实验室：`http://127.0.0.1:17890/audit`

### 2. 创建并启动环境
1. 点击右上角 **「新建环境」**，可一键套用 `macOS M3 Pro` / `macOS M4` / `Windows 11 Chrome` / `Windows 11 Edge` / `Linux Chrome` 预设；
2. 在 **「网络与防泄露」** 标签页填写代理（如 `socks5://user:pass@host:port`），点击 **「探测出口 IP」** 并可一键同步时区与语言；
3. 保存后点击 **「启动并自检」**，即可在新窗口中打开 `/audit` 并自动将 27 项自检评分回传至管理台卡片。

---

## 从源码构建 (macOS Apple Silicon)

本仓库已将全部定制的 **59 个 C++ / GN 源码覆盖文件** 保存在 `scripts/src_overlay/` 中，并在 `scripts/build-macos-arm64.sh` 中集成了内存安全的构建流程。

### 环境要求
- macOS（Apple Silicon `arm64`），已安装 Xcode / Command Line Tools、Python 3、Homebrew、`depot_tools`
- 建议可用磁盘空间 ≥ 80 GB、内存 ≥ 16 GB

### 构建步骤

1. **准备上游源码树**（`ungoogled-chromium-macos` + Chromium `148.0.7778.215` 源码放置于 `macos-build/build/src`）：
   - 将上游 `ungoogled-chromium-macos`（含 `ungoogled-chromium` 子模块）准备在 `macos-build/` 目录，并解压 Chromium `148.0.7778.215` 源码至 `macos-build/build/src`。
2. **可选：重新生成 WebGL / WebGPU 硬件指纹配置表**：
   ```bash
   python3 scripts/gen_optimized_webgl_config.py scripts/src_overlay/components/ungoogled/webgl_config_data.h
   ```
3. **分阶段或全量构建**：
   ```bash
   # 全流程：prepare -> overlay(应用 59 个 C++ 补丁) -> gn -> compile & ad-hoc 签名
   ./scripts/build-macos-arm64.sh all

   # 日常增量修改后仅覆盖补丁并增量编译：
   ./scripts/build-macos-arm64.sh overlay
   ./scripts/build-macos-arm64.sh compile
   ```

> **16–18 GB 内存 Mac 防卡顿提示**：
> 编译单个 Blink 核心文件时 `clang++` 峰值内存可达 `2.5–2.7 GB`。`scripts/build-macos-arm64.sh` 默认采用 **`JOBS=3` + `nice -n 15`** 并在 `out/Default/` 自动创建 `.metadata_never_index` 屏蔽 Spotlight 扫描，避免高并发触发 Swap 抖动导致系统卡死；若为 32 GB+ 内存机型可通过 `JOBS=6 ./scripts/build-macos-arm64.sh compile` 提速。

---

## 自检实验室与红队对抗测试

### 1. 运行 27 项 × 3 场景全量回归测试（`verify-chromium.mjs`）

需先启动本地 WebUI（`cd webui && node server.mjs`），然后执行：

```bash
node scripts/verify-chromium.mjs
```

自动覆盖 `macOS 默认`、`macOS 自定义屏幕/负数 Seed`、`Windows 11 跨系统模拟（非数字 Seed + Edge 品牌）` 三个场景，共 **81 项端到端断言**（最新实测 **81/81 PASS，0 WARN，0 FAIL**）。

### 2. 运行 2025–2026 红队对抗探测套件（`redteam-detect.mjs`）

```bash
node scripts/redteam-detect.mjs
```

核心对抗实测结果：

| 红队对抗类别 | 关键探针指标 | 实测结果 |
| :--- | :--- | :--- |
| **原型链与属性完整性** | `Function.toString` / `navigator` 自有键 / `fakeShadowRoot` | `pass: true`（0 异常） |
| **Iframe 同源/Srcdoc 域一致** | `navigator` / `screen` / `Canvas` 跨 Realm 对比 | `diffs: []`（0 差异） |
| **Brotector / Rebrowser CDP 陷阱** | 未开 `--stealth-cdp` 下 `Error.stack` / `Error.prepareStackTrace` / 对象 getter | `prepareStackFired: false`（`pass: true`） |
| **Canvas 高级测谎** | `putImageData` 回环 / 纯色 / `toDataURL` 重绘双加噪 / `createImageBitmap` | `putImageDataRoundTripDiffs: 0`、`doubleNoiseDiffs: 0` |
| **WebGL2 PBO 绕过检测** | `PIXEL_PACK_BUFFER` + `getBufferSubData` vs CPU `readPixels` | `pboVsCpuDiffs: 0`（Win & Mac 均位级一致） |
| **WebGPU 深度一致** | `adapter.info` vs `device.adapterInfo` / ASTC 过滤 / Compute Shader | `infoMatches: true`、Win 下 `adapterHasAstc: false`、计算输出 `[7,10,13,16]` |
| **跨系统字体嗅探** | `@font-face { src: local(...) }` + DOM 宽度测量 | Win 下 4 款核心字体含 `Microsoft YaHei` 全部 `true`，8 款 macOS 独占字体全部 `false` |
| **ClientRects 数学一致性** | `getBoundingClientRect` vs `getClientRects[0]` vs `Range` / `fixed(0,0)` | 全部 `true` |
| **Web Worker 深度一致** | Worker 内 UA / 高熵 CH / `Intl` / 时区 / Offscreen WebGL & WebGPU | 100% 与主线程一致 |
| **WebRTC 深度泄露检测** | ICE 候选 / `RTCPeerConnection.getStats()` / SDP | 零真实公网 IP / 局域网 IP 泄露；Mode 3 准确输出伪装 `srflx` |

---

## 内核命令行参数参考

| 启动参数 | 说明 | 示例 |
| :--- | :--- | :--- |
| `--fingerprint=<seed>` | 核心指纹种子（支持任意字符串或整数，内部 FNV/SplitMix 映射为 `uint64`） | `--fingerprint=2048917324` |
| `--fingerprint-platform=<os>` | 目标操作系统：`macos` / `windows` / `linux`（缺省默认跟随宿主机） | `--fingerprint-platform=windows` |
| `--fingerprint-platform-version=<ver>` | 目标系统平台版本（同步 Client Hints） | `--fingerprint-platform-version=19.0.0` |
| `--fingerprint-brand=<brand>` | 浏览器品牌：`Chrome` / `Edge` / `Opera` / `Vivaldi` / `Chromium` | `--fingerprint-brand=Chrome` |
| `--fingerprint-brand-version=<ver>` | 可选，自定义品牌版本号 | `--fingerprint-brand-version=148.0.7778.215` |
| `--fingerprint-hardware-concurrency=<n>` | 伪装 CPU 逻辑核心数（同步主线程与 Worker） | `--fingerprint-hardware-concurrency=8` |
| `--fingerprint-screen-width=<px>` | 伪装屏幕宽度（同步 `screen`、`outerWidth`、`CSS matchMedia`） | `--fingerprint-screen-width=1920` |
| `--fingerprint-screen-height=<px>` | 伪装屏幕高度（同步 `screen`、`outerHeight`、`CSS matchMedia`） | `--fingerprint-screen-height=1080` |
| `--fingerprint-device-scale-factor=<dpr>` | 伪装 DPR（同步 `devicePixelRatio`、`Sec-CH-DPR`、`matchMedia resolution`） | `--fingerprint-device-scale-factor=1` |
| `--timezone=<iana>` | 强制 IANA 时区（同步 `Date`、`Intl`、Worker） | `--timezone=America/Los_Angeles` |
| `--lang=<bcp47>` | 界面语言（同步 `navigator.language` 与 ICU `Intl` 默认 Locale） | `--lang=en-US` |
| `--accept-lang=<list>` | HTTP `Accept-Language` 与 `navigator.languages` | `--accept-lang=en-US,en` |
| `--fingerprint-location=<lat,lon,acc>` | Geolocation 伪装经纬度与精度 | `--fingerprint-location=34.0522,-118.2437,50` |
| `--fingerprint-webrtc-ip=<ip>` | Mode 3 内核级 WebRTC `srflx` 公网 IP 伪装 | `--fingerprint-webrtc-ip=198.51.100.42` |
| `--disable-spoofing=<list>` | 按逗号关闭指定模块：`canvas,gpu,webgpu,audio,font,clientrects,screen,webrtc` | `--disable-spoofing=audio,font` |
| `--stealth-cdp` | 启用严格静默 CDP Runtime 模式 | `--stealth-cdp` |

---

## WebUI HTTP & SSE API

控制面默认运行于 `http://127.0.0.1:17890`（所有 `/api/*` 均受本机 `Host` + 同源 CSRF 保护）：

| 方法与路径 | 说明 |
| :--- | :--- |
| `GET /api/system` / `PUT /api/settings` | 读取宿主机与内核状态；更新内核路径、起始 CDP 端口、默认启动页及 `proxyLatencyRefreshSec`（`0` 关闭，或 `10..3600` 秒） |
| `GET /api/profiles` / `POST /api/profiles` | 获取环境列表（附带运行态资源、CDP 页签、最近自检摘要、缓存的 `proxyLatency` 与 `proxyHash`）；新建环境 |
| `PUT /api/profiles/:id` / `DELETE /api/profiles/:id` | 更新或删除环境（`?wipeData=1` 同步清理用户目录） |
| `POST /api/profiles/:id/{launch,stop,focus,open-audit,open-url,clone,wipe-data}` | 启动/停止/置顶聚焦/打开自检页/打开网址/克隆/清空缓存 |
| `POST /api/profiles/batch` | 批量执行 `launch` / `stop` / `audit` / `group` / `delete` |
| `GET /api/profiles/collisions` | 扫描所有环境的重复 Seed 与 Canvas 哈希 |
| `GET /api/profiles/export` / `POST /api/profiles/import` | 导出（`?redactProxyAuth=1` 脱敏代理账密）/ 导入环境配置 JSON |
| `POST /api/proxy/probe` | 经由代理探测出口公网 IP、国家/城市与时区 |
| `POST /api/proxy/latency/check` | 去重并发测速（支持 `{ profileIds, force, minFreshMs }` 或单次 `{ proxyServer }`） |
| `POST /api/windows/{tile,open-url}` | 一键网格平铺所有运行中窗口 / 批量在运行中窗口打开网址 |
| `GET /api/events` | SSE 实时事件流：`status`（启停状态）、`log`（进程日志）、`audit`（自检完成）、`proxy-latency`（代理延迟实时回推） |

---

## 仓库结构

```text
.
├── README.md
├── .gitignore
├── scripts/
│   ├── build-macos-arm64.sh             # macOS arm64 内存安全构建、overlay 应用与 ad-hoc 签名脚本
│   ├── gen_optimized_webgl_config.py    # WebGL1/2 & WebGPU 跨平台硬件参数表生成器
│   ├── verify-chromium.mjs              # 27 项 × 3 场景自动化回归验证脚本
│   ├── redteam-detect.mjs               # 12 类 2025-2026 红队对抗探测脚本
│   └── src_overlay/                     # 59 个 Chromium 148 C++ / GN 内核级覆盖源码文件
│       ├── components/                  # fingerprint_config / switches / webgl_config_data / user_agent_utils
│       ├── content/                     # Client Hints / renderer 进程参数透传
│       ├── third_party/blink/           # Canvas / WebGL2 PBO / WebGPU / Audio / Font / Screen / WebRTC / Battery / Scrollbar
│       └── v8/src/inspector/            # V8 Inspector Error.prepareStackTrace & --stealth-cdp 防护
└── webui/
    ├── package.json                     # 零依赖 Node.js ESM 配置
    ├── server.mjs                       # 控制面 HTTP/SSE 服务、多实例与 CDP 编排、代理测速缓存调度
    ├── proxy-helper.mjs                 # SOCKS5/HTTP 认证中转、出口 IP 探测与 204 端到端测速引擎
    └── public/
        ├── index.html                   # WebUI 管理台主界面
        ├── app.js                       # 前端控制器（静默定时测速、局部无感 DOM 更新、双视图）
        ├── styles.css                   # Obsidian Dark / Clean Light 设计系统
        └── audit.html                   # 27 项全栈指纹自检实验室
```

> 注：`macos-build/`（Chromium 上游源码与编译产物）及 `webui/data/`（本地环境配置、代理凭据与浏览器用户目录）已加入 `.gitignore`，不会被提交到版本库。

---

## 常见问题与安全声明

- **使用 SOCKS5 代理且同时开启 Clash TUN 模式时，流量走哪边？**
  - Chromium 启动了 `--proxy-server=socks5://...` 后，应用层请求先发给该 SOCKS5 代理；若该代理位于远端公网 IP，则到远端代理服务器的 TCP 连接本身会被 Clash TUN 按规则路由（建议在 Clash 中将代理服务器 IP 设为 `DIRECT` 避免套娃）。若不开 Clash TUN，本项目的 **方式 2** 已在内核与启动参数层拦截了非代理 UDP/QUIC 与本地 DNS，可独立实现零泄露。
- **合规与安全声明**：
  - 本项目仅用于浏览器指纹研究、隐私保护测试、自动化 QA 与多环境开发隔离，请遵守相关法律法规与目标网站服务条款，切勿用于任何违规或滥用场景。
