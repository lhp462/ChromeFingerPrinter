import net from 'node:net';
import http from 'node:http';
import tls from 'node:tls';
import crypto from 'node:crypto';
import { performance } from 'node:perf_hooks';

export function isIpLiteral(host) {
  return net.isIP(String(host || '').replace(/^\[|\]$/g, '')) !== 0;
}

export function redactProxyUrl(raw) {
  return String(raw || '').trim().replace(/\/\/[^:@/\s]+(?::[^@/\s]*)?@/, '//***@');
}

export function hashProxyKey(raw) {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  return crypto.createHash('sha256').update(trimmed).digest('hex').slice(0, 16);
}

/**
 * Parse proxy URLs such as:
 * - socks5://127.0.0.1:7890
 * - socks5://user:pass@1.2.3.4:1080
 * - socks5h://user:pass@proxy.example.com:1080
 * - http://user:pass@1.2.3.4:8080
 * - 1.2.3.4:1080 (defaults to socks5)
 */
export function parseProxySpec(raw) {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return null;
  const withScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed)
    ? trimmed
    : `socks5://${trimmed}`;
  let u;
  try {
    u = new URL(withScheme);
  } catch {
    throw new Error(`代理地址格式无效：${trimmed}`);
  }
  const rawScheme = u.protocol.replace(/:$/, '').toLowerCase();
  const scheme = rawScheme === 'socks5h' || rawScheme === 'socks' ? 'socks5' : rawScheme;
  if (!['socks5', 'http', 'https'].includes(scheme)) {
    throw new Error(`暂不支持的代理协议：${rawScheme}（支持 socks5 / http / https）`);
  }
  const host = u.hostname.replace(/^\[|\]$/g, '');
  const port = Number(u.port || (scheme === 'socks5' ? 1080 : scheme === 'https' ? 443 : 8080));
  if (!host || !Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new Error(`代理主机或端口无效：${trimmed}`);
  }
  const username = u.username ? decodeURIComponent(u.username) : '';
  const password = u.password ? decodeURIComponent(u.password) : '';
  const hasAuth = Boolean(username || password);
  const hostFmt = host.includes(':') ? `[${host}]` : host;
  return {
    scheme,
    host,
    port,
    username,
    password,
    hasAuth,
    chromiumProxyUrl: `${scheme}://${hostFmt}:${port}`,
    raw: trimmed,
  };
}

class SocketReader {
  constructor(socket) {
    this.socket = socket;
    this.buf = Buffer.alloc(0);
    this.closed = false;
    this.error = null;
    this.waiter = null;

    this._onData = (chunk) => {
      this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : chunk;
      this._tryResolve();
    };
    this._onError = (err) => {
      this.error = err;
      this._tryReject(err);
    };
    this._onClose = () => {
      this.closed = true;
      this._tryReject(new Error('Proxy socket closed during handshake'));
    };

    socket.on('data', this._onData);
    socket.on('error', this._onError);
    socket.on('close', this._onClose);
  }

  _tryResolve() {
    if (!this.waiter) return;
    if (this.waiter.kind === 'exact' && this.buf.length >= this.waiter.length) {
      const { resolve, timer, length } = this.waiter;
      this.waiter = null;
      clearTimeout(timer);
      const out = this.buf.subarray(0, length);
      this.buf = this.buf.subarray(length);
      resolve(out);
    } else if (this.waiter.kind === 'until') {
      const idx = this.buf.indexOf(this.waiter.marker);
      if (idx !== -1) {
        const { resolve, timer, marker } = this.waiter;
        this.waiter = null;
        clearTimeout(timer);
        const out = this.buf.subarray(0, idx);
        this.buf = this.buf.subarray(idx + marker.length);
        resolve(out);
      } else if (this.buf.length > 16384) {
        this._tryReject(new Error('Proxy header too large'));
      }
    }
  }

  _tryReject(err) {
    if (!this.waiter) return;
    const { reject, timer } = this.waiter;
    this.waiter = null;
    clearTimeout(timer);
    reject(err);
  }

