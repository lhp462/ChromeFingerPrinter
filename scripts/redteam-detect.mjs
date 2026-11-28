import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import { spawn, execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const IS_WIN = process.platform === 'win32';
const IS_MAC = process.platform === 'darwin';
const DEFAULT_BIN = IS_WIN
  ? path.resolve(__dirname, '../windows-build/build/src/out/Default/chrome.exe')
  : IS_MAC
    ? path.resolve(__dirname, '../macos-build/build/src/out/Default/Chromium.app/Contents/MacOS/Chromium')
    : path.resolve(__dirname, '../linux-build/build/src/out/Default/chrome');
const BIN = process.env.CHROMIUM_BIN || DEFAULT_BIN;

async function killProcessTree(child) {
  if (!child || child.exitCode !== null) return;
  if (IS_WIN && child.pid) {
    await new Promise((resolve) => {
      execFile('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, timeout: 4000 }, () => resolve());
    });
    return;
  }
  try { child.kill('SIGTERM'); } catch {}
  await new Promise((r) => setTimeout(r, 350));
  try { child.kill('SIGKILL'); } catch {}
}

const HTML = `<!doctype html><meta charset="utf-8"><title>Red-Team Anti-Detect Audit</title><body><script>
(async () => {
  const results = {};

  // 1. Prototype / Function.toString / Own-Property Lie Detectors (CreepJS)
  {
    const checks = [];
    const fnChecks = [
      ['toDataURL', HTMLCanvasElement.prototype.toDataURL],
      ['toBlob', HTMLCanvasElement.prototype.toBlob],
      ['getImageData', CanvasRenderingContext2D.prototype.getImageData],
      ['measureText', CanvasRenderingContext2D.prototype.measureText],
      ['gl.getParameter', WebGLRenderingContext.prototype.getParameter],
      ['gl.getSupportedExtensions', WebGLRenderingContext.prototype.getSupportedExtensions],
      ['gl.readPixels', WebGLRenderingContext.prototype.readPixels],
      ['getBoundingClientRect', Element.prototype.getBoundingClientRect],
      ['getClientRects', Element.prototype.getClientRects],
      ['range.getBoundingClientRect', Range.prototype.getBoundingClientRect],
      ['oac.startRendering', OfflineAudioContext.prototype.startRendering],
      ['speech.getVoices', SpeechSynthesis.prototype.getVoices],
      ['nav.getBattery', Navigator.prototype.getBattery],
      ['gpu.requestAdapter', window.GPU ? GPU.prototype.requestAdapter : null],
      ['RTCPeerConnection', window.RTCPeerConnection],
    ];
    const badToString = [];
    for (const [name, fn] of fnChecks) {
      if (!fn) continue;
      const s = Function.prototype.toString.call(fn);
      if (!/\\[native code\\]/.test(s)) badToString.push({ name, s });
    }
    const navOwnKeys = Object.getOwnPropertyNames(navigator);
    const screenOwnKeys = Object.getOwnPropertyNames(screen);
    const wdDesc = Object.getOwnPropertyDescriptor(Navigator.prototype, 'webdriver');
    const uaDesc = Object.getOwnPropertyDescriptor(Navigator.prototype, 'userAgent');
    const hcDesc = Object.getOwnPropertyDescriptor(Navigator.prototype, 'hardwareConcurrency');
    const hasFakeShadow = 'fakeShadowRoot' in Element.prototype;

    results.prototypeIntegrity = {
      badToString,
      navOwnKeys,
      screenOwnKeys,
      wdIsProtoGetter: Boolean(wdDesc && typeof wdDesc.get === 'function'),
      uaIsProtoGetter: Boolean(uaDesc && typeof uaDesc.get === 'function'),
      hcIsProtoGetter: Boolean(hcDesc && typeof hcDesc.get === 'function'),
      hasFakeShadow,
      pass: badToString.length === 0 && navOwnKeys.length === 0 && screenOwnKeys.length === 0 && !hasFakeShadow,
    };
  }

  // 2. Same-Origin & Srcdoc Iframe Realm Consistency
  {
    const ifr = document.createElement('iframe');
    ifr.style.display = 'none';
    document.body.appendChild(ifr);
    const iw = ifr.contentWindow;
    const diffs = [];
    const cmp = (k, a, b) => { if (a !== b) diffs.push({ k, main: a, iframe: b }); };
    cmp('ua', navigator.userAgent, iw.navigator.userAgent);
    cmp('platform', navigator.platform, iw.navigator.platform);
    cmp('hc', navigator.hardwareConcurrency, iw.navigator.hardwareConcurrency);
    cmp('dm', navigator.deviceMemory, iw.navigator.deviceMemory);
    cmp('lang', navigator.language, iw.navigator.language);
    cmp('screenW', screen.width, iw.screen.width);
    cmp('dpr', devicePixelRatio, iw.devicePixelRatio);
    cmp('tz', Intl.DateTimeFormat().resolvedOptions().timeZone, iw.Intl.DateTimeFormat().resolvedOptions().timeZone);
    cmp('intlLoc', Intl.DateTimeFormat().resolvedOptions().locale, iw.Intl.DateTimeFormat().resolvedOptions().locale);
    // Canvas hash main vs iframe
    const drawC = (doc) => {
      const c = doc.createElement('canvas'); c.width = 120; c.height = 40;
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#336699'; ctx.fillRect(0, 0, 120, 40);
      ctx.fillStyle = '#ffcc00'; ctx.font = '18px Arial'; ctx.fillText('RealmTest!', 8, 28);
      return c.toDataURL();
    };
    cmp('canvas2d', drawC(document), drawC(iw.document));
    ifr.remove();
    results.iframeRealm = { diffs, pass: diffs.length === 0 };
  }

  // 3. Brotector / Rebrowser CDP Runtime Traps
  {
    let stackGetterFired = false;
    let objGetterFired = false;
    let prepareStackFired = false;

    const e1 = new Error('cdp-probe');
    Object.defineProperty(e1, 'stack', {
      configurable: true,
      get() { stackGetterFired = true; return ''; },
    });
    console.debug(e1);

    const o1 = {};
    Object.defineProperty(o1, 'secret', {
      enumerable: true,
      get() { objGetterFired = true; return 1; },
    });
    console.debug(o1);

    const origPrep = Error.prepareStackTrace;
    Error.prepareStackTrace = (err, stack) => { prepareStackFired = true; return ''; };
    console.debug(new Error('prep-probe'));
    Error.prepareStackTrace = origPrep;

    // Give inspector microtask/IPC a tick
    await new Promise((r) => setTimeout(r, 120));
    results.cdpTraps = {
      stackGetterFired,
      objGetterFired,
      prepareStackFired,
      pass: !stackGetterFired && !objGetterFired && !prepareStackFired,
    };
  }

  // 4. Canvas Advanced Anti-Noise Detectors
  {
    // 4A. putImageData -> getImageData round-trip (classic anti-detect noise catch!)
    const cPut = document.createElement('canvas'); cPut.width = 32; cPut.height = 32;
    const ctxPut = cPut.getContext('2d');
    const srcImg = ctxPut.createImageData(32, 32);
    for (let y = 0; y < 32; y++) {
      for (let x = 0; x < 32; x++) {
        const i = (y * 32 + x) * 4;
        srcImg.data[i] = (x * 7 + y * 3) & 255;
        srcImg.data[i + 1] = (x * 5 + y * 11) & 255;
        srcImg.data[i + 2] = (x * 13 + y * 2) & 255;
        srcImg.data[i + 3] = 255;
      }
    }
    ctxPut.putImageData(srcImg, 0, 0);
    const readBack = ctxPut.getImageData(0, 0, 32, 32);
    let putRoundTripDiffs = 0;
    let maxChannelDelta = 0;
    let alphaMutated = 0;
    for (let i = 0; i < srcImg.data.length; i += 4) {
      for (let ch = 0; ch < 3; ch++) {
        const d = Math.abs(srcImg.data[i + ch] - readBack.data[i + ch]);
        if (d > 0) { putRoundTripDiffs++; if (d > maxChannelDelta) maxChannelDelta = d; }
      }
      if (srcImg.data[i + 3] !== readBack.data[i + 3]) alphaMutated++;
    }

    // 4B. Solid color fill (must be 0 mutations)
    const cSolid = document.createElement('canvas'); cSolid.width = 40; cSolid.height = 40;
    const ctxSolid = cSolid.getContext('2d');
    ctxSolid.fillStyle = 'rgb(100, 150, 200)';
    ctxSolid.fillRect(0, 0, 40, 40);
    const sd = ctxSolid.getImageData(0, 0, 40, 40).data;
    let solidDiffs = 0;
    for (let i = 0; i < sd.length; i += 4) {
      if (sd[i] !== 100 || sd[i+1] !== 150 || sd[i+2] !== 200 || sd[i+3] !== 255) solidDiffs++;
    }

    // 4C. createImageBitmap(canvas) -> drawImage -> getImageData vs direct getImageData
    const cSrc = document.createElement('canvas'); cSrc.width = 160; cSrc.height = 50;
    const ctxSrc = cSrc.getContext('2d');
    const grad = ctxSrc.createLinearGradient(0, 0, 160, 50);
    grad.addColorStop(0, '#e11d48'); grad.addColorStop(1, '#2563eb');
    ctxSrc.fillStyle = grad; ctxSrc.fillRect(0, 0, 160, 50);
    ctxSrc.fillStyle = '#fff'; ctxSrc.font = 'bold 20px Arial'; ctxSrc.fillText('RedTeam2026', 10, 34);
    const directData = ctxSrc.getImageData(0, 0, 160, 50).data;

    // Decode via toDataURL -> Image -> drawImage -> getImageData (checks double-noising!)
    const url = cSrc.toDataURL();
    const imgEl = await new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = url; });
    const cDec = document.createElement('canvas'); cDec.width = 160; cDec.height = 50;
    const ctxDec = cDec.getContext('2d');
    ctxDec.drawImage(imgEl, 0, 0);
    const decData = ctxDec.getImageData(0, 0, 160, 50).data;
    let doubleNoiseDiffs = 0;
    for (let i = 0; i < directData.length; i++) if (directData[i] !== decData[i]) doubleNoiseDiffs++;

    // Copy via createImageBitmap -> drawImage -> getImageData
    const bmp = await createImageBitmap(cSrc);
    const cBmp = document.createElement('canvas'); cBmp.width = 160; cBmp.height = 50;
    const ctxBmp = cBmp.getContext('2d');
    ctxBmp.drawImage(bmp, 0, 0);
    const bmpData = ctxBmp.getImageData(0, 0, 160, 50).data;
    bmp.close();
    let bmpDiffs = 0;
    for (let i = 0; i < directData.length; i++) if (directData[i] !== bmpData[i]) bmpDiffs++;

    // Determinism across 2 identical canvases
    const cSrc2 = document.createElement('canvas'); cSrc2.width = 160; cSrc2.height = 50;
    const ctxSrc2 = cSrc2.getContext('2d');
    const grad2 = ctxSrc2.createLinearGradient(0, 0, 160, 50);
    grad2.addColorStop(0, '#e11d48'); grad2.addColorStop(1, '#2563eb');
    ctxSrc2.fillStyle = grad2; ctxSrc2.fillRect(0, 0, 160, 50);
    ctxSrc2.fillStyle = '#fff'; ctxSrc2.font = 'bold 20px Arial'; ctxSrc2.fillText('RedTeam2026', 10, 34);
    const sameUrl = url === cSrc2.toDataURL();

    results.canvasAdvanced = {
      putImageDataRoundTripDiffs: putRoundTripDiffs,
      maxChannelDelta,
      alphaMutated,
      solidDiffs,
      toDataUrlRedrawDoubleNoiseDiffs: doubleNoiseDiffs,
      createImageBitmapDiffs: bmpDiffs,
      deterministicAcrossCanvases: sameUrl,
    };
  }

  // 5. WebGL2 PBO (PIXEL_PACK_BUFFER) Bypass vs Normal readPixels + Offscreen WebGL
  {
    const c = document.createElement('canvas'); c.width = 64; c.height = 64;
    const gl = c.getContext('webgl2', { preserveDrawingBuffer: true });
    const vs = gl.createShader(gl.VERTEX_SHADER);
    gl.shaderSource(vs, '#version 300 es\\nin vec2 p; out vec2 v; void main(){ v=p*0.5+0.5; gl_Position=vec4(p,0,1); }');
    gl.compileShader(vs);
    const fs = gl.createShader(gl.FRAGMENT_SHADER);
    gl.shaderSource(fs, '#version 300 es\\nprecision highp float; in vec2 v; out vec4 o; void main(){ o=vec4(v.x, v.y, 0.5, 1.0); }');
    gl.compileShader(fs);
    const prog = gl.createProgram();
    gl.attachShader(prog, vs); gl.attachShader(prog, fs); gl.linkProgram(prog); gl.useProgram(prog);
    const vb = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vb);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 1,-1, -1,1, 1,1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'p');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    // Normal CPU readPixels
    const cpuBuf = new Uint8Array(64 * 64 * 4);
    gl.readPixels(0, 0, 64, 64, gl.RGBA, gl.UNSIGNED_BYTE, cpuBuf);

    // WebGL2 PBO readPixels -> getBufferSubData
    const pbo = gl.createBuffer();
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pbo);
    gl.bufferData(gl.PIXEL_PACK_BUFFER, 64 * 64 * 4, gl.STREAM_READ);
    gl.readPixels(0, 0, 64, 64, gl.RGBA, gl.UNSIGNED_BYTE, 0);
    const pboBuf = new Uint8Array(64 * 64 * 4);
    gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, pboBuf);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);

    let pboVsCpuDiffs = 0;
    for (let i = 0; i < cpuBuf.length; i++) if (cpuBuf[i] !== pboBuf[i]) pboVsCpuDiffs++;

    // OffscreenCanvas WebGL2 vendor/renderer check
    const oc = new OffscreenCanvas(32, 32);
    const ogl = oc.getContext('webgl2');
    const odbg = ogl.getExtension('WEBGL_debug_renderer_info');
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const mainRenderer = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : '';
    const offscreenRenderer = odbg ? ogl.getParameter(odbg.UNMASKED_RENDERER_WEBGL) : '';

    results.webgl2PboAndOffscreen = {
      pboVsCpuDiffs,
      mainRenderer,
      offscreenRenderer,
      rendererMatchesOffscreen: mainRenderer === offscreenRenderer,
    };
  }

  // 6. WebGPU Adapter vs Device Info/Limits & Compute Shader Execution
  {
    if (!navigator.gpu) {
      results.webgpuDeep = { unavailable: true };
    } else {
      const adapter = await navigator.gpu.requestAdapter();
      const device = adapter ? await adapter.requestDevice() : null;
      const adapterInfo = adapter?.info ? {
        vendor: adapter.info.vendor, architecture: adapter.info.architecture,
        subgroupMinSize: adapter.info.subgroupMinSize, subgroupMaxSize: adapter.info.subgroupMaxSize,
      } : null;
      const deviceAdapterInfo = device?.adapterInfo ? {
        vendor: device.adapterInfo.vendor, architecture: device.adapterInfo.architecture,
        subgroupMinSize: device.adapterInfo.subgroupMinSize, subgroupMaxSize: device.adapterInfo.subgroupMaxSize,
      } : null;
      const adapterLimits = adapter?.limits ? {
        maxBufferSize: adapter.limits.maxBufferSize,
        maxColorAttachmentBytesPerSample: adapter.limits.maxColorAttachmentBytesPerSample,
      } : null;
      const deviceLimits = device?.limits ? {
        maxBufferSize: device.limits.maxBufferSize,
        maxColorAttachmentBytesPerSample: device.limits.maxColorAttachmentBytesPerSample,
      } : null;
      const adapterHasAstc = adapter ? adapter.features.has('texture-compression-astc') : null;
      const deviceHasAstc = device ? device.features.has('texture-compression-astc') : null;

      // Run a tiny compute shader (verifies real WebGPU execution works!)
      let computeOut = null;
      if (device) {
        const module = device.createShaderModule({
          code: '@group(0) @binding(0) var<storage, read_write> out: array<u32>; @compute @workgroup_size(4) fn main(@builtin(global_invocation_id) id: vec3<u32>) { out[id.x] = id.x * 3u + 7u; }'
        });
        const pipe = device.createComputePipeline({ layout: 'auto', compute: { module, entryPoint: 'main' } });
        const gpuBuf = device.createBuffer({ size: 16, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
        const readBuf = device.createBuffer({ size: 16, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
        const bg = device.createBindGroup({ layout: pipe.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: gpuBuf } }] });
        const enc = device.createCommandEncoder();
        const pass = enc.beginComputePass();
        pass.setPipeline(pipe); pass.setBindGroup(0, bg); pass.dispatchWorkgroups(1); pass.end();
        enc.copyBufferToBuffer(gpuBuf, 0, readBuf, 0, 16);
        device.queue.submit([enc.finish()]);
        await readBuf.mapAsync(GPUMapMode.READ);
        computeOut = [...new Uint32Array(readBuf.getMappedRange())];
        readBuf.unmap();
        device.destroy();
      }
      results.webgpuDeep = {
        adapterInfo,
        deviceAdapterInfo,
        infoMatches: JSON.stringify(adapterInfo) === JSON.stringify(deviceAdapterInfo),
        adapterLimits,
        deviceLimits,
        adapterHasAstc,
        deviceHasAstc,
        computeOut,
      };
    }
  }

  // 7. Font Sleuthing: @font-face local() Bypass + document.fonts.check + Emoji Metrics + queryLocalFonts
  {
    const testLocalFont = async (localName) => {
      try {
        const ff = new FontFace('TestLocal_' + localName.replace(/[^a-zA-Z0-9]/g, ''), 'local("' + localName + '")');
        await ff.load();
        return ff.status === 'loaded';
      } catch {
        return false;
      }
    };
    const localProbeNames = [
      'PingFang SC', 'PingFangSC-Regular', 'Menlo', 'Menlo-Regular', 'Monaco',
      'Lucida Grande', 'Helvetica Neue', 'Apple Color Emoji',
      'Segoe UI', 'Consolas', 'Microsoft YaHei', 'Calibri',
    ];
    const localLoaded = {};
    for (const n of localProbeNames) {
      localLoaded[n] = await testLocalFont(n);
    }

    // document.fonts.check
    const fontsCheck = {
      'PingFang SC': document.fonts.check('16px "PingFang SC"'),
      'Menlo': document.fonts.check('16px "Menlo"'),
      'Segoe UI': document.fonts.check('16px "Segoe UI"'),
      'Consolas': document.fonts.check('16px "Consolas"'),
    };

    // DOM span width vs Canvas width for macOS vs Windows fonts
    const measureDom = (family) => {
      const s = document.createElement('span');
      s.style.cssText = 'position:absolute;visibility:hidden;font-size:72px;font-family:' + family + ';white-space:nowrap;';
      s.textContent = 'mmmmmmmmmmlli测试AaBb123';
      document.body.appendChild(s);
      const w = s.getBoundingClientRect().width;
      s.remove();
      return +w.toFixed(2);
    };
    const domFonts = {
      baseMono: measureDom('monospace'),
      baseSans: measureDom('sans-serif'),
      pingFang: measureDom('"PingFang SC", monospace'),
      menlo: measureDom('"Menlo", sans-serif'),
      segoeUi: measureDom('"Segoe UI", sans-serif'),
      consolas: measureDom('"Consolas", monospace'),
    };

    // Emoji bounding box metrics (CreepJS emoji probe)
    const es = document.createElement('span');
    es.style.cssText = 'position:absolute;visibility:hidden;font-size:64px;line-height:1;font-family:sans-serif;';
    es.textContent = '😀🇺🇸👨‍👩‍👧‍👦🫠';
    document.body.appendChild(es);
    const er = es.getBoundingClientRect();
    es.remove();

    results.fontSleuthing = {
      localFontFaceLoaded: localLoaded,
      documentFontsCheck: fontsCheck,
      domFonts,
      emojiRect: { w: +er.width.toFixed(2), h: +er.height.toFixed(2) },
      hasQueryLocalFonts: typeof window.queryLocalFonts === 'function',
    };
  }

  // 8. ClientRects CreepJS Rotated Transform & Floating-Point Integrity
  {
    const box = document.createElement('div');
    box.style.cssText = 'width:100px;height:50px;transform:rotate(15deg) scale(1.1);display:inline-block;';
    box.textContent = 'CreepJS-DOMRect';
    document.body.appendChild(box);
    const r1 = box.getBoundingClientRect();
    const r2 = box.getClientRects()[0];
    const range = document.createRange();
    range.selectNode(box);
    const rr = range.getBoundingClientRect();
    const docElRect = document.documentElement.getBoundingClientRect();
    const bodyRect = document.body.getBoundingClientRect();
    box.remove();
    results.clientRectsDeep = {
      elVsClientRect0: Math.abs(r1.x - r2.x) < 1e-6 && Math.abs(r1.y - r2.y) < 1e-6,
      elVsRange: Math.abs(r1.x - rr.x) < 1e-6 && Math.abs(r1.y - rr.y) < 1e-6,
      widthMathConsistent: Math.abs((r1.right - r1.left) - r1.width) < 1e-4,
      docElLeftZero: docElRect.left === 0 && docElRect.top === 0,
      bodyLeftInt: Number.isInteger(bodyRect.left) && Number.isInteger(bodyRect.top),
    };
  }

  // 9. Multi-Worker Consistency (Dedicated Worker + SharedWorker + WebGL in Worker)
  {
    const wCode = \`
      self.onmessage = async () => {
        const high = navigator.userAgentData ? await navigator.userAgentData.getHighEntropyValues(['architecture','bitness','platform','platformVersion']) : null;
        let glRenderer = null;
        try {
          const oc = new OffscreenCanvas(16, 16);
          const gl = oc.getContext('webgl2') || oc.getContext('webgl');
          const dbg = gl.getExtension('WEBGL_debug_renderer_info');
          glRenderer = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : null;
        } catch (e) { glRenderer = 'err:' + e; }
        let gpuVendor = null, gpuHasAstc = null;
        try {
          if (navigator.gpu) {
            const ad = await navigator.gpu.requestAdapter();
            gpuVendor = ad?.info?.vendor || null;
            gpuHasAstc = ad ? ad.features.has('texture-compression-astc') : null;
          }
        } catch {}
        self.postMessage({
          ua: navigator.userAgent,
          platform: navigator.platform,
          hc: navigator.hardwareConcurrency,
          dm: navigator.deviceMemory,
          lang: navigator.language,
          intlLoc: Intl.DateTimeFormat().resolvedOptions().locale,
          tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
          high,
          glRenderer,
          gpuVendor,
          gpuHasAstc,
        });
      };
    \`;
    const wUrl = URL.createObjectURL(new Blob([wCode], { type: 'application/javascript' }));
    const workerData = await new Promise((resolve) => {
      const w = new Worker(wUrl);
      w.onmessage = (e) => { w.terminate(); resolve(e.data); };
      w.postMessage(1);
    });
    URL.revokeObjectURL(wUrl);

    const mainHigh = navigator.userAgentData ? await navigator.userAgentData.getHighEntropyValues(['architecture','bitness','platform','platformVersion']) : null;
    results.workerDeep = {
      workerData,
      matchesMainHighEntropy: JSON.stringify(workerData.high) === JSON.stringify(mainHigh),
      matchesMainIntl: workerData.intlLoc === Intl.DateTimeFormat().resolvedOptions().locale,
      matchesMainTz: workerData.tz === Intl.DateTimeFormat().resolvedOptions().timeZone,
    };
  }

  // 10. Timezone & DST Offset Consistency (Jan vs Jul)
  {
    const jan = new Date(2026, 0, 15).getTimezoneOffset();
    const jul = new Date(2026, 6, 15).getTimezoneOffset();
    const str = new Date(2026, 0, 15).toString();
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const locDate = new Date(2026, 0, 15).toLocaleDateString();
    results.timezoneDst = { tz, janOffsetMin: jan, julOffsetMin: jul, dateStr: str, locDate };
  }

  // 11. Math Transcendental Fingerprint + Permissions + Notification + Speech Timing
  {
    const mathVals = {
      tan: Math.tan(-1e300),
      acos: Math.acos(0.12312423423423424),
      expm1: Math.expm1(1),
      sinh: Math.sinh(1),
      pow: Math.pow(Math.PI, -100),
    };
    const permNotif = await navigator.permissions.query({ name: 'notifications' }).then(r => r.state).catch(e => String(e));
    const permGeo = await navigator.permissions.query({ name: 'geolocation' }).then(r => r.state).catch(e => String(e));
    const t0 = performance.now();
    const syncVoices = speechSynthesis.getVoices().length;
    await new Promise(r => setTimeout(r, 150));
    const asyncVoices = speechSynthesis.getVoices().length;

    // Performance.now() precision check
    const deltas = [];
    let prev = performance.now();
    for (let i = 0; i < 200; i++) {
      const cur = performance.now();
      if (cur > prev) { deltas.push(+(cur - prev).toFixed(4)); prev = cur; }
      if (deltas.length >= 5) break;
    }

    results.miscAntidetect = {
      mathVals,
      notificationPerm: Notification.permission,
      permissionsApiNotif: permNotif,
      permissionsApiGeo: permGeo,
      syncVoices,
      asyncVoices,
      perfNowDeltas: deltas,
      docHasFocus: document.hasFocus(),
    };
  }

  // 12. WebRTC Mode 3 SDP + getStats check (only if srflx present or mode 2 check)
  {
    const pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
    const cands = [];
    await new Promise((resolve) => {
      const t = setTimeout(resolve, 1800);
      pc.onicecandidate = (e) => {
        if (e.candidate) cands.push({ type: e.candidate.type, addr: e.candidate.address, cand: e.candidate.candidate });
        else { clearTimeout(t); resolve(); }
      };
      pc.createDataChannel('x');
      pc.createOffer().then(o => pc.setLocalDescription(o)).catch(() => { clearTimeout(t); resolve(); });
    });
    const stats = [];
    for (const [, v] of await pc.getStats()) {
      if (v.type === 'local-candidate' || v.type === 'remote-candidate') {
        stats.push({ type: v.type, candidateType: v.candidateType, address: v.address, ip: v.ip });
      }
    }
    const sdp = pc.localDescription?.sdp || '';
    pc.close();
    results.webrtcDeep = {
      candidates: cands,
      statsCandidates: stats,
      sdpSrflxLines: sdp.split(/\\r?\\n/).filter(l => l.includes('typ srflx')),
      sdpHostLines: sdp.split(/\\r?\\n/).filter(l => l.includes('typ host')),
    };
  }

  await fetch('/report', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(results) });
})();
</script></body>`;

async function attachCdpAndEnableRuntime(cdpPort) {
  for (let i = 0; i < 25; i++) {
    try {
      const list = await fetch(`http://127.0.0.1:${cdpPort}/json`).then(r => r.json());
      const page = list.find(t => t.type === 'page' && t.webSocketDebuggerUrl);
      if (page) {
        const ws = new WebSocket(page.webSocketDebuggerUrl);
        await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
        ws.send(JSON.stringify({ id: 1, method: 'Runtime.enable' }));
        ws.send(JSON.stringify({ id: 2, method: 'Console.enable' }));
        return ws;
      }
    } catch {}
    await new Promise(r => setTimeout(r, 150));
  }
  return null;
}

async function runRedTeam(name, extraArgs, { attachCdp = false } = {}) {
  let report = null;
  let navHeaders = null;
  let resolveDone;
  const donePromise = new Promise(r => { resolveDone = r; });

  const server = http.createServer((req, res) => {
    const ch = {
      'Accept-CH': 'Sec-CH-DPR, DPR, Device-Memory, Sec-CH-UA-Platform, Sec-CH-UA-Platform-Version, Sec-CH-UA-Arch, Sec-CH-UA-Bitness, Sec-CH-UA-Full-Version-List',
      'Critical-CH': 'Sec-CH-DPR, Device-Memory, Sec-CH-UA-Platform-Version, Sec-CH-UA-Arch',
    };
    if (req.url === '/') {
      navHeaders = req.headers;
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', ...ch });
      res.end(HTML);
      return;
    }
    if (req.url === '/report' && req.method === 'POST') {
      let body = '';
      req.on('data', c => body += c);
      req.on('end', () => {
        try { report = JSON.parse(body); } catch {}
        res.writeHead(200); res.end('ok');
        resolveDone();
      });
      return;
    }
    res.writeHead(404); res.end();
  });

  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const cdpPort = 24000 + Math.floor(Math.random() * 10000);
  const userDataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'fp-redteam-'));

  const args = [
    `--user-data-dir=${userDataDir}`,
    '--headless=new',
    '--no-first-run',
    '--no-default-browser-check',
    ...(IS_MAC ? ['--use-mock-keychain'] : []),
    ...(!IS_WIN ? ['--password-store=basic'] : []),
    ...(attachCdp ? [`--remote-debugging-port=${cdpPort}`] : []),
    ...extraArgs,
    `http://127.0.0.1:${port}/`,
  ];

  const child = spawn(BIN, args, { stdio: 'ignore', windowsHide: true });
  let ws = null;
  if (attachCdp) {
    ws = await attachCdpAndEnableRuntime(cdpPort);
  }

  await Promise.race([donePromise, new Promise(r => setTimeout(r, 18000))]);
  try { ws?.close(); } catch {}
  await killProcessTree(child);
  server.close();
  await fs.rm(userDataDir, { recursive: true, force: true, ...(IS_WIN ? { maxRetries: 6, retryDelay: 200 } : {}) }).catch(() => {});

  console.log(`\n==================== ${name} ====================`);
  console.log(JSON.stringify({ navHeaders, report }, null, 2));
}

