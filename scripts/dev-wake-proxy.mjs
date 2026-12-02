import http from 'node:http';
import net from 'node:net';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(HERE, '..');
const NEXT_BIN = path.join(PROJECT_ROOT, 'node_modules', 'next', 'dist', 'bin', 'next');

const PUBLIC_PORT = Number(process.env.PUBLIC_PORT || 3002);
const INTERNAL_PORT = Number(process.env.INTERNAL_PORT || 3102);
const IDLE_TIMEOUT_MS = Number(process.env.IDLE_TIMEOUT_MS || 15 * 60 * 1000);
const START_TIMEOUT_MS = 45_000;
const PROBE_INTERVAL_MS = 150;
const IDLE_CHECK_INTERVAL_MS = 30_000;

let child = null;
let isReady = false;
let startPromise = null;
let stopping = false;
let killTimer = null;
let shutDownRequested = false;
let lastActivity = Date.now();
let activeHttpRequests = 0;
const activeWebSockets = new Set();

function log(message) {
  console.log(`[${new Date().toISOString()}] [rashmi-dev-proxy] ${message}`);
}

function logError(message, err) {
  const detail = err instanceof Error ? err.stack || err.message : String(err);
  console.error(`[${new Date().toISOString()}] [rashmi-dev-proxy] ${message}: ${detail}`);
}

function probePort(port, host = '127.0.0.1') {
  return new Promise((resolve) => {
    const socket = net.connect({ port, host });
    const done = (ok) => {
      socket.removeAllListeners();
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(300);
    socket.once('connect', () => done(true));
    socket.once('timeout', () => done(false));
    socket.once('error', () => done(false));
  });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function waitForChildExit(target) {
  return new Promise((resolve) => {
    if (!target || target.exitCode !== null || target.signalCode !== null) {
      resolve();
      return;
    }
    target.once('exit', () => resolve());
  });
}

function stopNext(reason) {
  if (!child || stopping) {
    return Promise.resolve();
  }
  const target = child;
  const pid = target.pid;
  stopping = true;
  isReady = false;
  startPromise = null;
  log(`Stopping next dev (pid ${pid}): ${reason}`);

  if (pid) {
    try {
      process.kill(-pid, 'SIGTERM');
    } catch (err) {
      if (err?.code !== 'ESRCH') {
        logError(`Failed sending SIGTERM to -${pid}`, err);
      }
    }
  }

  if (killTimer) {
    clearTimeout(killTimer);
  }
  killTimer = setTimeout(() => {
    killTimer = null;
    if (child === target && pid) {
      log(`Force-killing next dev group -${pid} with SIGKILL`);
      try {
        process.kill(-pid, 'SIGKILL');
      } catch (err) {
        if (err?.code !== 'ESRCH') {
          logError(`Failed sending SIGKILL to -${pid}`, err);
        }
      }
    }
  }, 5_000);
  killTimer.unref();

  return waitForChildExit(target);
}

async function ensureNextRunning() {
  if (isReady && child && !child.killed && !stopping) {
    return;
  }
  if (startPromise) {
    return startPromise;
  }

  startPromise = (async () => {
    if (stopping && child) {
      await waitForChildExit(child);
    }
    if (shutDownRequested) {
      throw new Error('Proxy is shutting down');
    }

    log(`Waking next dev on 127.0.0.1:${INTERNAL_PORT}...`);
    const spawned = spawn(
      process.execPath,
      [NEXT_BIN, 'dev', '-H', '127.0.0.1', '-p', String(INTERNAL_PORT)],
      {
        cwd: PROJECT_ROOT,
        env: {
          ...process.env,
          PORT: String(INTERNAL_PORT),
          HOSTNAME: '127.0.0.1',
        },
        stdio: ['ignore', 'pipe', 'pipe'],
        detached: true,
      }
    );

    child = spawned;
    isReady = false;
    stopping = false;
    let exitedEarly = false;
    let exitDetail = '';

    spawned.stdout?.on('data', (chunk) => {
      process.stdout.write(chunk);
    });
    spawned.stderr?.on('data', (chunk) => {
      process.stderr.write(chunk);
    });

    spawned.on('error', (err) => {
      logError('next dev process error', err);
    });

    spawned.on('exit', (code, signal) => {
      if (killTimer) {
        clearTimeout(killTimer);
        killTimer = null;
      }
      exitedEarly = true;
      exitDetail = `code=${code} signal=${signal}`;
      if (child === spawned) {
        child = null;
        isReady = false;
        stopping = false;
        startPromise = null;
      }
      log(`next dev exited (${exitDetail})`);
    });

    const deadline = Date.now() + START_TIMEOUT_MS;
    while (Date.now() < deadline) {
      if (exitedEarly || child !== spawned || stopping || shutDownRequested) {
        throw new Error(`next dev exited before becoming ready (${exitDetail || 'stopped'})`);
      }
      if (await probePort(INTERNAL_PORT, '127.0.0.1')) {
        isReady = true;
        lastActivity = Date.now();
        log(`next dev ready on 127.0.0.1:${INTERNAL_PORT}`);
        return;
      }
      await sleep(PROBE_INTERVAL_MS);
    }

    await stopNext('startup timeout');
    throw new Error(`Timed out waiting ${START_TIMEOUT_MS}ms for next dev to listen on ${INTERNAL_PORT}`);
  })();

  try {
    await startPromise;
  } finally {
    if (!isReady) {
      startPromise = null;
    }
  }
}

const MAX_API_WRITE_BYTES = 5 * 1024 * 1024;

function readBufferedBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let settled = false;

    const cleanup = () => {
      req.removeListener('data', onData);
      req.removeListener('end', onEnd);
      req.removeListener('error', onError);
      req.removeListener('aborted', onAborted);
    };

    const onData = (chunk) => {
      if (settled) return;
      total += chunk.length;
      if (total > maxBytes) {
        settled = true;
        cleanup();
        reject(Object.assign(new Error('Request body too large'), { statusCode: 413 }));
        return;
      }
      chunks.push(chunk);
    };

    const onEnd = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(Buffer.concat(chunks));
    };

    const onError = (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };

    const onAborted = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(Object.assign(new Error('Client aborted before body completed'), { statusCode: 499 }));
    };

    req.on('data', onData);
    req.on('end', onEnd);
    req.on('error', onError);
    req.on('aborted', onAborted);
  });
}