  readExact(length, timeoutMs = 8000) {
    if (this.buf.length >= length) {
      const out = this.buf.subarray(0, length);
      this.buf = this.buf.subarray(length);
      return Promise.resolve(out);
    }
    if (this.error) return Promise.reject(this.error);
    if (this.closed) return Promise.reject(new Error('Proxy socket closed during handshake'));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiter = null;
        reject(new Error('Proxy handshake timeout'));
      }, timeoutMs);
      this.waiter = { kind: 'exact', length, resolve, reject, timer };
    });
  }

  readUntil(marker, timeoutMs = 8000) {
    const idx = this.buf.indexOf(marker);
    if (idx !== -1) {
      const out = this.buf.subarray(0, idx);
      this.buf = this.buf.subarray(idx + marker.length);
      return Promise.resolve(out);
    }
    if (this.error) return Promise.reject(this.error);
    if (this.closed) return Promise.reject(new Error('Proxy socket closed during handshake'));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiter = null;
        reject(new Error('Proxy header timeout'));
      }, timeoutMs);
      this.waiter = { kind: 'until', marker, resolve, reject, timer };
    });
  }

  detachRemainder() {
    this.socket.off('data', this._onData);
    this.socket.off('error', this._onError);
    this.socket.off('close', this._onClose);
    const rem = this.buf;
    this.buf = Buffer.alloc(0);
    return rem;
  }
}

