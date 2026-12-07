// capture-shots.mjs: take the game's screenshots with headless Chrome
// over the DevTools protocol, using only the Node standard library.
// It serves game/ on loopback, navigates to each ?shot= scene from
// shots.json, waits for window.__shotReady (two identical paints), and
// captures a JPEG. Nothing is edited or composited afterwards.
// Usage: node tools/capture-shots.mjs [--chrome /path/to/chrome]
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const root = join(here, '..');
const CHROME = process.argv.includes('--chrome')
  ? process.argv[process.argv.indexOf('--chrome') + 1]
  : '/opt/meta-chromium/chrome';
// This Chromium build refuses to start without the Hatch WebGL domain
// policy: the all-origins contract shipped with the browser payload.
const WEBGL_POLICY = '/var/lib/hatch-browser/rootfs-base/usr/share/hatch/chromium/webgl-allowed-domains.txt';
const WEBGL_POLICY_SHA = '8097045f0459c96c4cdc76e3a1af4e0f43f640b4b59c43d6db35e3641c0264c6';
const PORT = 8080;
const SHOTS = JSON.parse(readFileSync(join(root, 'shots.json'), 'utf8'));

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitFor(url, timeoutMs, label) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok || res.status === 404) return res;
    } catch {
      // Not up yet.
    }
    await sleep(200);
  }
  throw new Error('timed out waiting for ' + label);
}

function cdp(ws, method, params) {
  return new Promise((resolve, reject) => {
    const id = (cdp.nextId += 1);
    const onMessage = (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id !== id) return;
      ws.removeEventListener('message', onMessage);
      if (msg.error) reject(new Error(method + ': ' + msg.error.message));
      else resolve(msg.result);
    };
    ws.addEventListener('message', onMessage);
    ws.send(JSON.stringify({ id, method, params: params ?? {} }));
  });
}
cdp.nextId = 0;

async function main() {
  // file:// avoids this build's Local Network Access block on loopback
  // HTTP; the game is plain static files and renders identically.
  const profile = mkdtempSync(join(tmpdir(), 'starfall-chrome-'));
  let chrome = null;
  try {
    chrome = spawn(CHROME, [
      '--headless=new',
      '--no-sandbox',
      '--disable-gpu',
      `--hatch-webgl-allowed-domains-file=${WEBGL_POLICY}`,
      `--hatch-webgl-allowed-domains-sha256=${WEBGL_POLICY_SHA}`,
      '--remote-debugging-port=9222',
      `--user-data-dir=${profile}`,
      '--window-size=1200,750',
      '--hide-scrollbars',
      '--force-device-scale-factor=1',
      '--no-first-run',
      'about:blank',
    ], { stdio: 'ignore' });
    await waitFor('http://127.0.0.1:9222/json/version', 20000, 'Chrome DevTools');
    const targets = await (await fetch('http://127.0.0.1:9222/json/list')).json();
    const page = targets.find((t) => t.type === 'page');
    if (!page) throw new Error('no page target');
    const ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve);
      ws.addEventListener('error', reject);
    });
    await cdp(ws, 'Page.enable');
    await cdp(ws, 'Emulation.setDeviceMetricsOverride', { width: 1200, height: 750, deviceScaleFactor: 1, mobile: false });
    for (const shot of SHOTS) {
      const url = `file://${root}/game/index.html${shot.query}`;
      await cdp(ws, 'Page.navigate', { url });
      let ready = false;
      for (let i = 0; i < 150; i += 1) {
        await sleep(200);
        const evaled = await cdp(ws, 'Runtime.evaluate', { expression: 'window.__shotReady === true', returnByValue: true });
        if (evaled.result && evaled.result.value === true) {
          ready = true;
          break;
        }
      }
      if (!ready) throw new Error('shot ' + shot.name + ' never became ready');
      const shotResult = await cdp(ws, 'Page.captureScreenshot', { format: 'jpeg', quality: 85 });
      const out = join(root, 'screenshots', shot.name);
      writeFileSync(out, Buffer.from(shotResult.data, 'base64'));
      const size = Buffer.from(shotResult.data, 'base64').length;
      console.log('captured ' + shot.name + ' ' + size + ' bytes');
      if (size > 262144) throw new Error(shot.name + ' is over the 256 KiB cap');
    }
    ws.close();
  } finally {
    if (chrome !== null) chrome.kill();
    rmSync(profile, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});