await runRedTeam(
  IS_WIN
    ? '1) Windows 11 Native + Mode 3 WebRTC + Live CDP (default stealth)'
    : '1) Windows 11 Spoof + Mode 3 WebRTC + Live CDP (default stealth)',
  [
  '--fingerprint=2048917324',
  '--fingerprint-platform=windows',
  '--fingerprint-platform-version=19.0.0',
  '--fingerprint-brand=Chrome',
  '--fingerprint-hardware-concurrency=8',
  '--fingerprint-screen-width=1920',
  '--fingerprint-screen-height=1080',
  '--fingerprint-device-scale-factor=1',
  '--timezone=America/Los_Angeles',
  '--lang=en-US',
  '--accept-lang=en-US,en',
  '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
  '--fingerprint-webrtc-ip=198.51.100.42',
], { attachCdp: true });

await runRedTeam(
  IS_WIN
    ? '2) macOS Spoofed on Windows + Live CDP + --stealth-cdp'
    : '2) macOS Native + Live CDP + --stealth-cdp',
  [
  '--fingerprint=1002847361',
  '--fingerprint-platform=macos',
  '--fingerprint-platform-version=27.0.0',
  '--fingerprint-brand=Chrome',
  '--fingerprint-hardware-concurrency=12',
  '--fingerprint-screen-width=1512',
  '--fingerprint-screen-height=982',
  '--fingerprint-device-scale-factor=2',
  '--timezone=Asia/Shanghai',
  '--lang=zh-CN',
  '--accept-lang=zh-CN,zh,en-US,en',
  '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
  '--stealth-cdp',
], { attachCdp: true });