function connectTcp(host, port, timeoutMs = 8000) {
  return new Promise((resolve, reject) => {
    const sock = net.connect({ host, port });
    const timer = setTimeout(() => {
      sock.destroy();
      reject(new Error(`连接代理 ${host}:${port} 超时`));
    }, timeoutMs);
    sock.once('connect', () => {
      clearTimeout(timer);
      resolve(sock);
    });
    sock.once('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

/**
 * Establish a tunnelled TCP socket to targetHost:targetPort via an upstream SOCKS5 proxy
 * (always sends ATYP=0x03 domain name when targetHost is not an IP so DNS stays remote).
 */
export async function connectViaSocks5(spec, targetHost, targetPort, timeoutMs = 8000) {
  const sock = await connectTcp(spec.host, spec.port, timeoutMs);
  const reader = new SocketReader(sock);
  try {
    // 1. Greeting: offer NO-AUTH (0x00) and USERNAME/PASSWORD (0x02) if credentials provided
    const methods = spec.hasAuth ? Buffer.from([0x05, 0x02, 0x00, 0x02]) : Buffer.from([0x05, 0x01, 0x00]);
    sock.write(methods);
    const greetResp = await reader.readExact(2, timeoutMs);
    if (greetResp[0] !== 0x05) throw new Error('上游代理不是有效的 SOCKS5 服务');
    const chosen = greetResp[1];
    if (chosen === 0xff) throw new Error('上游 SOCKS5 代理拒绝了认证方式');

    // 2. RFC 1929 Username/Password Auth
    if (chosen === 0x02) {
      const uBuf = Buffer.from(spec.username, 'utf8');
      const pBuf = Buffer.from(spec.password, 'utf8');
      if (uBuf.length > 255 || pBuf.length > 255) {
        throw new Error('SOCKS5 账号或密码长度超过 255 字节');
      }
      const authReq = Buffer.concat([
        Buffer.from([0x01, uBuf.length]),
        uBuf,
        Buffer.from([pBuf.length]),
        pBuf,
      ]);
      sock.write(authReq);
      const authResp = await reader.readExact(2, timeoutMs);
      if (authResp[1] !== 0x00) {
        throw new Error('上游 SOCKS5 代理账号或密码认证失败');
      }
    }

    // 3. CONNECT request (preserve hostname via ATYP=0x03 for remote DNS)
    const ipVer = net.isIP(targetHost);
    let addrPart;
    if (ipVer === 4) {
      addrPart = Buffer.from([0x01, ...targetHost.split('.').map(Number)]);
    } else {
      const hostBuf = Buffer.from(targetHost, 'utf8');
      addrPart = Buffer.concat([Buffer.from([0x03, hostBuf.length]), hostBuf]);
    }
    const portBuf = Buffer.alloc(2);
    portBuf.writeUInt16BE(targetPort, 0);
    sock.write(Buffer.concat([Buffer.from([0x05, 0x01, 0x00]), addrPart, portBuf]));

    const repHead = await reader.readExact(4, timeoutMs);
    if (repHead[0] !== 0x05 || repHead[1] !== 0x00) {
      throw new Error(`上游 SOCKS5 CONNECT 失败 (code=0x${repHead[1].toString(16)})`);
    }
    const atyp = repHead[3];
    if (atyp === 0x01) await reader.readExact(4 + 2, timeoutMs);
    else if (atyp === 0x04) await reader.readExact(16 + 2, timeoutMs);
    else if (atyp === 0x03) {
      const lenBuf = await reader.readExact(1, timeoutMs);
      await reader.readExact(lenBuf[0] + 2, timeoutMs);
    }
    const rem = reader.detachRemainder();
    sock._relayRemainder = rem;
    return sock;
  } catch (err) {
    reader.detachRemainder();
    sock.destroy();
    throw err;
  }
}

/**
 * Establish a tunnelled TCP socket via upstream HTTP CONNECT proxy.
 */
export async function connectViaHttpProxy(spec, targetHost, targetPort, timeoutMs = 8000) {
  const sock = spec.scheme === 'https'
    ? await new Promise((resolve, reject) => {
        const s = tls.connect({ host: spec.host, port: spec.port, servername: spec.host });
        const t = setTimeout(() => { s.destroy(); reject(new Error('HTTPS proxy connect timeout')); }, timeoutMs);
        s.once('secureConnect', () => { clearTimeout(t); resolve(s); });
        s.once('error', (e) => { clearTimeout(t); reject(e); });
      })
    : await connectTcp(spec.host, spec.port, timeoutMs);

  const reader = new SocketReader(sock);
  try {
    const headers = [
      `CONNECT ${targetHost}:${targetPort} HTTP/1.1`,
      `Host: ${targetHost}:${targetPort}`,
      'Proxy-Connection: Keep-Alive',
    ];
    if (spec.hasAuth) {
      const token = Buffer.from(`${spec.username}:${spec.password}`).toString('base64');
      headers.push(`Proxy-Authorization: Basic ${token}`);
    }
    sock.write(`${headers.join('\r\n')}\r\n\r\n`);

    const headBuf = await reader.readUntil(Buffer.from('\r\n\r\n'), timeoutMs);
    const respText = headBuf.toString('latin1');
    const statusLine = respText.split('\r\n')[0] || '';
    if (!/\s200\b/.test(statusLine)) {
      throw new Error(`HTTP 代理 CONNECT 失败：${statusLine}`);
    }
    sock._relayRemainder = reader.detachRemainder();
    return sock;
  } catch (err) {
    reader.detachRemainder();
    sock.destroy();
    throw err;
  }
}

/**
 * Start a local unauthenticated loopback proxy relay on 127.0.0.1:<ephemeralPort>
 * that authenticates to an upstream authenticated SOCKS5 or HTTP proxy.
 */
export async function createLocalAuthProxyRelay(spec) {
  if (spec.scheme === 'socks5') {
    const srv = net.createServer(async (client) => {
      client.on('error', () => {});
      const reader = new SocketReader(client);
      let upstream = null;
      try {
        // 1. Local SOCKS5 greeting from Chromium
        const head = await reader.readExact(2, 10000);
        if (head[0] !== 0x05) { reader.detachRemainder(); client.destroy(); return; }
        const nMethods = head[1];
        await reader.readExact(nMethods, 10000);
        client.write(Buffer.from([0x05, 0x00])); // NO-AUTH

        // 2. Local SOCKS5 CONNECT request from Chromium
        const reqHead = await reader.readExact(4, 10000);
        if (reqHead[0] !== 0x05 || reqHead[1] !== 0x01) {
          reader.detachRemainder();
          client.write(Buffer.from([0x05, 0x07, 0x00, 0x01, 0, 0, 0, 0, 0, 0]));
          client.end();
          return;
        }
        const atyp = reqHead[3];
        let targetHost = '';
        if (atyp === 0x01) {
          const b = await reader.readExact(4, 10000);
          targetHost = `${b[0]}.${b[1]}.${b[2]}.${b[3]}`;
        } else if (atyp === 0x03) {
          const lenB = await reader.readExact(1, 10000);
          const hostB = await reader.readExact(lenB[0], 10000);
          targetHost = hostB.toString('utf8');
        } else if (atyp === 0x04) {
          const b = await reader.readExact(16, 10000);
          const parts = [];
          for (let i = 0; i < 16; i += 2) parts.push(b.readUInt16BE(i).toString(16));
          targetHost = parts.join(':');
        } else {
          reader.detachRemainder();
          client.write(Buffer.from([0x05, 0x08, 0x00, 0x01, 0, 0, 0, 0, 0, 0]));
          client.end();
          return;
        }
        const portB = await reader.readExact(2, 10000);
        const targetPort = portB.readUInt16BE(0);
        const clientRem = reader.detachRemainder();

        upstream = await connectViaSocks5(spec, targetHost, targetPort, 15000);
        upstream.on('error', () => client.destroy());
        client.write(Buffer.from([0x05, 0x00, 0x00, 0x01, 0, 0, 0, 0, 0, 0]));
        if (upstream._relayRemainder?.length) client.write(upstream._relayRemainder);
        if (clientRem.length) upstream.write(clientRem);
        client.pipe(upstream);
        upstream.pipe(client);
      } catch {
        reader.detachRemainder();
        try { client.write(Buffer.from([0x05, 0x05, 0x00, 0x01, 0, 0, 0, 0, 0, 0])); } catch {}
        client.destroy();
        if (upstream) upstream.destroy();
      }
    });

    await new Promise((resolve, reject) => {
      srv.once('error', reject);
      srv.listen(0, '127.0.0.1', () => resolve());
    });
    const port = srv.address().port;
    return {
      port,
      scheme: 'socks5',
      chromiumProxyUrl: `socks5://127.0.0.1:${port}`,
      close: () => { try { srv.close(); } catch {} },
    };
  }

  // HTTP / HTTPS upstream proxy -> local HTTP relay injecting Proxy-Authorization
  const authHeader = `Basic ${Buffer.from(`${spec.username}:${spec.password}`).toString('base64')}`;
  const srv = http.createServer((req, res) => {
    const headers = { ...req.headers, 'proxy-authorization': authHeader };
    const upReq = http.request({
      host: spec.host,
      port: spec.port,
      method: req.method,
      path: req.url,
      headers,
    }, (upRes) => {
      res.writeHead(upRes.statusCode || 502, upRes.headers);
      upRes.pipe(res);
    });
    upReq.on('error', () => {
      if (!res.headersSent) res.writeHead(502);
      res.end('Upstream proxy error');
    });
    req.pipe(upReq);
  });

  srv.on('connect', async (req, clientSocket, head) => {
    clientSocket.on('error', () => {});
    const [targetHost, rawPort] = String(req.url || '').split(':');
    const targetPort = Number(rawPort || 443);
    try {
      const upstream = await connectViaHttpProxy(spec, targetHost, targetPort, 15000);
      upstream.on('error', () => clientSocket.destroy());
      clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (head && head.length) upstream.write(head);
      upstream.pipe(clientSocket);
      clientSocket.pipe(upstream);
    } catch {
      try { clientSocket.write('HTTP/1.1 502 Bad Gateway\r\n\r\n'); } catch {}
      clientSocket.destroy();
    }
  });

  await new Promise((resolve, reject) => {
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => resolve());
  });
  const port = srv.address().port;
  return {
    port,
    scheme: 'http',
    chromiumProxyUrl: `http://127.0.0.1:${port}`,
    close: () => { try { srv.close(); } catch {} },
  };
}

async function httpGetOverSocket(sock, host, path, timeoutMs = 8000) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    const timer = setTimeout(() => {
      sock.destroy();
      reject(new Error('Exit IP probe response timeout'));
    }, timeoutMs);
    sock.on('data', (c) => chunks.push(c));
    sock.on('error', (e) => { clearTimeout(timer); reject(e); });
    sock.on('end', () => {
      clearTimeout(timer);
      const raw = Buffer.concat(chunks).toString('utf8');
      const sep = raw.indexOf('\r\n\r\n');
      const body = sep !== -1 ? raw.slice(sep + 4) : raw;
      resolve(body.trim());
    });
    sock.write(
      `GET ${path} HTTP/1.1\r\nHost: ${host}\r\nUser-Agent: curl/8.7.1\r\nAccept: application/json,text/plain\r\nConnection: close\r\n\r\n`
    );
  });
}

