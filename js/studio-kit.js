/**
 * BDTOOL (BD Tool) Client Studio Kit (Zero External Dependencies, CSP-safe):
 * 1. ISO 18004 QR Code Matrix + Crisp SVG renderer (Byte mode, EC Level L, Versions 1–10)
 * 2. Adaptive Icon 512x512 Canvas Compositor & Exporter
 * 3. Play Console 1024x500 Feature Graphic Canvas Exporter
 * 4. Tailored Privacy Policy HTML / Markdown Generator
 * 5. Mobile-ready HTML Starter Templates
 */
import { generateProject } from './android.js?v=15';

/* ===================== 1. PURE JS QR GENERATOR ===================== */
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i += 1) GF_EXP[i] = GF_EXP[i - 255];
})();

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(deg) {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < deg; i += 1) {
    const next = new Uint8Array(poly.length + 1);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j += 1) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function rsRemainder(data, ecLen) {
  const gen = rsGeneratorPoly(ecLen);
  const res = new Uint8Array(data.length + ecLen);
  res.set(data, 0);
  for (let i = 0; i < data.length; i += 1) {
    const coef = res[i];
    if (coef === 0) continue;
    for (let j = 0; j < gen.length; j += 1) {
      res[i + j] ^= gfMul(gen[j], coef);
    }
  }
  return res.subarray(data.length);
}

// Version specs (EC Level L) — total codewords, ecPerBlock, blocks: [count, dataCodewords]
const QR_VER_L = [
  null,
  { size: 21, total: 26, ecPer: 7, blocks: [[1, 19]], align: [] },
  { size: 25, total: 44, ecPer: 10, blocks: [[1, 34]], align: [6, 18] },
  { size: 29, total: 70, ecPer: 15, blocks: [[1, 55]], align: [6, 22] },
  { size: 33, total: 100, ecPer: 20, blocks: [[1, 80]], align: [6, 26] },
  { size: 37, total: 134, ecPer: 26, blocks: [[1, 108]], align: [6, 30] },
  { size: 41, total: 172, ecPer: 18, blocks: [[2, 68]], align: [6, 34] },
  { size: 45, total: 196, ecPer: 20, blocks: [[2, 78]], align: [6, 22, 38] },
  { size: 49, total: 242, ecPer: 24, blocks: [[2, 97]], align: [6, 24, 42] },
  { size: 53, total: 292, ecPer: 30, blocks: [[2, 116]], align: [6, 26, 46] },
  { size: 57, total: 346, ecPer: 18, blocks: [[2, 68], [2, 69]], align: [6, 28, 50] },
];

function bchFormatInfo(mask) {
  // EC Level L = 01
  const data = (1 << 3) | (mask & 7);
  let rem = data << 10;
  for (let i = 4; i >= 0; i -= 1) {
    if ((rem >> (i + 10)) & 1) rem ^= 0x537 << i;
  }
  return ((data << 10) | rem) ^ 0x5412;
}

function bchVersionInfo(ver) {
  let rem = ver << 12;
  for (let i = 5; i >= 0; i -= 1) {
    if ((rem >> (i + 12)) & 1) rem ^= 0x1f25 << i;
  }
  return (ver << 12) | rem;
}

function drawFinder(grid, res, r0, c0) {
  const n = grid.length;
  for (let dr = -1; dr <= 7; dr += 1) {
    for (let dc = -1; dc <= 7; dc += 1) {
      const r = r0 + dr;
      const c = c0 + dc;
      if (r < 0 || r >= n || c < 0 || c >= n) continue;
      const inBox = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
      const dark =
        inBox &&
        (dr === 0 || dr === 6 || dc === 0 || dc === 6 || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
      grid[r][c] = dark ? 1 : 0;
      res[r][c] = 1;
    }
  }
}

function drawAlign(grid, res, r0, c0) {
  for (let dr = -2; dr <= 2; dr += 1) {
    for (let dc = -2; dc <= 2; dc += 1) {
      const dark = Math.abs(dr) === 2 || Math.abs(dc) === 2 || (dr === 0 && dc === 0);
      grid[r0 + dr][c0 + dc] = dark ? 1 : 0;
      res[r0 + dr][c0 + dc] = 1;
    }
  }
}

function maskCond(mask, r, c) {
  switch (mask) {
    case 0: return ((r + c) & 1) === 0;
    case 1: return (r & 1) === 0;
    case 2: return c % 3 === 0;
    case 3: return (r + c) % 3 === 0;
    case 4: return ((Math.floor(r / 2) + Math.floor(c / 3)) & 1) === 0;
    case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    default: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
  }
}

function penaltyScore(grid) {
  const n = grid.length;
  let score = 0;
  for (let r = 0; r < n; r += 1) {
    let runH = 1;
    let runV = 1;
    for (let c = 1; c < n; c += 1) {
      if (grid[r][c] === grid[r][c - 1]) runH += 1;
      else {
        if (runH >= 5) score += 3 + (runH - 5);
        runH = 1;
      }
      if (grid[c][r] === grid[c - 1][r]) runV += 1;
      else {
        if (runV >= 5) score += 3 + (runV - 5);
        runV = 1;
      }
    }
    if (runH >= 5) score += 3 + (runH - 5);
    if (runV >= 5) score += 3 + (runV - 5);
  }
  for (let r = 0; r < n - 1; r += 1) {
    for (let c = 0; c < n - 1; c += 1) {
      const v = grid[r][c];
      if (v === grid[r][c + 1] && v === grid[r + 1][c] && v === grid[r + 1][c + 1]) score += 3;
    }
  }
  return score;
}

export function buildQrMatrix(text) {
  const bytes = new TextEncoder().encode(String(text || ''));
  let ver = 0;
  for (let v = 1; v < QR_VER_L.length; v += 1) {
    const spec = QR_VER_L[v];
    const cap = spec.blocks.reduce((sum, [cnt, dc]) => sum + cnt * dc, 0);
    const headerBytes = v >= 10 ? 3 : 2; // 4-bit mode + 8/16-bit len + 4-bit term ~= 2..3 bytes
    if (bytes.length + headerBytes <= cap) {
      ver = v;
      break;
    }
  }
  if (!ver) throw new Error('QR data too long');

  const spec = QR_VER_L[ver];
  const dataCap = spec.blocks.reduce((sum, [cnt, dc]) => sum + cnt * dc, 0);
  const bits = [];
  const pushBits = (val, len) => {
    for (let i = len - 1; i >= 0; i -= 1) bits.push((val >> i) & 1);
  };
  pushBits(0b0100, 4); // Byte mode
  pushBits(bytes.length, ver >= 10 ? 16 : 8);
  for (const b of bytes) pushBits(b, 8);
  const maxBits = dataCap * 8;
  for (let i = 0; i < 4 && bits.length < maxBits; i += 1) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);
  const dataBytes = new Uint8Array(dataCap);
  for (let i = 0; i < bits.length; i += 8) {
    let val = 0;
    for (let b = 0; b < 8; b += 1) val = (val << 1) | bits[i + b];
    dataBytes[i >> 3] = val;
  }
  const padBytes = [0xec, 0x11];
  for (let i = bits.length >> 3, p = 0; i < dataCap; i += 1, p ^= 1) {
    dataBytes[i] = padBytes[p];
  }

  // Split blocks & compute ECC
  const dataBlocks = [];
  const ecBlocks = [];
  let offset = 0;
  for (const [count, dc] of spec.blocks) {
    for (let b = 0; b < count; b += 1) {
      const blk = dataBytes.subarray(offset, offset + dc);
      dataBlocks.push(blk);
      ecBlocks.push(rsRemainder(blk, spec.ecPer));
      offset += dc;
    }
  }

  const interleaved = [];
  const maxDc = Math.max(...dataBlocks.map((b) => b.length));
  for (let i = 0; i < maxDc; i += 1) {
    for (const blk of dataBlocks) if (i < blk.length) interleaved.push(blk[i]);
  }
  for (let i = 0; i < spec.ecPer; i += 1) {
    for (const ec of ecBlocks) if (i < ec.length) interleaved.push(ec[i]);
  }

  const n = spec.size;
  const baseGrid = Array.from({ length: n }, () => new Uint8Array(n));
  const reserved = Array.from({ length: n }, () => new Uint8Array(n));

  drawFinder(baseGrid, reserved, 0, 0);
  drawFinder(baseGrid, reserved, 0, n - 7);
  drawFinder(baseGrid, reserved, n - 7, 0);

  for (const r of spec.align) {
    for (const c of spec.align) {
      if (reserved[r][c]) continue;
      drawAlign(baseGrid, reserved, r, c);
    }
  }

  for (let i = 8; i < n - 8; i += 1) {
    const bit = i % 2 === 0 ? 1 : 0;
    baseGrid[6][i] = bit;
    reserved[6][i] = 1;
    baseGrid[i][6] = bit;
    reserved[i][6] = 1;
  }
  baseGrid[n - 8][8] = 1;
  reserved[n - 8][8] = 1;

  // Format + Version placeholders
  for (let i = 0; i < 9; i += 1) {
    if (i !== 6) {
      reserved[8][i] = 1;
      reserved[i][8] = 1;
    }
  }
  for (let i = 0; i < 8; i += 1) {
    reserved[8][n - 1 - i] = 1;
    reserved[n - 1 - i][8] = 1;
  }
  if (ver >= 7) {
    const vbits = bchVersionInfo(ver);
    for (let i = 0; i < 18; i += 1) {
      const bit = (vbits >> i) & 1;
      const r = Math.floor(i / 3);
      const c = n - 11 + (i % 3);
      baseGrid[r][c] = bit;
      reserved[r][c] = 1;
      baseGrid[c][r] = bit;
      reserved[c][r] = 1;
    }
  }

  // Place data bits zig-zag
  const bitStream = [];
  for (const b of interleaved) {
    for (let i = 7; i >= 0; i -= 1) bitStream.push((b >> i) & 1);
  }
  let bi = 0;
  let dirUp = true;
  for (let col = n - 1; col > 0; col -= 2) {
    if (col === 6) col -= 1;
    for (let step = 0; step < n; step += 1) {
      const r = dirUp ? n - 1 - step : step;
      for (let dc = 0; dc < 2; dc += 1) {
        const c = col - dc;
        if (!reserved[r][c]) {
          baseGrid[r][c] = bi < bitStream.length ? bitStream[bi] : 0;
          bi += 1;
        }
      }
    }
    dirUp = !dirUp;
  }

  // Try all 8 masks, pick lowest penalty
  let bestGrid = null;
  let bestScore = Infinity;
  for (let m = 0; m < 8; m += 1) {
    const g = baseGrid.map((row) => new Uint8Array(row));
    for (let r = 0; r < n; r += 1) {
      for (let c = 0; c < n; c += 1) {
        if (!reserved[r][c] && maskCond(m, r, c)) g[r][c] ^= 1;
      }
    }
    const fmt = bchFormatInfo(m);
    for (let i = 0; i < 15; i += 1) {
      const bit = (fmt >> i) & 1;
      if (i < 6) g[8][i] = bit;
      else if (i < 8) g[8][i + 1] = bit;
      else g[8][n - 15 + i] = bit;

      if (i < 8) g[n - 1 - i][8] = bit;
      else if (i < 9) g[7][8] = bit;
      else g[14 - i][8] = bit;
    }
    const sc = penaltyScore(g);
    if (sc < bestScore) {
      bestScore = sc;
      bestGrid = g;
    }
  }
  return bestGrid;
}