async function handleBufferedApiWrite(req, res, finish) {
  let bodyBuffer;
  try {
    bodyBuffer = await readBufferedBody(req, MAX_API_WRITE_BYTES);
  } catch (err) {
    const statusCode = err?.statusCode || 400;
    if (statusCode !== 499) {
      logError('Failed reading API write body', err);
    }
    if (!res.headersSent && !res.destroyed) {
      res.writeHead(statusCode === 413 ? 413 : 400, { 'content-type': 'text/plain; charset=utf-8' });
      res.end(err instanceof Error ? err.message : 'Bad Request\n');
    } else if (!res.destroyed) {
      res.end();
    }
    finish();
    return;
  }

  try {
    await ensureNextRunning();
  } catch (err) {
    logError('Wake failed for API write request', err);
    if (!res.headersSent && !res.destroyed) {
      res.writeHead(502, { 'content-type': 'text/plain; charset=utf-8' });
      res.end(`Failed to start Next.js dev server: ${err instanceof Error ? err.message : String(err)}\n`);
    } else if (!res.destroyed) {
      res.end();
    }
    finish();
    return;
  }

  const headers = { ...req.headers };
  delete headers['transfer-encoding'];
  headers['content-length'] = String(bodyBuffer.length);

  const proxyReq = http.request(
    {
      hostname: '127.0.0.1',
      port: INTERNAL_PORT,
      path: req.url,
      method: req.method,
      headers,
    },
    (proxyRes) => {
      if (!res.headersSent && !res.destroyed) {
        res.writeHead(proxyRes.statusCode || 502, proxyRes.headers);
      }
      if (!res.destroyed) {
        proxyRes.pipe(res);
      } else {
        proxyRes.resume();
      }
      proxyRes.once('end', finish);
      proxyRes.once('error', (err) => {
        logError('Upstream response error', err);
        if (!res.destroyed) {
          res.destroy(err);
        }
        finish();
      });
    }
  );

  proxyReq.once('error', (err) => {
    logError('Upstream write request error', err);
    if (!res.headersSent && !res.destroyed) {
      res.writeHead(502, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('Bad Gateway: Next.js dev server unavailable\n');
    } else if (!res.destroyed) {
      res.destroy(err);
    }
    finish();
  });

  // Intentionally do NOT destroy proxyReq if the client closes early (e.g., tab close after keepalive/sendBeacon)
  // so the completed ledger write still finishes persisting on next dev.
  proxyReq.end(bodyBuffer);
}

async function handleRequest(req, res) {
  lastActivity = Date.now();
  activeHttpRequests += 1;

  let finished = false;
  const finish = () => {
    if (finished) return;
    finished = true;
    activeHttpRequests = Math.max(0, activeHttpRequests - 1);
    lastActivity = Date.now();
  };

  res.once('finish', finish);
  res.once('close', finish);

  const isLedgerWrite =
    (req.method === 'PUT' || req.method === 'POST') && (req.url || '').startsWith('/api/');
  if (isLedgerWrite) {
    await handleBufferedApiWrite(req, res, finish);
    return;
  }

  req.pause();

  try {
    await ensureNextRunning();
  } catch (err) {
    logError('Wake failed for HTTP request', err);
    if (!res.headersSent && !res.destroyed) {
      res.writeHead(502, { 'content-type': 'text/plain; charset=utf-8' });
      res.end(`Failed to start Next.js dev server: ${err instanceof Error ? err.message : String(err)}\n`);
    } else if (!res.destroyed) {
      res.end();
    }
    finish();
    return;
  }

  const proxyReq = http.request(
    {
      hostname: '127.0.0.1',
      port: INTERNAL_PORT,
      path: req.url,
      method: req.method,
      headers: req.headers,
    },
    (proxyRes) => {
      if (!res.headersSent && !res.destroyed) {
        res.writeHead(proxyRes.statusCode || 502, proxyRes.headers);
      }
      proxyRes.pipe(res);
      proxyRes.once('error', (err) => {
        logError('Upstream response error', err);
        if (!res.destroyed) {
          res.destroy(err);
        }
        finish();
      });
    }
  );

  proxyReq.once('error', (err) => {
    logError('Upstream request error', err);
    if (!res.headersSent && !res.destroyed) {
      res.writeHead(502, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('Bad Gateway: Next.js dev server unavailable\n');
    } else if (!res.destroyed) {
      res.destroy(err);
    }
    finish();
  });

  req.once('aborted', () => {
    proxyReq.destroy();
    finish();
  });

  req.once('error', (err) => {
    logError('Client request error', err);
    proxyReq.destroy(err);
    finish();
  });

  res.once('close', () => {
    if (!res.writableEnded) {
      proxyReq.destroy();
    }
  });

  req.pipe(proxyReq);
  req.resume();
}

function buildRawUpgradeRequest(req) {
  const lines = [`${req.method} ${req.url} HTTP/${req.httpVersion}`];
  for (let i = 0; i < req.rawHeaders.length; i += 2) {
    lines.push(`${req.rawHeaders[i]}: ${req.rawHeaders[i + 1]}`);
  }
  lines.push('', '');
  return lines.join('\r\n');
}

async function handleUpgrade(req, clientSocket, head) {
  lastActivity = Date.now();
  activeWebSockets.add(clientSocket);

  const cleanupSocket = () => {
    if (activeWebSockets.delete(clientSocket)) {
      lastActivity = Date.now();
    }
  };

  clientSocket.once('close', cleanupSocket);
  clientSocket.once('error', () => {
    cleanupSocket();
  });

  try {
    await ensureNextRunning();
  } catch (err) {
    logError('Wake failed for WebSocket upgrade', err);
    cleanupSocket();
    if (!clientSocket.destroyed) {
      clientSocket.destroy();
    }
    return;
  }

  if (clientSocket.destroyed) {
    cleanupSocket();
    return;
  }

  const upstream = net.connect(INTERNAL_PORT, '127.0.0.1');

  upstream.once('connect', () => {
    if (clientSocket.destroyed) {
      upstream.destroy();
      return;
    }
    upstream.write(buildRawUpgradeRequest(req));
    if (head && head.length > 0) {
      upstream.write(head);
    }
    clientSocket.pipe(upstream);
    upstream.pipe(clientSocket);
  });

  upstream.once('error', (err) => {
    if (err?.code !== 'ECONNRESET' && err?.code !== 'EPIPE') {
      logError('Upstream WebSocket error', err);
    }
    if (!clientSocket.destroyed) {
      clientSocket.destroy();
    }
  });

  upstream.once('close', () => {
    if (!clientSocket.destroyed) {
      clientSocket.destroy();
    }
  });

  clientSocket.once('close', () => {
    if (!upstream.destroyed) {
      upstream.destroy();
    }
  });

  clientSocket.once('error', (err) => {
    if (err?.code !== 'ECONNRESET' && err?.code !== 'EPIPE') {
      logError('Client WebSocket error', err);
    }
    if (!upstream.destroyed) {
      upstream.destroy();
    }
  });
}

const idleTimer = setInterval(() => {
  if (
    child &&
    isReady &&
    !stopping &&
    activeHttpRequests === 0 &&
    activeWebSockets.size === 0 &&
    Date.now() - lastActivity >= IDLE_TIMEOUT_MS
  ) {
    stopNext(`idle timeout (${Math.round(IDLE_TIMEOUT_MS / 1000)}s)`).catch((err) => {
      logError('Error stopping idle next dev', err);
    });
  }
}, IDLE_CHECK_INTERVAL_MS);
idleTimer.unref();

const servers = [];

function createProxyServer() {
  const server = http.createServer((req, res) => {
    handleRequest(req, res).catch((err) => {
      logError('Unhandled error in handleRequest', err);
      if (!res.headersSent && !res.destroyed) {
        res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' });
        res.end('Internal proxy error\n');
      }
    });
  });

  server.on('upgrade', (req, socket, head) => {
    handleUpgrade(req, socket, head).catch((err) => {
      logError('Unhandled error in handleUpgrade', err);
      if (!socket.destroyed) {
        socket.destroy();
      }
    });
  });

  return server;
}

function listenOn(host, required) {
  return new Promise((resolve, reject) => {
    const server = createProxyServer();
    server.once('error', (err) => {
      if (required) {
        reject(err);
      } else {
        log(`Optional listener on [${host}]:${PUBLIC_PORT} skipped (${err.code || err.message})`);
        resolve(null);
      }
    });
    server.listen(PUBLIC_PORT, host, () => {
      servers.push(server);
      log(`Listening on http://${host === '::1' ? '[::1]' : host}:${PUBLIC_PORT} -> next dev :${INTERNAL_PORT}`);
      resolve(server);
    });
  });
}

async function shutdown(signal) {
  if (shutDownRequested) return;
  shutDownRequested = true;
  log(`Received ${signal}, shutting down...`);
  clearInterval(idleTimer);

  for (const socket of activeWebSockets) {
    try {
      socket.destroy();
    } catch {}
  }

  await Promise.all(
    servers.map(
      (server) =>
        new Promise((resolve) => {
          server.close(() => resolve());
        })
    )
  );

  await stopNext(`proxy shutdown (${signal})`);
  process.exit(0);
}

process.on('SIGINT', () => {
  shutdown('SIGINT').catch(() => process.exit(1));
});
process.on('SIGTERM', () => {
  shutdown('SIGTERM').catch(() => process.exit(1));
});

async function main() {
  await listenOn('127.0.0.1', true);
  await listenOn('::1', false);
  log(`Wake-on-refresh proxy active (idle sleep after ${Math.round(IDLE_TIMEOUT_MS / 60000)}m)`);
}

main().catch((err) => {
  logError('Failed to start proxy', err);
  process.exit(1);
});