/**
 * Probe the actual public exit IP (+ optional country/timezone) via a proxy or directly.
 */
export async function probeProxyExitIp(proxyRaw, timeoutMs = 8000) {
  const started = Date.now();
  const spec = proxyRaw ? parseProxySpec(proxyRaw) : null;

  const endpoints = [
    {
      host: 'ip-api.com',
      port: 80,
      path: '/json/?fields=status,query,country,city,timezone',
      parse: (body) => {
        const j = JSON.parse(body);
        if (j.status === 'success' && isIpLiteral(j.query)) {
          return { ip: j.query, country: j.country || '', city: j.city || '', timezone: j.timezone || '' };
        }
        return null;
      },
    },
    {
      host: 'api.ipify.org',
      port: 80,
      path: '/?format=json',
      parse: (body) => {
        const j = JSON.parse(body);
        return isIpLiteral(j.ip) ? { ip: j.ip, country: '', city: '', timezone: '' } : null;
      },
    },
    {
      host: 'ifconfig.me',
      port: 80,
      path: '/ip',
      parse: (body) => {
        const ip = body.trim();
        return isIpLiteral(ip) ? { ip, country: '', city: '', timezone: '' } : null;
      },
    },
  ];

  let lastErr = null;
  for (const ep of endpoints) {
    let sock = null;
    try {
      if (!spec) {
        sock = await connectTcp(ep.host, ep.port, timeoutMs);
      } else if (spec.scheme === 'socks5') {
        sock = await connectViaSocks5(spec, ep.host, ep.port, timeoutMs);
      } else {
        sock = await connectViaHttpProxy(spec, ep.host, ep.port, timeoutMs);
      }
      const body = await httpGetOverSocket(sock, ep.host, ep.path, timeoutMs);
      const parsed = ep.parse(body);
      if (parsed?.ip) {
        return {
          ok: true,
          ...parsed,
          latencyMs: Date.now() - started,
          viaProxy: Boolean(spec),
        };
      }
    } catch (err) {
      lastErr = err;
    } finally {
      if (sock) try { sock.destroy(); } catch {}
    }
  }
  return {
    ok: false,
    error: lastErr?.message || '无法探测出口 IP，请检查代理地址与网络连通性',
    latencyMs: Date.now() - started,
  };
}