export function renderQrSvgElement(text, sizePx = 220) {
  const matrix = buildQrMatrix(text);
  const n = matrix.length;
  const quiet = 3;
  const dim = n + quiet * 2;
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', `0 0 ${dim} ${dim}`);
  svg.setAttribute('width', String(sizePx));
  svg.setAttribute('height', String(sizePx));
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'QR Code');

  const bg = document.createElementNS(ns, 'rect');
  bg.setAttribute('width', String(dim));
  bg.setAttribute('height', String(dim));
  bg.setAttribute('fill', '#ffffff');
  bg.setAttribute('rx', '1.5');
  svg.appendChild(bg);

  let d = '';
  for (let r = 0; r < n; r += 1) {
    for (let c = 0; c < n; c += 1) {
      if (matrix[r][c]) d += `M${c + quiet},${r + quiet}h1v1h-1z`;
    }
  }
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', d);
  path.setAttribute('fill', '#0f172a');
  svg.appendChild(path);
  return svg;
}

/* ===================== 2. ADAPTIVE ICON COMPOSITOR ===================== */
export function drawAdaptiveIconCanvas(canvas, img, opts = {}) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const size = canvas.width || 512;
  const bg = /^#[0-9a-fA-F]{6}$/.test(opts.bgColor || '') ? opts.bgColor : '#2563eb';
  const paddingPct = Math.max(0, Math.min(28, Number(opts.paddingPct ?? 12)));
  const shape = opts.shape || 'squircle';
  const appName = String(opts.appName || 'App').trim() || 'App';

  ctx.clearRect(0, 0, size, size);
  ctx.save();
  if (shape === 'circle') {
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
    ctx.clip();
  } else if (shape === 'rounded') {
    const r = size * 0.22;
    ctx.beginPath();
    ctx.roundRect(0, 0, size, size, r);
    ctx.clip();
  }

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, size, size);

  const inset = (size * paddingPct) / 100;
  const drawSize = size - inset * 2;
  if (img) {
    const iw = img.naturalWidth || img.width;
    const ih = img.naturalHeight || img.height;
    const side = Math.min(iw, ih);
    const sx = Math.max(0, (iw - side) / 2);
    const sy = Math.max(0, (ih - side) / 2);
    ctx.drawImage(img, sx, sy, side, side, inset, inset, drawSize, drawSize);
  } else {
    ctx.fillStyle = 'rgba(255,255,255,0.94)';
    ctx.font = `800 ${Math.round(size * 0.36)}px "Plus Jakarta Sans", system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const letter = appName.slice(0, 2).toUpperCase();
    ctx.fillText(letter, size / 2, size * 0.52);
  }
  ctx.restore();
}

/* ===================== 3. FEATURE GRAPHIC 1024x500 ===================== */
export function drawFeatureGraphicCanvas(canvas, opts = {}) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = 1024;
  const h = 500;
  canvas.width = w;
  canvas.height = h;

  const primary = /^#[0-9a-fA-F]{6}$/.test(opts.themeColor || '') ? opts.themeColor : '#2563eb';
  const title = String(opts.appName || 'My Android App').trim().slice(0, 36) || 'My Android App';
  const subtitle = String(opts.tagline || 'Fast, native-ready Android experience').trim().slice(0, 72);

  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, '#0a0f1d');
  grad.addColorStop(0.6, '#111c36');
  grad.addColorStop(1, primary);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Subtle architectural grid
  ctx.strokeStyle = 'rgba(255,255,255,0.06)';
  ctx.lineWidth = 1;
  for (let x = 48; x < w; x += 48) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
  for (let y = 48; y < h; y += 48) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }

  // Accent emblem card on right
  ctx.save();
  ctx.fillStyle = 'rgba(255,255,255,0.10)';
  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(720, 85, 224, 330, 32);
  ctx.fill();
  ctx.stroke();

  if (opts.iconCanvas) {
    ctx.beginPath();
    ctx.roundRect(762, 130, 140, 140, 32);
    ctx.clip();
    ctx.drawImage(opts.iconCanvas, 762, 130, 140, 140);
  }
  ctx.restore();

  // Headline + Subtitle
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 54px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText(title, 76, 155, 600);

  ctx.fillStyle = 'rgba(230,236,247,0.82)';
  ctx.font = '500 26px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(subtitle, 76, 236, 600);

  // Clean pill-free bar accent
  ctx.fillStyle = primary;
  ctx.fillRect(76, 124, 68, 6);
}

/* ===================== 4. PRIVACY POLICY GENERATOR ===================== */
export function generatePrivacyPolicy({
  appName = 'My App',
  packageName = 'com.example.app',
  contactEmail = 'support@example.com',
  permissions = {},
  admobAppId = '',
  hasFirebase = false,
} = {}) {
  const safeName = String(appName || 'My App').trim();
  const safePkg = String(packageName || 'com.example.app').trim();
  const safeEmail = String(contactEmail || 'support@example.com').trim();
  const today = new Date().toISOString().slice(0, 10);

  const usedPerms = [];
  if (permissions.camera) usedPerms.push('Camera — only when you actively scan, capture photos, or grant media access in-app.');
  if (permissions.microphone) usedPerms.push('Microphone — only when voice/audio input features are triggered by you.');
  if (permissions.location) usedPerms.push('Location (GPS) — only when location-aware features are requested by you.');
  if (permissions.storage) usedPerms.push('Storage & Downloads — to upload files or save downloaded files directly to your device.');
  if (permissions.notifications) usedPerms.push('Notifications — to deliver relevant alerts on Android 13 and newer devices.');
  if (!usedPerms.length) usedPerms.push('Internet access only — no sensitive hardware permissions (camera, microphone, or GPS) are requested.');

  const sdks = [];
  if (admobAppId) sdks.push('Google AdMob (Advertising identifiers & ad delivery metrics)');
  if (hasFirebase) sdks.push('Google Firebase Cloud Messaging (Push token for notification delivery)');

  const md = [
    `# Privacy Policy for ${safeName}`,
    '',
    `**Effective Date:** ${today}  `,
    `**Package ID:** \`${safePkg}\``,
    '',
    `This Privacy Policy explains how **${safeName}** handles user information.`,
    '',
    '## 1. Device Permissions',
    ...usedPerms.map((p) => `- ${p}`),
    '',
    '## 2. Third-Party Services',
    ...(sdks.length ? sdks.map((s) => `- ${s}`) : ['- No third-party ad or analytics tracking SDKs are bundled by default.']),
    '',
    '## 3. Data Storage & Retention',
    'Local browsing cookies, cache, or offline state remain strictly on your device and can be cleared anytime from Android App Settings.',
    '',
    '## 4. Children’s Privacy',
    `${safeName} does not knowingly collect personal information from children under 13 without parental consent.`,
    '',
    '## 5. Contact Us',
    `For privacy questions or removal requests, contact: **${safeEmail}**`,
  ].join('\n');

  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Privacy Policy — ${esc(safeName)}</title>
  <style>body{font-family:system-ui,-apple-system,sans-serif;max-width:720px;margin:32px auto;padding:0 18px;line-height:1.65;color:#0f172a}h1{margin-bottom:4px}h2{margin-top:26px}</style>
</head>
<body>
  <h1>Privacy Policy for ${esc(safeName)}</h1>
  <p><strong>Effective Date:</strong> ${today}<br /><strong>Package ID:</strong> <code>${esc(safePkg)}</code></p>
  <p>This Privacy Policy explains how <strong>${esc(safeName)}</strong> handles user information.</p>
  <h2>1. Device Permissions</h2>
  <ul>${usedPerms.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>
  <h2>2. Third-Party Services</h2>
  <ul>${(sdks.length ? sdks : ['No third-party ad or analytics tracking SDKs are bundled by default.']).map((s) => `<li>${esc(s)}</li>`).join('')}</ul>
  <h2>3. Data Storage &amp; Retention</h2>
  <p>Local storage, cookies, and offline files stay on your device and can be cleared anytime in Android App Settings.</p>
  <h2>4. Children’s Privacy</h2>
  <p>${esc(safeName)} does not knowingly collect personal information from children under 13 without parental consent.</p>
  <h2>5. Contact Us</h2>
  <p>For privacy inquiries or requests, contact: <a href="mailto:${esc(safeEmail)}">${esc(safeEmail)}</a></p>
</body>
</html>`;

  return { md, html };
}

/* ===================== 5. STARTER HTML TEMPLATES ===================== */
export const HTML_STARTER_TEMPLATES = Object.freeze({
  bio: `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Link Hub</title>
  <style>
    :root{color-scheme:light dark;--bg:#0f172a;--card:#1e293b;--ink:#f8fafc;--acc:#3b82f6}
    body{margin:0;min-height:100vh;font-family:system-ui,sans-serif;background:var(--bg);color:var(--ink);display:grid;place-items:center;padding:20px}
    .wrap{width:100%;max-width:380px;text-align:center}
    .avatar{width:84px;height:84px;border-radius:24px;background:var(--acc);display:grid;place-items:center;margin:0 auto 14px;font-size:32px;font-weight:800}
    h1{margin:0 0 6px;font-size:22px} p{margin:0 0 22px;opacity:.75;font-size:14px}
    .link{display:block;padding:15px;margin:10px 0;border-radius:14px;background:var(--card);color:inherit;text-decoration:none;font-weight:600;border:1px solid rgba(255,255,255,.08)}
    button.link{width:100%;font:inherit;font-weight:600;cursor:pointer;background:var(--acc);border:0}
  </style>
</head>
<body>
  <main class="wrap">
    <div class="avatar">A</div>
    <h1>Creator Name</h1>
    <p>Designer, Developer & Digital Maker</p>
    <a class="link" href="https://example.com">Portfolio Website</a>
    <a class="link" href="https://youtube.com">YouTube Channel</a>
    <a class="link" href="mailto:hello@example.com">Contact Me</a>
    <button class="link" onclick="window.GHBridge && GHBridge.share('Check my links', 'Visit my app', location.href)">Share App</button>
  </main>
</body>
</html>`,

  business: `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Business Store</title>
  <style>
    body{margin:0;font-family:system-ui,sans-serif;background:#f8fafc;color:#0f172a;padding:18px}
    .hero{background:#1d4ed8;color:#fff;padding:24px 20px;border-radius:18px;margin-bottom:16px}
    .hero h1{margin:0 0 6px;font-size:22px} .hero p{margin:0;opacity:.9;font-size:14px}
    .grid{display:grid;grid-template-columns:1fr 1fr;gap:12px}
    .card{background:#fff;padding:16px;border-radius:14px;border:1px solid #e2e8f0}
    .card h3{margin:0 0 4px;font-size:15px} .card small{color:#475569}
    .cta{display:block;margin-top:18px;text-align:center;background:#0f172a;color:#fff;padding:14px;border-radius:12px;text-decoration:none;font-weight:700}
  </style>
</head>
<body>
  <section class="hero">
    <h1>Fresh Mart Express</h1>
    <p>Daily groceries & fast home delivery in 30 minutes.</p>
  </section>
  <section class="grid">
    <div class="card"><h3>Fresh Produce</h3><small>Farm direct daily</small></div>
    <div class="card"><h3>Bakery & Dairy</h3><small>Morning warm stock</small></div>
    <div class="card"><h3>Snacks & Drinks</h3><small>Instant chilled delivery</small></div>
    <div class="card"><h3>24/7 Support</h3><small>Live order tracking</small></div>
  </section>
  <a class="cta" href="tel:+1234567890">Call Now to Order</a>
</body>
</html>`,

  utility: `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Quick Notes</title>
  <style>
    body{margin:0;font-family:system-ui,sans-serif;background:#f1f5f9;color:#0f172a;padding:18px}
    h1{margin:0 0 12px;font-size:20px}
    .row{display:flex;gap:8px;margin-bottom:14px}
    input{flex:1;padding:12px;border-radius:10px;border:1px solid #cbd5e1;font-size:15px}
    button{padding:12px 16px;border:0;border-radius:10px;background:#2563eb;color:#fff;font-weight:600}
    ul{list-style:none;padding:0;margin:0;display:grid;gap:8px}
    li{background:#fff;padding:12px 14px;border-radius:12px;border:1px solid #e2e8f0;display:flex;justify-content:space-between;align-items:center}
  </style>
</head>
<body>
  <h1>Offline Quick Notes</h1>
  <div class="row">
    <input id="inp" placeholder="Write a note..." />
    <button onclick="addNote()">Add</button>
  </div>
  <ul id="list"></ul>
  <script>
    var KEY='ghb_notes_v1';
    var items=JSON.parse(localStorage.getItem(KEY)||'[]');
    function render(){
      var ul=document.getElementById('list');ul.innerHTML='';
      items.forEach(function(t,i){
        var li=document.createElement('li');
        var span=document.createElement('span');span.textContent=t;
        var del=document.createElement('button');del.textContent='Done';
        del.onclick=function(){items.splice(i,1);save();};
        li.append(span,del);ul.appendChild(li);
      });
    }
    function save(){localStorage.setItem(KEY,JSON.stringify(items));render();}
    function addNote(){var el=document.getElementById('inp');if(!el.value.trim())return;items.unshift(el.value.trim());el.value='';save();}
    render();
  </script>
</body>
</html>`,

  news: `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Daily Pulse News</title>
  <style>
    body{margin:0;font-family:system-ui,sans-serif;background:#f8fafc;color:#0f172a;padding:16px}
    header{display:flex;justify-content:space-between;align-items:center;margin-bottom:14px}
    h1{margin:0;font-size:21px}
    .cats{display:flex;gap:8px;overflow:auto;margin-bottom:14px}
    .cat{padding:7px 14px;border-radius:10px;border:1px solid #cbd5e1;background:#fff;font-weight:600;font-size:13px;cursor:pointer}
    .cat.on{background:#1d4ed8;color:#fff;border-color:#1d4ed8}
    .story{background:#fff;border:1px solid #e2e8f0;border-radius:14px;padding:14px;margin-bottom:10px}
    .story small{color:#1d4ed8;font-weight:700;text-transform:uppercase;font-size:11px}
    .story h2{margin:6px 0;font-size:16px}
    .story p{margin:0 0 10px;color:#475569;font-size:13.5px;line-height:1.45}
    .share{padding:7px 12px;border-radius:8px;border:1px solid #cbd5e1;background:#f1f5f9;font-weight:600;font-size:12px}
  </style>
</head>
<body>
  <header>
    <h1>Daily Pulse</h1>
    <button class="share" onclick="window.GHBridge&&GHBridge.toast('Feed updated!')">Refresh</button>
  </header>
  <div class="cats">
    <button class="cat on" onclick="filterNews('all',this)">All</button>
    <button class="cat" onclick="filterNews('tech',this)">Tech</button>
    <button class="cat" onclick="filterNews('world',this)">World</button>
  </div>
  <div id="feed"></div>
  <script>
    var stories=[
      {cat:'tech',tag:'Technology',title:'Mobile-First Cloud Tooling Reaches Zero-Server Speed',body:'Developers can now package web apps into release-signed APKs without dedicated servers.'},
      {cat:'world',tag:'Global',title:'Clean Solar Microgrids Expand Across Rural Communities',body:'Affordable battery storage brings reliable connectivity and offline learning tools.'},
      {cat:'tech',tag:'Design',title:'Adaptive Material UI Patterns for Android 15+',body:'Predictive back gestures and edge-to-edge layouts improve daily usability.'}
    ];
    function filterNews(cat,btn){
      document.querySelectorAll('.cat').forEach(function(b){b.classList.remove('on');});
      if(btn)btn.classList.add('on');
      var el=document.getElementById('feed');el.innerHTML='';
      stories.filter(function(s){return cat==='all'||s.cat===cat;}).forEach(function(s){
        var card=document.createElement('article');card.className='story';
        card.innerHTML='<small>'+s.tag+'</small><h2>'+s.title+'</h2><p>'+s.body+'</p>';
        var sh=document.createElement('button');sh.className='share';sh.textContent='Share Story';
        sh.onclick=function(){if(window.GHBridge)GHBridge.share(s.title,s.body,location.href);else alert(s.title);};
        card.appendChild(sh);el.appendChild(card);
      });
    }
    filterNews('all');
  </script>
</body>
</html>`,

  radio: `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>WaveFM Player</title>
  <style>
    body{margin:0;min-height:100vh;font-family:system-ui,sans-serif;background:linear-gradient(160deg,#0a0f1d,#172554);color:#f8fafc;display:grid;place-items:center;padding:20px}
    .player{width:100%;max-width:340px;background:rgba(255,255,255,.07);border:1px solid rgba(255,255,255,.15);border-radius:24px;padding:24px;text-align:center}
    .disc{width:110px;height:110px;border-radius:50%;margin:0 auto 16px;background:linear-gradient(135deg,#3b82f6,#10b981);display:grid;place-items:center;font-size:32px;font-weight:800}
    h1{margin:0 0 6px;font-size:20px} p{margin:0 0 20px;color:#94a3b8;font-size:13.5px}
    .ctrl{display:grid;grid-template-columns:1fr 1fr;gap:10px}
    button{padding:14px;border:0;border-radius:14px;font-weight:700;font-size:15px;cursor:pointer}
    .play{background:#3b82f6;color:#fff;grid-column:1/-1}
    .sec{background:rgba(255,255,255,.12);color:#fff}
  </style>
</head>
<body>
  <main class="player">
    <div class="disc">FM</div>
    <h1 id="station">WaveFM Lo-Fi Studio</h1>
    <p id="status">Tap Play to start ambient synth tone</p>
    <div class="ctrl">
      <button class="play" id="playBtn" onclick="togglePlay()">Play Stream</button>
      <button class="sec" onclick="pick('WaveFM Lo-Fi Studio')">Lo-Fi</button>
      <button class="sec" onclick="pick('Night Focus Ambient')">Focus</button>
    </div>
  </main>
  <script>
    var playing=false,ctx=null,osc=null;
    function pick(name){document.getElementById('station').textContent=name;if(window.GHBridge)GHBridge.vibrate(25);}
    function togglePlay(){
      var btn=document.getElementById('playBtn'),st=document.getElementById('status');
      playing=!playing;
      if(playing){
        try{ctx=ctx||new(window.AudioContext||window.webkitAudioContext)();osc=ctx.createOscillator();var g=ctx.createGain();g.gain.value=0.04;osc.type='sine';osc.frequency.value=220;osc.connect(g);g.connect(ctx.destination);osc.start();}catch(e){}
        btn.textContent='Pause Stream';st.textContent='Live — Playing smooth tone';
      }else{
        try{if(osc)osc.stop();}catch(e){}
        btn.textContent='Play Stream';st.textContent='Paused';
      }
    }
  </script>
</body>
</html>`,

  quiz: `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>BrainSpark Quiz</title>
  <style>
    body{margin:0;min-height:100vh;font-family:system-ui,sans-serif;background:#f1f5f9;color:#0f172a;display:grid;place-items:center;padding:18px}
    .box{width:100%;max-width:360px;background:#fff;border-radius:20px;padding:22px;border:1px solid #e2e8f0;box-shadow:0 10px 25px rgba(15,23,42,.06)}
    .top{display:flex;justify-content:space-between;font-size:13px;font-weight:700;color:#1d4ed8;margin-bottom:12px}
    h2{margin:0 0 16px;font-size:18px;line-height:1.35}
    .opt{display:block;width:100%;text-align:left;padding:13px 14px;margin:8px 0;border-radius:12px;border:1px solid #cbd5e1;background:#f8fafc;font:inherit;font-weight:600;cursor:pointer}
    .opt.ok{background:#dcfce7;border-color:#16a34a;color:#166534}
    .opt.bad{background:#fee2e2;border-color:#dc2626;color:#991b1b}
  </style>
</head>
<body>
  <main class="box">
    <div class="top"><span>BrainSpark Quiz</span><span id="score">Score: 0</span></div>
    <h2 id="q"></h2>
    <div id="opts"></div>
  </main>
  <script>
    var qs=[
      {q:'Which file format does Google Play require for new app releases?',a:['AAB (Android App Bundle)','TXT','PDF','EXE'],c:0},
      {q:'Which global object exposes native Android vibration in BD Tool apps?',a:['window.GHBridge','window.FlashAPI','window.OldCordova','window.Registry'],c:0},
      {q:'Where do release keys stay saved in BDTOOL?',a:['Private .ghbuilder/keys/ folder','Public CDN','Browser ad cookies','Third-party database'],c:0}
    ],i=0,score=0;
    function show(){
      var cur=qs[i%qs.length];
      document.getElementById('q').textContent=cur.q;
      var wrap=document.getElementById('opts');wrap.innerHTML='';
      cur.a.forEach(function(label,idx){
        var b=document.createElement('button');b.className='opt';b.textContent=label;
        b.onclick=function(){
          if(idx===cur.c){score+=10;b.className='opt ok';if(window.GHBridge)GHBridge.vibrate(25);}
          else{b.className='opt bad';if(window.GHBridge)GHBridge.vibrate(70);}
          document.getElementById('score').textContent='Score: '+score;
          setTimeout(function(){i++;show();},650);
        };
        wrap.appendChild(b);
      });
    }
    show();
  </script>
</body>
</html>`,

  portfolio: `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Developer Portfolio</title>
  <style>
    body{margin:0;font-family:system-ui,sans-serif;background:#090d16;color:#f8fafc;padding:20px}
    .card{max-width:400px;margin:0 auto;display:grid;gap:14px}
    .hero{padding:22px;border-radius:18px;background:#111827;border:1px solid #1f2937}
    .hero h1{margin:0 0 6px;font-size:22px} .hero p{margin:0;color:#9ca3af;font-size:14px}
    .proj{padding:16px;border-radius:14px;background:#111827;border:1px solid #1f2937}
    .proj h3{margin:0 0 4px;font-size:15px;color:#60a5fa} .proj p{margin:0;font-size:13px;color:#cbd5e1}
    .cta{padding:14px;border-radius:12px;border:0;background:#2563eb;color:#fff;font-weight:700;font-size:15px;cursor:pointer}
  </style>
</head>
<body>
  <main class="card">
    <section class="hero">
      <h1>Alex Mercer</h1>
      <p>Full-Stack Mobile &amp; Open-Source Engineer</p>
    </section>
    <article class="proj"><h3>FinTrack Mobile</h3><p>Offline-first expense tracker built with vanilla web + GHBridge storage.</p></article>
    <article class="proj"><h3>CloudNotes APK</h3><p>Zero-latency Markdown notes packaged via GitHub Actions.</p></article>
    <button class="cta" onclick="if(window.GHBridge)GHBridge.share('Alex Mercer Portfolio','Explore my mobile work',location.href)">Share Portfolio</button>
  </main>
</body>
</html>`,
});

/* ===================== 6. DEVELOPER FILES (ASSETLINKS & APP-ADS) ===================== */
export function generateAssetLinksJson({ packageName = 'com.example.app', sha256 = '' } = {}) {
  const pkg = String(packageName || 'com.example.app').trim();
  const fp = String(sha256 || '').trim() || '00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00';
  return `${JSON.stringify(
    [
      {
        relation: ['delegate_permission/common.handle_all_urls'],
        target: {
          namespace: 'android_app',
          package_name: pkg,
          sha256_cert_fingerprints: [fp.toUpperCase()],
        },
      },
    ],
    null,
    2,
  )}\n`;
}

export function generateAppAdsTxt({ admobAppId = '', sellerId = 'pub-0000000000000000' } = {}) {
  const m = /^ca-app-pub-(\d{16})~\d{10}$/.exec(String(admobAppId || '').trim());
  const pubId = m ? `pub-${m[1]}` : sellerId;
  return `google.com, ${pubId}, DIRECT, f08c47fec0942fa0\n`;
}

/* ===================== 7. PURE JS PKZIP ARCHIVE BUILDER ===================== */
const CRC32_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    t[i] = c >>> 0;
  }
  return t;
})();

function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    c = CRC32_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

/**
 * Builds a valid uncompressed PKZIP (.zip) archive from Map<string, Uint8Array|string>.
 * @param {Map<string, Uint8Array|string>} filesMap
 * @returns {Uint8Array}
 */
export function buildZipArchive(filesMap) {
  const enc = new TextEncoder();
  const entries = [];
  let localTotalSize = 0;
  let cdTotalSize = 0;

  const now = new Date();
  const dosTime = ((now.getHours() & 0x1f) << 11) | ((now.getMinutes() & 0x3f) << 5) | ((now.getSeconds() >> 1) & 0x1f);
  const dosDate = (((Math.max(1980, now.getFullYear()) - 1980) & 0x7f) << 9) | (((now.getMonth() + 1) & 0x0f) << 5) | (now.getDate() & 0x1f);

  for (const [rawPath, rawContent] of filesMap.entries()) {
    const cleanPath = String(rawPath || '').replace(/^\/+/, '');
    if (!cleanPath) continue;
    const nameBytes = enc.encode(cleanPath);
    const dataBytes = rawContent instanceof Uint8Array ? rawContent : enc.encode(String(rawContent ?? ''));
    const crc = crc32(dataBytes);
    const offset = localTotalSize;

    const lfh = new Uint8Array(30 + nameBytes.length);
    const ldv = new DataView(lfh.buffer);
    ldv.setUint32(0, 0x04034b50, true);
    ldv.setUint16(4, 20, true);
    ldv.setUint16(6, 0x0800, true); // UTF-8 filename flag
    ldv.setUint16(8, 0, true); // STORED
    ldv.setUint16(10, dosTime, true);
    ldv.setUint16(12, dosDate, true);
    ldv.setUint32(14, crc, true);
    ldv.setUint32(18, dataBytes.length, true);
    ldv.setUint32(22, dataBytes.length, true);
    ldv.setUint16(26, nameBytes.length, true);
    ldv.setUint16(28, 0, true);
    lfh.set(nameBytes, 30);

    const cdh = new Uint8Array(46 + nameBytes.length);
    const cdv = new DataView(cdh.buffer);
    cdv.setUint32(0, 0x02014b50, true);
    cdv.setUint16(4, 20, true);
    cdv.setUint16(6, 20, true);
    cdv.setUint16(8, 0x0800, true);
    cdv.setUint16(10, 0, true);
    cdv.setUint16(12, dosTime, true);
    cdv.setUint16(14, dosDate, true);
    cdv.setUint32(16, crc, true);
    cdv.setUint32(20, dataBytes.length, true);
    cdv.setUint32(24, dataBytes.length, true);
    cdv.setUint16(28, nameBytes.length, true);
    cdv.setUint16(30, 0, true);
    cdv.setUint16(32, 0, true);
    cdv.setUint16(34, 0, true);
    cdv.setUint16(36, 0, true);
    cdv.setUint32(38, 0, true);
    cdv.setUint32(42, offset, true);
    cdh.set(nameBytes, 46);

    entries.push({ lfh, dataBytes, cdh });
    localTotalSize += lfh.length + dataBytes.length;
    cdTotalSize += cdh.length;
  }

  const eocd = new Uint8Array(22);
  const edv = new DataView(eocd.buffer);
  edv.setUint32(0, 0x06054b50, true);
  edv.setUint16(4, 0, true);
  edv.setUint16(6, 0, true);
  edv.setUint16(8, entries.length, true);
  edv.setUint16(10, entries.length, true);
  edv.setUint32(12, cdTotalSize, true);
  edv.setUint32(16, localTotalSize, true);
  edv.setUint16(20, 0, true);

  const out = new Uint8Array(localTotalSize + cdTotalSize + eocd.length);
  let pos = 0;
  for (const e of entries) {
    out.set(e.lfh, pos);
    pos += e.lfh.length;
    out.set(e.dataBytes, pos);
    pos += e.dataBytes.length;
  }
  for (const e of entries) {
    out.set(e.cdh, pos);
    pos += e.cdh.length;
  }
  out.set(eocd, pos);
  return out;
}

/* ===================== 8. PLAY STORE READINESS AUDITOR ===================== */
export function auditProjectReadiness(proj = {}, opts = {}) {
  const checks = [];
  const name = String(proj.appName || '').trim();
  const pkg = String(proj.packageName || '').trim();
  const isCustomPkg = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/.test(pkg) && !pkg.startsWith('com.example.');

  checks.push({
    id: 'appName',
    level: name.length >= 2 ? 'ok' : 'bad',
    title: 'App Display Name',
    detail: name.length >= 2 ? `Ready ("${name}")` : 'Enter a clear 2–40 character app name.',
  });

  checks.push({
    id: 'packageName',
    level: isCustomPkg ? 'ok' : pkg ? 'warn' : 'bad',
    title: 'Unique Package ID',
    detail: isCustomPkg
      ? `Unique package ID configured (${pkg}).`
      : pkg.startsWith('com.example.')
        ? 'Avoid com.example.* before publishing on Google Play.'
        : 'Set a valid reverse-domain package ID (e.g. com.brand.app).',
  });

  const src = proj.source || 'website';
  const hasSource =
    (src === 'website' && Boolean(String(proj.url || '').trim())) ||
    (src === 'html' && Boolean(String(proj.html || '').trim())) ||
    (src === 'github' && Boolean(String(proj.repo || '').trim())) ||
    (src === 'zip' && Boolean(opts.hasZipFile || proj.source === 'zip'));
  checks.push({
    id: 'source',
    level: hasSource ? 'ok' : 'bad',
    title: 'App Content Source',
    detail: hasSource ? `Configured source: ${src.toUpperCase()}` : 'Complete your Website URL, HTML code, ZIP, or GitHub repository.',
  });

  const outFmt = proj.outputFormat || 'apk';
  checks.push({
    id: 'outputFormat',
    level: (outFmt === 'aab' || outFmt === 'both') ? 'ok' : 'warn',
    title: 'Google Play Bundle (.aab)',
    detail: (outFmt === 'aab' || outFmt === 'both')
      ? `Output includes Play-ready AAB (${outFmt.toUpperCase()}).`
      : 'APK selected — switch Output Format to AAB or Both before Play Console upload.',
  });

  const hasSigning = Boolean(proj.hasSavedKey || proj.signingMode === 'auto' || opts.hasCustomKeystore);
  checks.push({
    id: 'signing',
    level: proj.buildVariant === 'debug' ? 'warn' : hasSigning ? 'ok' : 'warn',
    title: 'Release Keystore Signing',
    detail: proj.buildVariant === 'debug'
      ? 'Debug test variant active — switch back to Release before public distribution.'
      : 'Auto Release Key or custom .jks keystore active for v2+ updates.',
  });

  const minSdk = Number(proj.minSdk || 24);
  checks.push({
    id: 'sdkAndShrink',
    level: proj.r8Shrink && minSdk >= 24 ? 'ok' : 'warn',
    title: 'Android Size & SDK (R8 + API)',
    detail: proj.r8Shrink
      ? `R8 shrinking enabled with mapping.txt (minSdk ${minSdk}, targetSdk 36).`
      : `minSdk ${minSdk} / targetSdk 36. Enable R8 shrinking to cut APK size by 30–50%.`,
  });

  const hasIcon = Boolean(proj.iconDataUrl || opts.hasLoadedIcon);
  checks.push({
    id: 'icon',
    level: hasIcon ? 'ok' : 'warn',
    title: '512x512 Adaptive Launcher Icon',
    detail: hasIcon ? 'Custom launcher icon ready across all Android densities.' : 'Using generated letter badge — upload a 512px PNG/WebP logo for store polish.',
  });

  const hasEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(proj.privacyEmail || '').trim());
  checks.push({
    id: 'privacy',
    level: hasEmail ? 'ok' : 'warn',
    title: 'Privacy Policy Contact Email',
    detail: hasEmail ? 'Privacy Policy HTML/Markdown includes your developer email.' : 'Add your developer email in Store Kit to finalize Privacy Policy.',
  });

  if (proj.deepLinkHost) {
    checks.push({
      id: 'assetlinks',
      level: opts.hasSha256 ? 'ok' : 'warn',
      title: 'Android App Links Verification',
      detail: opts.hasSha256
        ? `Host "${proj.deepLinkHost}" paired with SHA-256 fingerprint for assetlinks.json.`
        : `Publish /.well-known/assetlinks.json on ${proj.deepLinkHost} using Dev Kit.`,
    });
  }

  let pts = 0;
  for (const c of checks) {
    if (c.level === 'ok') pts += 1;
    else if (c.level === 'warn') pts += 0.5;
  }
  const score = Math.round((pts / Math.max(1, checks.length)) * 100);
  const passed = checks.filter((c) => c.level === 'ok').length;
  return { score, passed, total: checks.length, checks };
}

/* ===================== 9. GHBRIDGE PRO SDK SNIPPETS & BADGE ===================== */
export const GHBRIDGE_SNIPPETS = Object.freeze([
  {
    id: 'detect',
    title: 'Detect Android App Environment',
    desc: 'Check whether your site is running inside a built BD Tool Android app.',
    code: `if (window.GHBridge && GHBridge.isNativeApp()) {\n  console.log('Running inside native APK');\n}`,
  },
  {
    id: 'toast',
    title: 'Native Android Toast & Haptic',
    desc: 'Trigger native toast notifications and tactile vibration.',
    code: `if (window.GHBridge) {\n  GHBridge.vibrate(40);\n  GHBridge.toast('Saved to device!');\n}`,
  },
  {
    id: 'share',
    title: 'Native Share Sheet & Clipboard',
    desc: 'Open Android system share dialog or copy text directly.',
    code: `GHBridge?.share('Check this out', 'Open this page in-app:', location.href);\nGHBridge?.copy('PROMO2026');`,
  },
  {
    id: 'notify',
    title: 'Local Device Notification',
    desc: 'Post an instant local notification bar alert (Android 13+ permission aware).',
    code: `GHBridge?.notify('Order Confirmed', 'Your package is on the way!');`,
  },
  {
    id: 'statusbar',
    title: 'Dynamic Status Bar Color',
    desc: 'Match the Android status bar tint dynamically on route or dark-mode change.',
    code: `GHBridge?.setStatusBarColor('#0f172a');`,
  },
  {
    id: 'hardware',
    title: 'Battery, Network & Flashlight',
    desc: 'Query live battery percentage, network state, device JSON, or toggle camera torch.',
    code: `const info = JSON.parse(GHBridge?.deviceInfo() || '{}');\nconst pct = GHBridge?.batteryLevel();\nconst online = GHBridge?.isOnline();\nGHBridge?.torch(true);`,
  },
  {
    id: 'external',
    title: 'Force Link in Default Browser',
    desc: 'Explicitly hand off a checkout or OAuth URL to Chrome / system browser.',
    code: `GHBridge?.openExternal('https://accounts.google.com');`,
  },
]);

export function generateGhbuilderBadgeMarkdown({
  repo = 'owner/repo',
  panelUrl = 'https://github.com/siftifybd/GHbuilder',
  label = 'Build Android APK on BD Tool',
} = {}) {
  const cleanRepo = String(repo || 'owner/repo').trim();
  const basePanel = String(panelUrl || 'https://github.com/siftifybd/GHbuilder').split('?')[0];
  const launchUrl = `${basePanel}?repo=${encodeURIComponent(cleanRepo)}`;
  const badgeSvg = `https://img.shields.io/badge/Build%20APK-BDTOOL-2563eb?style=for-the-badge&logo=android`;
  const markdown = `[![${label}](${badgeSvg})](${launchUrl})`;
  const html = `<a href="${launchUrl}"><img src="${badgeSvg}" alt="${label}"></a>`;
  return { markdown, html, launchUrl };
}

/* ===================== 10. SMART BUILD DIAGNOSTICS TRANSLATOR ===================== */
export function translateBuildAnnotation(message = '', stepName = '') {
  const raw = `${stepName} ${message}`.trim();
  const low = raw.toLowerCase();
  if (!raw) return '';
  if (low.includes('compilesdk') || low.includes('failed to find target with hash string')) {
    return 'Fix: Open your Gradle build file or select a supported Android SDK version (API 24–36).';
  }
  if (low.includes('keystore') || low.includes('tampered') || low.includes('password was incorrect')) {
    return 'Fix: Keystore password or alias mismatch. Check your .jks credentials or switch to Auto Release Key.';
  }
  if (low.includes('duplicate class') || low.includes('jetifier')) {
    return 'Fix: Conflicting Android dependencies in your repository. Enable AndroidX/Jetifier in gradle.properties.';
  }
  if (low.includes('outofmemoryerror') || low.includes('heap space')) {
    return 'Fix: Gradle ran out of memory. Enable R8 shrinking or increase org.gradle.jvmargs heap size.';
  }
  if (low.includes('package') && low.includes('does not exist')) {
    return 'Fix: A Java/Kotlin import or dependency is missing in your source repository.';
  }
  if (low.includes('resource') && (low.includes('not found') || low.includes('linking failed'))) {
    return 'Fix: Missing or malformed Android XML/icon resource. Verify icon image and AndroidManifest.xml.';
  }
  if (low.includes('admob') || low.includes('minsdkversion')) {
    return 'Fix: AdMob/Firebase SDKs require Minimum Android 6.0 (API 23) or higher.';
  }
  if (low.includes('sequence contains more than one matching element') || low.includes('buildreleaseprebundle')) {
    return 'Fix: Disable ABI splits when building an AAB bundle (the latest BDTOOL workflow handles this automatically).';
  }
  if (low.includes('could not resolve')) {
    return 'Fix: A Gradle dependency could not be downloaded from Maven/Google repositories.';
  }
  return '';
}

/* ===================== 11. DIRECT PUBLIC REPO GENERATOR (BADGE + ACTION) ===================== */
function yamlSingleQuote(val) {
  return `'${String(val ?? '').replace(/'/g, "''")}'`;
}

export function generatePublicRepoBundle({
  repoFullName = 'owner/my-android-app',
  appName = 'My Android App',
  packageName = 'com.example.app',
  versionName = '1.0.0',
  versionCode = 1,
  minSdk = 24,
  startUrl = '',
  html = '',
  icon = null,
  permissions = undefined,
  themeColor = '#2563eb',
  splashEnabled = true,
  splashBgColor = '',
  fullscreen = false,
  pullToRefresh = true,
  pinchZoom = false,
  exitConfirm = true,
  orientation = 'auto',
  externalLinks = 'in_app',
  allowedDomains = '',
  offlineMode = 'friendly',
  offlineMessage = '',
  bottomNavStyle = 'material',
  bottomNav = undefined,
  bridgeEnabled = true,
  appLock = false,
  deepLinkScheme = '',
  deepLinkHost = '',
  updateFeedUrl = '',
  remoteConfigUrl = '',
  otaBundleUrl = '',
  customCss = '',
  customJs = '',
  cleanUserAgent = false,
  r8Shrink = true,
  abiSplit = false,
  encryptAssets = false,
  admobAppId = '',
  admobBannerId = '',
  admobInterstitialId = '',
  outputFormat = 'apk',
  buildVariant = 'release',
  description = '',
  panelUrl = 'https://github.com/siftifybd/GHbuilder',
  androidFiles = null,
} = {}) {
  const cleanRepo = String(repoFullName || 'owner/my-android-app').trim();
  const cleanAppName = String(appName || 'My Android App').trim() || 'My Android App';
  const cleanPkg = String(packageName || 'com.example.app').trim() || 'com.example.app';
  const cleanUrl = String(startUrl || '').trim();
  const fmt = ['apk', 'aab', 'both'].includes(outputFormat) ? outputFormat : 'apk';
  const variant = buildVariant === 'debug' ? 'debug' : 'release';
  const extLinks = externalLinks === 'external_browser' ? 'external_browser' : 'in_app';
  const htmlContent = !cleanUrl ? (String(html || '').trim() || HTML_STARTER_TEMPLATES.bio) : '';
  const safePkgSlug = cleanPkg.replace(/[^a-zA-Z0-9._-]/g, '-') || 'android-app';
  const safeAppSlug = cleanAppName.replace(/[\s+]+/g, '-').replace(/[^a-zA-Z0-9._-]/g, '').replace(/-{2,}/g, '-').replace(/^[.-_]+|[.-_]+$/g, '') || safePkgSlug;

  const badge = generateGhbuilderBadgeMarkdown({
    repo: cleanRepo,
    panelUrl,
    label: `Build ${cleanAppName} APK on BD Tool`,
  });

  const readme = `# ${cleanAppName}

${badge.markdown}

${description ? `${description}\n\n` : ''}> Built with **[BD Tool (BDTOOL)](${panelUrl})** — Android APK & Play Store AAB Studio developed by MD APON.

## Build Automatically with GitHub Actions

Every push or manual run in this repository compiles a signed Android **${fmt.toUpperCase()}** automatically using GitHub Actions (self-contained Android Gradle workflow — zero external dependencies):

1. Open the **Actions** tab in this repository and run **Build Android App (BDTOOL)** (or push a change${!cleanUrl ? ' to `web/index.html`' : ''}).
2. Download your compiled APK / Play Store bundle directly from **Releases** or the workflow **Artifacts**.
3. Or click the badge above anytime to open and customize this repository inside **BD Tool**.

## App Configuration

- **Package ID:** \`${cleanPkg}\`
- **Source:** ${cleanUrl ? cleanUrl : '`web/index.html` (Offline Web Bundle)'}
- **Output Format:** \`${fmt}\` (${variant})
`;

  const workflow = `name: Build Android App (BDTOOL)

on:
  push:
    branches: [ main, master ]
  workflow_dispatch:
    inputs:
      output_format:
        description: 'Output format (apk, aab, both)'
        required: false
        default: ${yamlSingleQuote(fmt)}
      build_variant:
        description: 'Build variant (release, debug)'
        required: false
        default: ${yamlSingleQuote(variant)}

permissions:
  contents: write

jobs:
  build-android:
    runs-on: ubuntu-latest
    steps:
      - name: Checkout repository
        uses: actions/checkout@v4

      - name: Set up JDK 21
        uses: actions/setup-java@v4
        with:
          distribution: 'temurin'
          java-version: '21'

      - name: Set up Android SDK & components
        run: |
          set -euo pipefail
          SDK_ROOT="\${ANDROID_SDK_ROOT:-\${ANDROID_HOME:-/usr/local/lib/android/sdk}}"
          SDKMGR="\$(command -v sdkmanager || find "\$SDK_ROOT/cmdline-tools" -name sdkmanager 2>/dev/null | head -n 1 || true)"
          if [ -n "\$SDKMGR" ]; then
            { yes || true; } | "\$SDKMGR" --sdk_root="\$SDK_ROOT" --licenses > /dev/null 2>&1 || true
            { yes || true; } | "\$SDKMGR" --sdk_root="\$SDK_ROOT" "platform-tools" "build-tools;35.0.0" "platforms;android-36"
          fi

      - name: Set up Gradle
        uses: gradle/actions/setup-gradle@v4
        with:
          gradle-version: '8.13'

      - name: Prepare web assets & release signing
        env:
          KS_B64: \${{ secrets.KEYSTORE_B64 }}
          KS_PASSWORD: \${{ secrets.KEYSTORE_PASSWORD }}
          KS_ALIAS_SECRET: \${{ secrets.KEY_ALIAS }}
          KS_KEY_PASSWORD: \${{ secrets.KEY_PASSWORD }}
          IN_VARIANT: \${{ github.event.inputs.build_variant }}
          DEF_VARIANT: ${yamlSingleQuote(variant)}
          PKG_NAME: ${yamlSingleQuote(cleanPkg)}
        run: |
          set -euo pipefail
          if [ -d "web" ] && [ -d "app/src/main" ] && [ -n "\$(ls -A web 2>/dev/null)" ]; then
            rm -rf app/src/main/assets/www
            mkdir -p app/src/main/assets/www
            tar --exclude='.git' --exclude='node_modules' --exclude='.github' -C web -cf - . | tar -C app/src/main/assets/www -xf -
          fi

          if [ -f "GHBuilderSeal.java" ] && [ -f "ghbuilder-vault-seal.json" ]; then
            java GHBuilderSeal.java
            rm -f GHBuilderSeal.java ghbuilder-vault-seal.json
          fi

          VARIANT="\${IN_VARIANT:-\$DEF_VARIANT}"
          if [ "\$VARIANT" != "debug" ]; then
            KEY_FILE="\$RUNNER_TEMP/ghbuilder-release.jks"
            rm -f "\$KEY_FILE"
            if [ -n "\${KS_B64:-}" ]; then
              printf '%s' "\$KS_B64" | base64 -d > "\$KEY_FILE"
              {
                echo "KS_PATH=\$KEY_FILE"
                echo "KS_PASS=\${KS_PASSWORD:-}"
                echo "KS_ALIAS=\${KS_ALIAS_SECRET:-upload}"
                echo "KS_KEY_PASS=\${KS_KEY_PASSWORD:-\${KS_PASSWORD:-}}"
              } >> "\$GITHUB_ENV"
            else
              GEN_PASS="ghbuilder_release_\$(date +%s)"
              echo "::add-mask::\$GEN_PASS"
              keytool -genkeypair -noprompt \\
                -keystore "\$KEY_FILE" \\
                -storepass "\$GEN_PASS" \\
                -alias "upload" \\
                -keypass "\$GEN_PASS" \\
                -keyalg RSA -keysize 2048 -validity 10000 \\
                -dname "CN=\${PKG_NAME:-BDTOOL}, OU=Mobile, O=BDTOOL, L=Cloud, ST=NA, C=US"
              {
                echo "KS_PATH=\$KEY_FILE"
                echo "KS_PASS=\$GEN_PASS"
                echo "KS_ALIAS=upload"
                echo "KS_KEY_PASS=\$GEN_PASS"
              } >> "\$GITHUB_ENV"
            fi
          fi

      - name: Compile Android Build
        env:
          IN_FMT: \${{ github.event.inputs.output_format }}
          DEF_FMT: ${yamlSingleQuote(fmt)}
          IN_VARIANT: \${{ github.event.inputs.build_variant }}
          DEF_VARIANT: ${yamlSingleQuote(variant)}
        run: |
          set -euo pipefail
          OUT_FMT="\${IN_FMT:-\$DEF_FMT}"
          VARIANT="\${IN_VARIANT:-\$DEF_VARIANT}"

          if [ "\$VARIANT" = "debug" ]; then
            gradle assembleDebug --no-daemon
          else
            if [ "\$OUT_FMT" = "apk" ] || [ "\$OUT_FMT" = "both" ]; then
              gradle assembleRelease --no-daemon
            fi
            if [ "\$OUT_FMT" = "aab" ] || [ "\$OUT_FMT" = "both" ]; then
              gradle bundleRelease -PghbNoAbiSplit=true --no-daemon
            fi
          fi

          rm -rf ghbuilder-dist
          mkdir -p ghbuilder-dist
          APP_VER="\$(grep -E 'versionName' app/build.gradle* 2>/dev/null | head -n1 | sed -E 's/.*["'"'"']([^"'"'"']+)["'"'"'].*/\\1/' || true)"
          APP_VER="\${APP_VER:-1.0.0}"
          OUT_BASE="${safeAppSlug}-BDTOOL-\$APP_VER"
          APK_SRC="\$(find app/build/outputs/apk -type f -name '*.apk' ! -name '*-androidTest.apk' | head -n1 || true)"
          AAB_SRC="\$(find app/build/outputs/bundle -type f -name '*.aab' | head -n1 || true)"
          [ -n "\$APK_SRC" ] && cp "\$APK_SRC" "ghbuilder-dist/\${OUT_BASE}.apk" || true
          [ -n "\$AAB_SRC" ] && cp "\$AAB_SRC" "ghbuilder-dist/\${OUT_BASE}.aab" || true
          ls -la ghbuilder-dist

      - name: Upload Android APK / AAB Artifact
        uses: actions/upload-artifact@v4
        with:
          name: ${safePkgSlug}-${fmt}
          path: ghbuilder-dist/*
          if-no-files-found: error

      - name: Publish GitHub Release
        env:
          GH_TOKEN: \${{ github.token }}
          APP_TITLE: ${yamlSingleQuote(cleanAppName)}
        run: |
          if [ -n "\$(ls -A ghbuilder-dist 2>/dev/null)" ]; then
            TAG="build-\${{ github.run_number }}"
            gh release create "\$TAG" ghbuilder-dist/* \\
              --title "\$APP_TITLE (\$TAG)" \\
              --notes "Built automatically with BD Tool (BDTOOL) — Developed by MD APON." || echo "Release skipped; download from workflow Artifacts."
          fi
`;

  const configJson = `${JSON.stringify({
    name: cleanAppName,
    packageName: cleanPkg,
    startUrl: cleanUrl || undefined,
    webDir: cleanUrl ? undefined : 'web',
    themeColor: themeColor || '#2563eb',
    externalLinks: extLinks,
    outputFormat: fmt,
    buildVariant: variant,
    encryptAssets: Boolean(encryptAssets),
    generator: 'bdtool',
  }, null, 2)}\n`;

  const files = new Map();

  let projectMap = androidFiles;
  if (!(projectMap instanceof Map)) {
    const webAssets = new Map();
    if (!cleanUrl && htmlContent) {
      webAssets.set('index.html', new TextEncoder().encode(htmlContent));
    }
    projectMap = generateProject(
      {
        appName: cleanAppName,
        packageName: cleanPkg,
        versionName,
        versionCode,
        minSdk,
        startUrl: cleanUrl || null,
        icon,
        permissions,
        themeColor,
        splashEnabled,
        splashBgColor,
        fullscreen,
        pullToRefresh,
        pinchZoom,
        exitConfirm,
        orientation,
        externalLinks: extLinks,
        allowedDomains,
        offlineMode,
        offlineMessage,
        bottomNavStyle,
        bottomNav,
        bridgeEnabled,
        appLock,
        deepLinkScheme,
        deepLinkHost,
        updateFeedUrl,
        remoteConfigUrl,
        otaBundleUrl,
        customCss,
        customJs,
        cleanUserAgent,
        r8Shrink,
        abiSplit,
        encryptAssets: Boolean(encryptAssets),
        admobAppId,
        admobBannerId,
        admobInterstitialId,
      },
      webAssets,
    );
  }

  for (const [relPath, bytes] of projectMap.entries()) {
    files.set(relPath, bytes);
  }

  files.set('README.md', readme);
  files.set('.github/workflows/android-apk.yml', workflow);
  files.set('ghbuilder.config.json', configJson);
  if (!cleanUrl) {
    files.set('web/index.html', htmlContent);
  }
  return { files, badge, workflowPath: '.github/workflows/android-apk.yml' };
}