function classifyProxyError(err) {
  const code = String(err?.code || '').toUpperCase();
  const msg = String(err?.message || '');
  const lower = msg.toLowerCase();
  if (err?.proxyErrorCode) {
    return {
      errorCode: err.proxyErrorCode,
      errorLabel: err.proxyErrorLabel || '不可用',
      fatalToProxy: Boolean(err.fatalToProxy),
    };
  }
  if (lower.includes('407') || msg.includes('认证失败') || msg.includes('拒绝了认证')) {
    return { errorCode: 'auth', errorLabel: '认证失败', fatalToProxy: true };
  }
  if (code === 'ECONNREFUSED' || lower.includes('econnrefused')) {
    return { errorCode: 'refused', errorLabel: '拒绝连接', fatalToProxy: true };
  }
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN' || lower.includes('enotfound')) {
    return { errorCode: 'dns', errorLabel: '域名无效', fatalToProxy: true };
  }
  if (code === 'EHOSTUNREACH' || code === 'ENETUNREACH') {
    return { errorCode: 'unreachable', errorLabel: '网络不可达', fatalToProxy: true };
  }
  if (code === 'ETIMEDOUT' || lower.includes('timeout') || msg.includes('超时')) {
    return { errorCode: 'timeout', errorLabel: '超时', fatalToProxy: msg.includes('连接代理') };
  }
  if (lower.includes('econnreset') || msg.includes('closed during handshake')) {
    return { errorCode: 'reset', errorLabel: '连接中断', fatalToProxy: false };
  }
  return { errorCode: 'unreachable', errorLabel: '不可用', fatalToProxy: false };
}

function readHttpStatusLine(sock, timeoutMs = 4500) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let buf = Buffer.alloc(0);
    const cleanup = () => {
      clearTimeout(timer);
      sock.off('data', onData);
      sock.off('error', onError);
      sock.off('end', onEnd);
      sock.off('close', onClose);
    };
    const finish = (err, val) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (err) reject(err);
      else resolve(val);
    };
    const timer = setTimeout(() => {
      try { sock.destroy(); } catch {}
      finish(new Error('目标响应超时'));
    }, timeoutMs);
    const onData = (chunk) => {
      buf = buf.length ? Buffer.concat([buf, chunk]) : chunk;
      const eol = buf.indexOf('\r\n');
      if (eol !== -1) {
        finish(null, buf.subarray(0, eol).toString('latin1'));
      } else if (buf.length > 4096) {
        finish(new Error('响应头异常'));
      }
    };
    const onError = (err) => finish(err);
    const onEnd = () => {
      if (buf.length) {
        const line = buf.toString('latin1').split(/\r?\n/)[0] || '';
        if (line) return finish(null, line);
      }
      finish(new Error('对端关闭连接'));
    };
    const onClose = () => finish(new Error('连接意外关闭'));

    sock.on('data', onData);
    sock.on('error', onError);
    sock.on('end', onEnd);
    sock.on('close', onClose);
  });
}

async function probeHttpProxyDirect204(spec, ep, timeoutMs) {
  const sock = spec.scheme === 'https'
    ? await new Promise((resolve, reject) => {
        const s = tls.connect({ host: spec.host, port: spec.port, servername: spec.host });
        const t = setTimeout(() => {
          s.destroy();
          reject(new Error(`连接代理 ${spec.host}:${spec.port} 超时`));
        }, timeoutMs);
        s.once('secureConnect', () => { clearTimeout(t); resolve(s); });
        s.once('error', (e) => { clearTimeout(t); reject(e); });
      })
    : await connectTcp(spec.host, spec.port, timeoutMs);

  try {
    sock.setNoDelay(true);
    const headers = [
      `GET http://${ep.host}${ep.path} HTTP/1.1`,
      `Host: ${ep.host}`,
      'User-Agent: Mozilla/5.0',
      'Proxy-Connection: close',
      'Connection: close',
    ];
    if (spec.hasAuth) {
      const token = Buffer.from(`${spec.username}:${spec.password}`).toString('base64');
      headers.push(`Proxy-Authorization: Basic ${token}`);
    }
    const statusPromise = readHttpStatusLine(sock, timeoutMs);
    sock.write(`${headers.join('\r\n')}\r\n\r\n`);
    const statusLine = await statusPromise;
    const m = /^HTTP\/\d(?:\.\d)?\s+(\d{3})\b/i.exec(statusLine);
    const statusCode = m ? Number(m[1]) : 0;
    if (statusCode === 407) {
      const err = new Error('HTTP 代理认证失败 (407)');
      err.proxyErrorCode = 'auth';
      err.proxyErrorLabel = '认证失败';
      err.fatalToProxy = true;
      throw err;
    }
    if (statusCode >= 200 && statusCode < 400) {
      return { statusCode, mode: 'http-direct' };
    }
    throw new Error(`HTTP 代理返回异常状态：${statusLine || 'empty'}`);
  } finally {
    try { sock.destroy(); } catch {}
  }
}

async function probeHttpProxyConnectTls204(spec, ep, timeoutMs) {
  const tunnel = await connectViaHttpProxy(spec, ep.host, 443, timeoutMs);
  let tlsSock = null;
  try {
    tunnel.setNoDelay(true);
    tlsSock = await new Promise((resolve, reject) => {
      const s = tls.connect({ socket: tunnel, servername: ep.host });
      const t = setTimeout(() => {
        s.destroy();
        reject(new Error('TLS 握手超时'));
      }, timeoutMs);
      s.once('secureConnect', () => { clearTimeout(t); resolve(s); });
      s.once('error', (e) => { clearTimeout(t); reject(e); });
    });
    const statusPromise = readHttpStatusLine(tlsSock, timeoutMs);
    tlsSock.write(
      `GET ${ep.path} HTTP/1.1\r\nHost: ${ep.host}\r\nUser-Agent: Mozilla/5.0\r\nConnection: close\r\n\r\n`
    );
    const statusLine = await statusPromise;
    const m = /^HTTP\/\d(?:\.\d)?\s+(\d{3})\b/i.exec(statusLine);
    const statusCode = m ? Number(m[1]) : 0;
    if (statusCode >= 200 && statusCode < 400) {
      return { statusCode, mode: 'http-connect-tls' };
    }
    throw new Error(`目标返回异常状态：${statusLine || 'empty'}`);
  } finally {
    if (tlsSock) try { tlsSock.destroy(); } catch {}
    try { tunnel.destroy(); } catch {}
  }
}

async function probeSocks5204(spec, ep, timeoutMs) {
  const sock = await connectViaSocks5(spec, ep.host, ep.port, timeoutMs);
  try {
    sock.setNoDelay(true);
    const statusPromise = readHttpStatusLine(sock, timeoutMs);
    sock.write(
      `GET ${ep.path} HTTP/1.1\r\nHost: ${ep.host}\r\nUser-Agent: Mozilla/5.0\r\nConnection: close\r\n\r\n`
    );
    const statusLine = await statusPromise;
    const m = /^HTTP\/\d(?:\.\d)?\s+(\d{3})\b/i.exec(statusLine);
    const statusCode = m ? Number(m[1]) : 0;
    if (statusCode >= 200 && statusCode < 400) {
      return { statusCode, mode: 'socks5' };
    }
    throw new Error(`目标返回异常状态：${statusLine || 'empty'}`);
  } finally {
    try { sock.destroy(); } catch {}
  }
}

/**
 * Lightweight end-to-end proxy latency probe (204 URL test through the proxy tunnel).
 * - Measures real end-to-end RTT (even for local Clash/Mihomo loopback proxies).
 * - Handles SOCKS5 / HTTP / HTTPS with or without auth, zero rate limits, ~60B traffic.
 * - Fast-fails on invalid syntax, proxy connection refusal, DNS failure, or auth failure.
 */
export async function probeProxyLatency(proxyRaw, timeoutMs = 4500) {
  const trimmed = String(proxyRaw || '').trim();
  const checkedAt = new Date().toISOString();
  if (!trimmed) {
    return {
      ok: false,
      status: 'direct',
      latencyMs: null,
      checkedAt,
      proxyHash: '',
    };
  }

  const proxyHash = hashProxyKey(trimmed);
  let spec;
  try {
    spec = parseProxySpec(trimmed);
  } catch (err) {
    return {
      ok: false,
      status: 'invalid',
      latencyMs: null,
      errorCode: 'invalid',
      errorLabel: '格式无效',
      error: redactProxyUrl(err.message || '代理地址格式无效'),
      checkedAt,
      proxyHash,
    };
  }

  const endpoints = [
    { host: 'www.gstatic.com', port: 80, path: '/generate_204' },
    { host: 'cp.cloudflare.com', port: 80, path: '/generate_204' },
  ];

  let lastErr = null;
  for (const ep of endpoints) {
    let attemptStart = performance.now();
    try {
      let res;
      if (spec.scheme === 'socks5') {
        res = await probeSocks5204(spec, ep, timeoutMs);
      } else {
        try {
          res = await probeHttpProxyDirect204(spec, ep, timeoutMs);
        } catch (directErr) {
          const info = classifyProxyError(directErr);
          if (info.fatalToProxy) throw directErr;
          // Some HTTP proxies only allow CONNECT :443; reset timer so latency reflects actual path
          attemptStart = performance.now();
          res = await probeHttpProxyConnectTls204(spec, ep, timeoutMs);
        }
      }
      const latencyMs = Math.max(1, Math.round(performance.now() - attemptStart));
      const grade = latencyMs < 150 ? 'fast' : latencyMs <= 450 ? 'medium' : 'slow';
      return {
        ok: true,
        status: 'ok',
        grade,
        latencyMs,
        statusCode: res.statusCode,
        endpoint: ep.host,
        scheme: spec.scheme,
        checkedAt: new Date().toISOString(),
        proxyHash,
      };
    } catch (err) {
      lastErr = err;
      const info = classifyProxyError(err);
      if (info.fatalToProxy) break;
    }
  }

  const classified = classifyProxyError(lastErr);
  return {
    ok: false,
    status: 'error',
    grade: 'error',
    latencyMs: null,
    errorCode: classified.errorCode,
    errorLabel: classified.errorLabel,
    error: redactProxyUrl(lastErr?.message || '代理连接失败'),
    checkedAt: new Date().toISOString(),
    proxyHash,
  };
}
