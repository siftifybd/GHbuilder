/**
 * Android WebView project generator (Web2APK-Pro).
 * Supports live URLs, offline HTML/ZIP bundles, OTA bundle updates, remote config,
 * configurable permissions, splash screen, native bottom navigation bar with vector icons,
 * DownloadManager, predictive back & exit confirmation, orientation lock, pinch-zoom,
 * smart external-link routing & domain allowlist, target="_blank"/popup handling,
 * custom CSS/JS injection, deep linking, GHBridge Pro JS API, biometric app lock,
 * update checker, ABI splits, optional Google AdMob & Firebase Push.
 */
import {
  ADMOB_APP_RE,
  ADMOB_UNIT_RE,
  ALLOWED_MIN_SDK,
  DEFAULT_PERMISSIONS,
  VERSION_RE,
  normalizeAllowedDomains,
  normalizeBottomNavStyle,
  normalizeBottomTabs,
  normalizeDeepLinkHost,
  normalizeDeepLinkScheme,
  normalizeHexColor,
  normalizeHttpsOptionalUrl,
  normalizeOfflineMode,
  normalizeOrientation,
  normalizeVersionCode,
} from './validate.js?v=16';

const DENSITIES = ['mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi'];
const ENC = new TextEncoder();

const NAV_VECTOR_PATHS = Object.freeze({
  home: 'M10,20V14H14V20H19V12H22L12,3L2,12H5V20H10Z',
  search: 'M15.5,14H14.71L14.43,13.73C15.41,12.59 16,11.11 16,9.5C16,5.91 13.09,3 9.5,3C5.91,3 3,5.91 3,9.5C3,13.09 5.91,16 9.5,16C11.11,16 12.59,15.41 13.73,14.43L14,14.71V15.5L19,20.49L20.49,19L15.5,14M9.5,14C7.01,14 5,11.99 5,9.5C5,7.01 7.01,5 9.5,5C11.99,5 14,7.01 14,9.5C14,11.99 11.99,14 9.5,14Z',
  cart: 'M7,18C5.9,18 5.01,18.9 5.01,20C5.01,21.1 5.9,22 7,22C8.1,22 9,21.1 9,20C9,18.9 8.1,18 7,18ZM17,18C15.9,18 15.01,18.9 15.01,20C15.01,21.1 15.9,22 17,22C18.1,22 19,21.1 19,20C19,18.9 18.1,18 17,18ZM7.17,14.75L7.2,14.63L8.1,13H15.55C16.3,13 16.96,12.59 17.3,11.97L21.16,4.96L19.42,4H19.41L18.31,6L15.55,11H8.53L8.4,10.73L6.16,6L5.21,4L4.27,2H1V4H3L6.6,11.59L5.25,14.04C5.09,14.32 5,14.65 5,15C5,16.1 5.9,17 7,17H19V15H7.42C7.29,15 7.17,14.89 7.17,14.75Z',
  user: 'M12,12C14.21,12 16,10.21 16,8C16,5.79 14.21,4 12,4C9.79,4 8,5.79 8,8C8,10.21 9.79,12 12,12ZM12,14C9.33,14 4,15.34 4,18V20H20V18C20,15.34 14.67,14 12,14Z',
  news: 'M20,3H4C2.9,3 2,3.9 2,5V19C2,20.1 2.9,21 4,21H20C21.1,21 22,20.1 22,19V5C22,3.9 21.1,3 20,3ZM14,17H6V15H14V17ZM18,13H6V11H18V13ZM18,9H6V7H18V9Z',
  star: 'M12,17.27L18.18,21L16.54,13.97L22,9.24L14.81,8.62L12,2L9.19,8.62L2,9.24L7.45,13.97L5.82,21L12,17.27Z',
});

export function xmlEscape(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function javaString(value) {
  return JSON.stringify(String(value ?? ''));
}

function buildVectorDrawableXml(pathData) {
  return `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="24dp"
    android:height="24dp"
    android:viewportWidth="24"
    android:viewportHeight="24">
    <path
        android:fillColor="#FFFFFFFF"
        android:pathData="${pathData}" />
</vector>
`;
}

function buildManifestPermissions(perms) {
  const lines = [];
  const features = [];
  if (perms.internet) {
    lines.push('    <uses-permission android:name="android.permission.INTERNET" />');
    lines.push('    <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />');
  }
  if (perms.location) {
    lines.push('    <uses-permission android:name="android.permission.ACCESS_FINE_LOCATION" />');
    lines.push('    <uses-permission android:name="android.permission.ACCESS_COARSE_LOCATION" />');
    features.push('    <uses-feature android:name="android.hardware.location.gps" android:required="false" />');
  }
  if (perms.camera) {
    lines.push('    <uses-permission android:name="android.permission.CAMERA" />');
    features.push('    <uses-feature android:name="android.hardware.camera" android:required="false" />');
  }
  if (perms.microphone) {
    lines.push('    <uses-permission android:name="android.permission.RECORD_AUDIO" />');
    features.push('    <uses-feature android:name="android.hardware.microphone" android:required="false" />');
  }
  if (perms.storage) {
    lines.push('    <uses-permission android:name="android.permission.READ_MEDIA_IMAGES" />');
    lines.push('    <uses-permission android:name="android.permission.READ_MEDIA_VIDEO" />');
    lines.push('    <uses-permission android:name="android.permission.READ_EXTERNAL_STORAGE" android:maxSdkVersion="32" />');
    lines.push('    <uses-permission android:name="android.permission.WRITE_EXTERNAL_STORAGE" android:maxSdkVersion="29" />');
  }
  if (perms.notifications) {
    lines.push('    <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />');
  }
  return [...lines, ...(features.length ? ['', ...features] : [])].join('\n');
}

function buildBottomNavCode(tabs, strExpr = javaString) {
  if (!tabs.length) {
    return { addHelper: '' };
  }
  const rows = tabs
    .map(
      (t) =>
        `        navItems.add(new String[]{${strExpr(t.label)}, ${strExpr(t.url)}, ${javaString(t.icon)}});`,
    )
    .join('\n');
  return {
    addHelper: rows,
  };
}

function buildAllowedDomainsLiteral(domains, strExpr = javaString) {
  if (!domains.length) return 'new String[0]';
  return `new String[]{${domains.map((d) => strExpr(d)).join(', ')}}`;
}

/* ============ Synchronous SHA-256 & AES-256 Vault Helpers ============ */
const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function sha256Bytes(data) {
  const input = data instanceof Uint8Array ? data : new Uint8Array(data || 0);
  const bitLen = input.length * 8;
  const padLen = ((input.length + 9 + 63) >> 6) << 6;
  const padded = new Uint8Array(padLen);
  padded.set(input, 0);
  padded[input.length] = 0x80;
  const dv = new DataView(padded.buffer);
  dv.setUint32(padLen - 8, Math.floor(bitLen / 0x100000000), false);
  dv.setUint32(padLen - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);
  for (let off = 0; off < padLen; off += 64) {
    for (let i = 0; i < 16; i += 1) w[i] = dv.getUint32(off + i * 4, false);
    for (let i = 16; i < 64; i += 1) {
      const s0 = ((w[i - 15] >>> 7) | (w[i - 15] << 25)) ^ ((w[i - 15] >>> 18) | (w[i - 15] << 14)) ^ (w[i - 15] >>> 3);
      const s1 = ((w[i - 2] >>> 17) | (w[i - 2] << 15)) ^ ((w[i - 2] >>> 19) | (w[i - 2] << 13)) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let a = h0; let b = h1; let c = h2; let d = h3;
    let e = h4; let f = h5; let g = h6; let h = h7;
    for (let i = 0; i < 64; i += 1) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + temp1) >>> 0;
      d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
  }

  const out = new Uint8Array(32);
  const odv = new DataView(out.buffer);
  [h0, h1, h2, h3, h4, h5, h6, h7].forEach((val, idx) => odv.setUint32(idx * 4, val, false));
  return out;
}

function bytesToHex(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 1) s += bytes[i].toString(16).padStart(2, '0');
  return s;
}

function bytesToBase64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function base64ToRawBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

function randomVaultBytes(n) {
  const out = new Uint8Array(n);
  globalThis.crypto.getRandomValues(out);
  return out;
}

function toSignedByteLiteral(bytes) {
  const items = [];
  for (let i = 0; i < bytes.length; i += 1) {
    const b = bytes[i] & 0xff;
    items.push(b > 127 ? b - 256 : b);
  }
  return `{${items.join(',')}}`;
}

function sealVaultString(str, idx, vaultKey, pathSalt) {
  const plain = ENC.encode(String(str ?? ''));
  if (plain.length === 0) return new Uint8Array(0);
  const cipher = new Uint8Array(plain.length);
  const header = new Uint8Array(vaultKey.length + pathSalt.length + 8);
  header.set(vaultKey, 0);
  header.set(pathSalt, vaultKey.length);
  const hdv = new DataView(header.buffer);
  hdv.setInt32(vaultKey.length + pathSalt.length, idx | 0, false);

  let pos = 0;
  let blk = 0;
  while (pos < plain.length) {
    hdv.setInt32(vaultKey.length + pathSalt.length + 4, blk | 0, false);
    const pad = sha256Bytes(header);
    const take = Math.min(32, plain.length - pos);
    for (let i = 0; i < take; i += 1) {
      cipher[pos + i] = plain[pos + i] ^ pad[i];
    }
    pos += take;
    blk += 1;
  }
  return cipher;
}

function buildGHVaultJava(pkg, vaultKey, pathSalt, sealedStrings) {
  const kMask = randomVaultBytes(32);
  const sMask = randomVaultBytes(16);
  const kSeed = (randomVaultBytes(1)[0] % 200) + 17;
  const sSeed = (randomVaultBytes(1)[0] % 200) + 31;

  const kEnc = new Uint8Array(32);
  for (let i = 0; i < 32; i += 1) {
    kEnc[i] = vaultKey[i] ^ kMask[i] ^ ((i * 37 + kSeed) & 0xff);
  }
  const sEnc = new Uint8Array(16);
  for (let i = 0; i < 16; i += 1) {
    sEnc[i] = pathSalt[i] ^ sMask[i] ^ ((i * 53 + sSeed) & 0xff);
  }

  const stringRows = sealedStrings
    .map((arr) => `        new byte[]${toSignedByteLiteral(arr)}`)
    .join(',\n');

  return `package ${pkg};

import android.content.Context;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Locale;

import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;

final class GHVault {
    private static final byte[] KA = new byte[]${toSignedByteLiteral(kEnc)};
    private static final byte[] KB = new byte[]${toSignedByteLiteral(kMask)};
    private static final byte[] SA = new byte[]${toSignedByteLiteral(sEnc)};
    private static final byte[] SB = new byte[]${toSignedByteLiteral(sMask)};
    private static final byte[][] ST = new byte[][]{
${stringRows}
    };

    static final class AssetHit {
        final InputStream stream;
        final String path;
        AssetHit(InputStream stream, String path) {
            this.stream = stream;
            this.path = path;
        }
    }

    private static byte[] k() {
        byte[] out = new byte[32];
        for (int i = 0; i < 32; i++) {
            out[i] = (byte) ((KA[i] & 0xff) ^ (KB[i] & 0xff) ^ ((i * 37 + ${kSeed}) & 0xff));
        }
        return out;
    }

    private static byte[] pSalt() {
        byte[] out = new byte[16];
        for (int i = 0; i < 16; i++) {
            out[i] = (byte) ((SA[i] & 0xff) ^ (SB[i] & 0xff) ^ ((i * 53 + ${sSeed}) & 0xff));
        }
        return out;
    }

    private static String hex(byte[] b) {
        StringBuilder sb = new StringBuilder(b.length * 2);
        for (byte value : b) {
            int v = value & 0xff;
            if (v < 16) sb.append('0');
            sb.append(Integer.toHexString(v));
        }
        return sb.toString();
    }

    static String s(int idx) {
        if (idx < 0 || idx >= ST.length) return "";
        byte[] enc = ST[idx];
        if (enc.length == 0) return "";
        try {
            byte[] key = k();
            byte[] salt = pSalt();
            byte[] header = new byte[key.length + salt.length + 8];
            System.arraycopy(key, 0, header, 0, key.length);
            System.arraycopy(salt, 0, header, key.length, salt.length);
            int idxOff = key.length + salt.length;
            header[idxOff] = (byte) ((idx >>> 24) & 0xff);
            header[idxOff + 1] = (byte) ((idx >>> 16) & 0xff);
            header[idxOff + 2] = (byte) ((idx >>> 8) & 0xff);
            header[idxOff + 3] = (byte) (idx & 0xff);

            byte[] plain = new byte[enc.length];
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            int pos = 0;
            int blk = 0;
            while (pos < enc.length) {
                header[idxOff + 4] = (byte) ((blk >>> 24) & 0xff);
                header[idxOff + 5] = (byte) ((blk >>> 16) & 0xff);
                header[idxOff + 6] = (byte) ((blk >>> 8) & 0xff);
                header[idxOff + 7] = (byte) (blk & 0xff);
                md.reset();
                byte[] pad = md.digest(header);
                int take = Math.min(32, enc.length - pos);
                for (int i = 0; i < take; i++) {
                    plain[pos + i] = (byte) ((enc[pos + i] & 0xff) ^ (pad[i] & 0xff));
                }
                pos += take;
                blk++;
            }
            return new String(plain, StandardCharsets.UTF_8);
        } catch (Throwable ignored) {
            return "";
        }
    }

    private static InputStream openExact(Context ctx, String relPath) {
        try {
            String saltHex = hex(pSalt());
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] digest = md.digest((saltHex + ":" + relPath).getBytes(StandardCharsets.UTF_8));
            String entry = "v/" + hex(digest) + ".bin";
            try (InputStream is = ctx.getAssets().open(entry)) {
                ByteArrayOutputStream baos = new ByteArrayOutputStream();
                byte[] buf = new byte[8192];
                int n;
                while ((n = is.read(buf)) > 0) baos.write(buf, 0, n);
                byte[] blob = baos.toByteArray();
                if (blob.length <= 12) return null;
                Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
                cipher.init(Cipher.DECRYPT_MODE, new SecretKeySpec(k(), "AES"), new GCMParameterSpec(128, blob, 0, 12));
                byte[] plain = cipher.doFinal(blob, 12, blob.length - 12);
                return new ByteArrayInputStream(plain);
            }
        } catch (Throwable ignored) {
            return null;
        }
    }

    static AssetHit openAsset(Context ctx, String rawPath) {
        String p = rawPath == null ? "" : rawPath.replace('\\\\', '/');
        while (p.startsWith("/")) p = p.substring(1);
        if (p.contains("..")) return null;
        if (p.isEmpty() || p.endsWith("/")) p = p + "index.html";

        InputStream exact = openExact(ctx, p);
        if (exact != null) return new AssetHit(exact, p);

        if (!p.contains(".")) {
            String nested = p + "/index.html";
            InputStream sub = openExact(ctx, nested);
            if (sub != null) return new AssetHit(sub, nested);
            InputStream spa = openExact(ctx, "index.html");
            if (spa != null) return new AssetHit(spa, "index.html");
        }
        return null;
    }

    static String mime(String path) {
        String low = path == null ? "" : path.toLowerCase(Locale.US);
        if (low.endsWith(".html") || low.endsWith(".htm")) return "text/html";
        if (low.endsWith(".js") || low.endsWith(".mjs")) return "application/javascript";
        if (low.endsWith(".css")) return "text/css";
        if (low.endsWith(".json") || low.endsWith(".map")) return "application/json";
        if (low.endsWith(".svg")) return "image/svg+xml";
        if (low.endsWith(".png")) return "image/png";
        if (low.endsWith(".jpg") || low.endsWith(".jpeg")) return "image/jpeg";
        if (low.endsWith(".webp")) return "image/webp";
        if (low.endsWith(".gif")) return "image/gif";
        if (low.endsWith(".ico")) return "image/x-icon";
        if (low.endsWith(".woff2")) return "font/woff2";
        if (low.endsWith(".woff")) return "font/woff";
        if (low.endsWith(".ttf")) return "font/ttf";
        if (low.endsWith(".mp3")) return "audio/mpeg";
        if (low.endsWith(".ogg")) return "audio/ogg";
        if (low.endsWith(".wav")) return "audio/wav";
        if (low.endsWith(".mp4")) return "video/mp4";
        if (low.endsWith(".webm")) return "video/webm";
        if (low.endsWith(".wasm")) return "application/wasm";
        if (low.endsWith(".xml")) return "application/xml";
        if (low.endsWith(".txt") || low.endsWith(".md")) return "text/plain";
        return "application/octet-stream";
    }

    static String encoding(String mime) {
        if (mime != null && (mime.startsWith("text/") || "application/javascript".equals(mime)
                || "application/json".equals(mime) || "image/svg+xml".equals(mime) || "application/xml".equals(mime))) {
            return "UTF-8";
        }
        return null;
    }
}
`;
}

function buildGHBuilderSealJava() {
  return `import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Base64;
import java.util.Comparator;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Collectors;
import java.util.stream.Stream;

import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;

public class GHBuilderSeal {
    private static String extractJsonField(String json, String key) {
        Matcher m = Pattern.compile("\\"" + Pattern.quote(key) + "\\"\\\\s*:\\\\s*\\"([^\\"]+)\\"").matcher(json);
        if (!m.find()) throw new IllegalStateException("Missing field: " + key);
        return m.group(1);
    }

    private static String hex(byte[] b) {
        StringBuilder sb = new StringBuilder(b.length * 2);
        for (byte value : b) {
            int v = value & 0xff;
            if (v < 16) sb.append('0');
            sb.append(Integer.toHexString(v));
        }
        return sb.toString();
    }

    public static void main(String[] args) throws Exception {
        Path wwwRoot = Paths.get("app/src/main/assets/www");
        if (!Files.isDirectory(wwwRoot)) {
            System.out.println("GHbuilder Vault: no offline web bundle to seal");
            return;
        }
        String sealJson = Files.readString(Paths.get("ghbuilder-vault-seal.json"), StandardCharsets.UTF_8);
        byte[] keyBytes = Base64.getDecoder().decode(extractJsonField(sealJson, "key"));
        String saltHex = extractJsonField(sealJson, "salt");

        Path outDir = Paths.get("app/src/main/assets/v");
        Files.createDirectories(outDir);

        SecureRandom rng = new SecureRandom();
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        SecretKeySpec keySpec = new SecretKeySpec(keyBytes, "AES");

        List<Path> regularFiles;
        try (Stream<Path> walk = Files.walk(wwwRoot)) {
            regularFiles = walk.filter(Files::isRegularFile).collect(Collectors.toList());
        }

        int count = 0;
        for (Path p : regularFiles) {
            String rel = wwwRoot.relativize(p).toString().replace('\\\\', '/');
            byte[] plain = Files.readAllBytes(p);
            byte[] iv = new byte[12];
            rng.nextBytes(iv);

            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, keySpec, new GCMParameterSpec(128, iv));
            byte[] enc = cipher.doFinal(plain);

            byte[] out = new byte[12 + enc.length];
            System.arraycopy(iv, 0, out, 0, 12);
            System.arraycopy(enc, 0, out, 12, enc.length);

            md.reset();
            byte[] nameHash = md.digest((saltHex + ":" + rel).getBytes(StandardCharsets.UTF_8));
            Files.write(outDir.resolve(hex(nameHash) + ".bin"), out);
            count++;
        }

        try (Stream<Path> walk = Files.walk(wwwRoot)) {
            walk.sorted(Comparator.reverseOrder()).forEach(path -> {
                try { Files.deleteIfExists(path); } catch (IOException ignored) {}
            });
        }
        System.out.println("GHbuilder Vault: sealed " + count + " web asset(s) with AES-256-GCM");
    }
}
`;
}

/**
 * @param {object} spec
 * @param {Map<string, Uint8Array>} webFiles
 * @returns {Map<string, Uint8Array>}
 */
export function generateProject(spec, webFiles) {
  if (!VERSION_RE.test(spec.versionName)) throw new Error('সংস্করণ সঠিক নয়');
  if (!ALLOWED_MIN_SDK.includes(spec.minSdk)) throw new Error('ন্যূনতম Android সঠিক নয়');
  const versionCode = normalizeVersionCode(spec.versionCode ?? 1);
  if (!versionCode) throw new Error('ভার্সন কোড সঠিক নয়');

  const perms = { ...DEFAULT_PERMISSIONS, ...(spec.permissions || {}) };
  const themeColor = normalizeHexColor(spec.themeColor, '#2563eb');
  const splashEnabled = spec.splashEnabled !== false;
  const splashBg = normalizeHexColor(spec.splashBgColor || themeColor, themeColor);
  const fullscreen = Boolean(spec.fullscreen);
  const pullToRefresh = Boolean(spec.pullToRefresh);
  const pinchZoom = spec.pinchZoom !== false;
  const exitConfirm = spec.exitConfirm !== false;
  const openExternal = spec.externalLinks === 'external_browser';
  const allowedDomains = normalizeAllowedDomains(spec.allowedDomains);
  const orientation = normalizeOrientation(spec.orientation);
  const bridgeEnabled = spec.bridgeEnabled !== false;
  const appLock = spec.appLock === 'biometric' ? 'biometric' : 'none';
  const customCss = String(spec.customCss || '').slice(0, 16000);
  const customJs = String(spec.customJs || '').slice(0, 16000);
  const offlineMode = normalizeOfflineMode(spec.offlineMode);
  const offlineMessage = String(spec.offlineMessage || '').trim().slice(0, 200) || 'Please check your internet connection and tap Retry.';
  const updateFeedUrl = normalizeHttpsOptionalUrl(spec.updateFeedUrl);
  const remoteConfigUrl = normalizeHttpsOptionalUrl(spec.remoteConfigUrl);
  const otaBundleUrl = normalizeHttpsOptionalUrl(spec.otaBundleUrl);
  const deepScheme = normalizeDeepLinkScheme(spec.deepLinkScheme);
  const deepHost = normalizeDeepLinkHost(spec.deepLinkHost);
  const bottomTabs = normalizeBottomTabs(spec.bottomNav);
  const bottomNavStyle = normalizeBottomNavStyle(spec.bottomNavStyle);
  const r8Shrink = Boolean(spec.r8Shrink);
  const abiSplit = Boolean(spec.abiSplit);
  const cleanUserAgent = Boolean(spec.cleanUserAgent);
  const encryptAssets = Boolean(spec.encryptAssets);

  const admobAppId = ADMOB_APP_RE.test(String(spec.admobAppId || '').trim())
    ? String(spec.admobAppId).trim()
    : '';
  const admobBannerId = admobAppId && ADMOB_UNIT_RE.test(String(spec.admobBannerId || '').trim())
    ? String(spec.admobBannerId).trim()
    : '';
  const admobInterstitialId = admobAppId && ADMOB_UNIT_RE.test(String(spec.admobInterstitialId || '').trim())
    ? String(spec.admobInterstitialId).trim()
    : '';

  const hasFirebase = Boolean(spec.firebaseGoogleServicesJson);
  const effectiveMinSdk = (admobAppId || hasFirebase) && spec.minSdk < 23 ? 23 : spec.minSdk;

  const pkg = spec.packageName;
  const pkgPath = pkg.split('.').join('/');
  const files = new Map();
  const put = (path, content) => files.set(path, typeof content === 'string' ? ENC.encode(content) : content);

  const vaultKey = encryptAssets ? randomVaultBytes(32) : null;
  const pathSalt = encryptAssets ? randomVaultBytes(16) : null;
  const sealedStringTable = [];
  const strExpr = encryptAssets
    ? (val) => {
        const s = String(val ?? '');
        if (!s) return '""';
        const idx = sealedStringTable.length;
        sealedStringTable.push(sealVaultString(s, idx, vaultKey, pathSalt));
        return `GHVault.s(${idx})`;
      }
    : javaString;

  put('settings.gradle', `pluginManagement {
    repositories { google(); mavenCentral(); gradlePluginPortal() }
}
dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.PREFER_SETTINGS)
    repositories { google(); mavenCentral() }
}
rootProject.name = 'webapp'
include ':app'
`);

  const rootPlugins = [
    `    id 'com.android.application' version '8.9.1' apply false`,
    hasFirebase ? `    id 'com.google.gms.google-services' version '4.4.2' apply false` : null,
  ].filter(Boolean).join('\n');

  put('build.gradle', `plugins {
${rootPlugins}
}
`);

  put('gradle.properties', `org.gradle.jvmargs=-Xmx2048m -Dfile.encoding=UTF-8
android.nonTransitiveRClass=true
`);

  const appPlugins = [
    `    id 'com.android.application'`,
    hasFirebase ? `    id 'com.google.gms.google-services'` : null,
  ].filter(Boolean).join('\n');

  const deps = [];
  if (admobAppId) {
    deps.push(`    implementation 'com.google.android.gms:play-services-ads:23.6.0'`);
  }
  if (hasFirebase) {
    deps.push(`    implementation 'com.google.firebase:firebase-messaging:24.1.0'`);
  }

  const abiSplitBlock = abiSplit
    ? `
    if (!isBundleTask) {
        splits {
            abi {
                enable true
                reset()
                include 'armeabi-v7a', 'arm64-v8a'
                universalApk true
            }
        }
    }
`
    : '';

  put('app/build.gradle', `plugins {
${appPlugins}
}

def ksPath = System.getenv("KS_PATH")
def isBundleTask = gradle.startParameter.taskNames.any { it.toLowerCase().contains("bundle") } || project.hasProperty("ghbNoAbiSplit")

android {
    namespace '${pkg}'
    compileSdk 36

    defaultConfig {
        applicationId '${pkg}'
        minSdk ${effectiveMinSdk}
        targetSdk 36
        versionCode ${versionCode}
        versionName '${spec.versionName}'
    }

    compileOptions {
        sourceCompatibility JavaVersion.VERSION_17
        targetCompatibility JavaVersion.VERSION_17
    }

    lint {
        abortOnError false
        checkReleaseBuilds false
    }
${abiSplitBlock}
    signingConfigs {
        release {
            if (ksPath) {
                storeFile file(ksPath)
                storePassword System.getenv('KS_PASS')
                keyAlias System.getenv('KS_ALIAS')
                keyPassword System.getenv('KS_KEY_PASS')
            }
        }
    }

    buildTypes {
        release {
            minifyEnabled ${r8Shrink}
            ${r8Shrink ? `shrinkResources true\n            proguardFiles getDefaultProguardFile('proguard-android-optimize.txt'), 'proguard-rules.pro'` : ''}
            if (ksPath) {
                signingConfig signingConfigs.release
            }
        }
    }
}
${deps.length ? `\ndependencies {\n${deps.join('\n')}\n}\n` : ''}`);

  if (r8Shrink) {
    put('app/proguard-rules.pro', `-keepattributes *Annotation*,Signature,InnerClasses
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}
-keep class ${pkg}.MainActivity$GHBridge { *; }
-dontwarn com.google.android.gms.**
-dontwarn com.google.firebase.**
`);
  }

  const iconAttr = spec.icon ? '@mipmap/ic_launcher' : '@android:drawable/sym_def_app_icon';
  const manifestPerms = buildManifestPermissions(perms);

  let deepLinkFilters = '';
  if (deepScheme || deepHost) {
    const schemeAttr = deepScheme ? `\n                <data android:scheme="${xmlEscape(deepScheme)}" />` : '';
    const hostFilters = deepHost
      ? `\n            <intent-filter android:autoVerify="true">\n                <action android:name="android.intent.action.VIEW" />\n                <category android:name="android.intent.category.DEFAULT" />\n                <category android:name="android.intent.category.BROWSABLE" />\n                <data android:scheme="https" android:host="${xmlEscape(deepHost)}" />\n                <data android:scheme="http" android:host="${xmlEscape(deepHost)}" />\n            </intent-filter>`
      : '';
    const customSchemeFilter = deepScheme
      ? `\n            <intent-filter>\n                <action android:name="android.intent.action.VIEW" />\n                <category android:name="android.intent.category.DEFAULT" />\n                <category android:name="android.intent.category.BROWSABLE" />${schemeAttr}\n            </intent-filter>`
      : '';
    deepLinkFilters = customSchemeFilter + hostFilters;
  }

  const admobMeta = admobAppId
    ? `\n        <meta-data\n            android:name="com.google.android.gms.ads.APPLICATION_ID"\n            android:value="${xmlEscape(admobAppId)}" />`
    : '';

  const fcmServiceDecl = hasFirebase
    ? `\n        <service\n            android:name=".GHFirebaseService"\n            android:exported="false">\n            <intent-filter>\n                <action android:name="com.google.firebase.MESSAGING_EVENT" />\n            </intent-filter>\n        </service>`
    : '';

  const orientationAttr =
    orientation === 'portrait'
      ? `\n            android:screenOrientation="portrait"`
      : orientation === 'landscape'
        ? `\n            android:screenOrientation="landscape"`
        : '';

  put('app/src/main/AndroidManifest.xml', `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
${manifestPerms}

    <application
        android:allowBackup="true"
        android:icon="${iconAttr}"
        android:label="@string/app_name"
        android:supportsRtl="true"
        android:usesCleartextTraffic="true"
        android:enableOnBackInvokedCallback="true"
        android:theme="@android:style/Theme.Material.Light.NoActionBar">${admobMeta}
        <activity
            android:name=".MainActivity"
            android:exported="true"
            android:launchMode="singleTask"${orientationAttr}
            android:windowSoftInputMode="adjustResize"
            android:configChanges="orientation|screenSize|screenLayout|keyboardHidden|smallestScreenSize">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>${deepLinkFilters}
        </activity>${fcmServiceDecl}
    </application>
</manifest>
`);

  put('app/src/main/res/values/strings.xml', `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <string name="app_name">${xmlEscape(spec.appName)}</string>
</resources>
`);

  for (const [iconKey, pathData] of Object.entries(NAV_VECTOR_PATHS)) {
    put(`app/src/main/res/drawable/ic_nav_${iconKey}.xml`, buildVectorDrawableXml(pathData));
  }

  if (hasFirebase) {
    put('app/google-services.json', spec.firebaseGoogleServicesJson);
    put(`app/src/main/java/${pkgPath}/GHFirebaseService.java`, `package ${pkg};

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Intent;
import android.os.Build;
import android.app.Notification;
import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;

public class GHFirebaseService extends FirebaseMessagingService {
    private static final String CHANNEL_ID = "ghbuilder_push";

    @Override
    public void onMessageReceived(RemoteMessage message) {
        String title = getString(R.string.app_name);
        String body = "";
        if (message.getNotification() != null) {
            if (message.getNotification().getTitle() != null) title = message.getNotification().getTitle();
            if (message.getNotification().getBody() != null) body = message.getNotification().getBody();
        } else if (message.getData().containsKey("body")) {
            body = message.getData().get("body");
            if (message.getData().containsKey("title")) title = message.getData().get("title");
        }
        if (body == null || body.isEmpty()) return;

        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (nm == null) return;
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel ch = new NotificationChannel(CHANNEL_ID, "Push Notifications", NotificationManager.IMPORTANCE_HIGH);
            nm.createNotificationChannel(ch);
        }
        Intent intent = new Intent(this, MainActivity.class);
        intent.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        int flags = Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT : PendingIntent.FLAG_UPDATE_CURRENT;
        PendingIntent pi = PendingIntent.getActivity(this, 0, intent, flags);

        Notification.Builder builder = Build.VERSION.SDK_INT >= 26
                ? new Notification.Builder(this, CHANNEL_ID)
                : new Notification.Builder(this);
        builder.setContentTitle(title)
                .setContentText(body)
                .setSmallIcon(android.R.drawable.ic_dialog_info)
                .setAutoCancel(true)
                .setContentIntent(pi);
        nm.notify((int) (System.currentTimeMillis() & 0xfffffff), builder.build());
    }
}
`);
  }

  const startLiteral = spec.startUrl ?? (encryptAssets ? 'https://appassets.ghb.local/index.html' : 'file:///android_asset/www/index.html');
  const navHelper = buildBottomNavCode(bottomTabs, strExpr);
  const startHost = (() => {
    try { return startLiteral.startsWith('http') ? new URL(startLiteral).hostname.toLowerCase() : ''; } catch { return ''; }
  })();

  const appNameExpr = strExpr(spec.appName);
  const startUrlExpr = strExpr(startLiteral);
  const startHostExpr = strExpr(startHost);
  const allowedDomainsExpr = buildAllowedDomainsLiteral(allowedDomains, strExpr);
  const themeColorExpr = strExpr(themeColor);
  const splashBgExpr = strExpr(splashBg);
  const updateFeedExpr = strExpr(updateFeedUrl);
  const remoteConfigExpr = strExpr(remoteConfigUrl);
  const otaBundleExpr = strExpr(otaBundleUrl);
  const offlineMsgExpr = strExpr(offlineMessage);
  const customCssExpr = strExpr(customCss);
  const customJsExpr = strExpr(customJs);
  const admobAppExpr = strExpr(admobAppId);
  const admobBannerExpr = strExpr(admobBannerId);
  const admobInterExpr = strExpr(admobInterstitialId);

  put(`app/src/main/java/${pkgPath}/MainActivity.java`, `package ${pkg};

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.app.DownloadManager;
import android.app.KeyguardManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.hardware.camera2.CameraManager;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.NetworkInfo;
import android.net.Uri;
import android.os.BatteryManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.Message;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.DownloadListener;
import android.webkit.GeolocationPermissions;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.URLUtil;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONObject;

import java.io.BufferedInputStream;
import java.io.BufferedReader;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStreamReader;
import java.lang.reflect.Method;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

public class MainActivity extends Activity {
    private static final String APP_NAME = ${appNameExpr};
    private static final String START_URL = ${startUrlExpr};
    private static final String START_HOST = ${startHostExpr};
    private static final String[] ALLOWED_DOMAINS = ${allowedDomainsExpr};
    private static final String THEME_COLOR = ${themeColorExpr};
    private static final String SPLASH_BG = ${splashBgExpr};
    private static final boolean SPLASH_ENABLED = ${splashEnabled};
    private static final boolean FULLSCREEN = ${fullscreen};
    private static final boolean PULL_TO_REFRESH = ${pullToRefresh};
    private static final boolean PINCH_ZOOM = ${pinchZoom};
    private static final boolean EXIT_CONFIRM = ${exitConfirm};
    private static final boolean OPEN_EXTERNAL = ${openExternal};
    private static final boolean BOTTOM_NAV_FLOATING = ${bottomNavStyle === 'floating'};
    private static final boolean CACHE_FIRST_OFFLINE = ${offlineMode === 'cache_first'};
    private static final boolean ASK_NOTIF = ${Boolean(perms.notifications)};
    private static final boolean BRIDGE_ENABLED = ${bridgeEnabled};
    private static final boolean APP_LOCK_BIO = ${appLock === 'biometric'};
    private static final boolean VAULT_SEALED = ${encryptAssets};
    private static final int CURRENT_VERSION_CODE = ${versionCode};
    private static final String UPDATE_FEED_URL = ${updateFeedExpr};
    private static final String REMOTE_CONFIG_URL = ${remoteConfigExpr};
    private static final String OTA_BUNDLE_URL = ${otaBundleExpr};
    private static final String OFFLINE_MESSAGE = ${offlineMsgExpr};
    private static final String CUSTOM_CSS = ${customCssExpr};
    private static final String CUSTOM_JS = ${customJsExpr};
    private static final String ADMOB_APP_ID = ${admobAppExpr};
    private static final String ADMOB_BANNER_ID = ${admobBannerExpr};
    private static final String ADMOB_INTER_ID = ${admobInterExpr};
    private static final String PREFS_NAME = "ghbuilder_app_prefs";
    private static final String LOCAL_NOTIF_CHANNEL = "ghbuilder_local";

    private static final int REQ_FILE = 1001;
    private static final int REQ_MEDIA = 1002;
    private static final int REQ_GEO = 1003;
    private static final int REQ_NOTIF = 1004;
    private static final int REQ_LOCK = 1005;

    private WebView webView;
    private ProgressBar progressBar;
    private View splashOverlay;
    private FrameLayout adBannerContainer;
    private LinearLayout bottomNavBar;
    private boolean appUnlocked = !APP_LOCK_BIO;
    private boolean hasFinishedInitialLoad = false;
    private ValueCallback<Uri[]> fileCallback;
    private PermissionRequest pendingMediaRequest;
    private String pendingGeoOrigin;
    private GeolocationPermissions.Callback pendingGeoCallback;
    private float pullStartY = -1f;
    private boolean pullTriggered = false;
    private final List<ImageView> navIconViews = new ArrayList<>();
    private final List<TextView> navLabelViews = new ArrayList<>();
    private final List<String[]> navItems = new ArrayList<>();

    @SuppressLint({"SetJavaScriptEnabled", "ClickableViewAccessibility"})
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        applyWindowStyle(THEME_COLOR);

        LinearLayout shell = new LinearLayout(this);
        shell.setOrientation(LinearLayout.VERTICAL);

        FrameLayout stage = new FrameLayout(this);
        webView = new WebView(this);
        stage.addView(webView, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT));

        progressBar = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        progressBar.setMax(100);
        progressBar.setVisibility(View.GONE);
        int barHeight = Math.max(4, Math.round(3 * getResources().getDisplayMetrics().density));
        stage.addView(progressBar, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, barHeight, Gravity.TOP));

        if (SPLASH_ENABLED) {
            splashOverlay = buildSplashOverlay();
            stage.addView(splashOverlay, new FrameLayout.LayoutParams(
                    FrameLayout.LayoutParams.MATCH_PARENT,
                    FrameLayout.LayoutParams.MATCH_PARENT));
        }

        shell.addView(stage, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f));

        if (!ADMOB_BANNER_ID.isEmpty()) {
            adBannerContainer = new FrameLayout(this);
            adBannerContainer.setBackgroundColor(Color.parseColor("#0f172a"));
            shell.addView(adBannerContainer, new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT));
        }

${navHelper.addHelper}
        if (navItems.size() >= 2) {
            bottomNavBar = buildBottomNavBar();
            LinearLayout.LayoutParams navLp = new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT);
            if (BOTTOM_NAV_FLOATING) {
                int m = Math.round(12 * getResources().getDisplayMetrics().density);
                navLp.setMargins(m, Math.round(4 * getResources().getDisplayMetrics().density), m, m);
            }
            shell.addView(bottomNavBar, navLp);
        }

        setContentView(shell);

        if (Build.VERSION.SDK_INT >= 33) {
            try {
                getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                        android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT,
                        this::handleBackAction);
            } catch (Throwable ignored) { }
        }

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setAllowFileAccess(true);
        settings.setAllowContentAccess(true);
        settings.setSupportMultipleWindows(true);
        settings.setJavaScriptCanOpenWindowsAutomatically(true);
        settings.setGeolocationEnabled(${Boolean(perms.location)});
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);
        settings.setBuiltInZoomControls(PINCH_ZOOM);
        settings.setSupportZoom(PINCH_ZOOM);
        settings.setDisplayZoomControls(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
        if (CACHE_FIRST_OFFLINE) {
            settings.setCacheMode(isNetworkAvailable() ? WebSettings.LOAD_DEFAULT : WebSettings.LOAD_CACHE_ELSE_NETWORK);
        }
        String effectiveInitialUrl = resolveEffectiveStartUrl();
        if (effectiveInitialUrl.startsWith("file://")) {
            settings.setAllowFileAccessFromFileURLs(true);
            settings.setAllowUniversalAccessFromFileURLs(true);
        }
        ${cleanUserAgent ? `String defaultUa = settings.getUserAgentString();
        if (defaultUa != null) {
            settings.setUserAgentString(defaultUa.replace("; wv)", ")").replace("; wv", ""));
        }` : ''}

        if (BRIDGE_ENABLED) {
            webView.addJavascriptInterface(new GHBridge(), "GHBridge");
        }

        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(webView, true);

        if (PULL_TO_REFRESH) {
            webView.setOnTouchListener((v, ev) -> {
                int action = ev.getActionMasked();
                if (action == MotionEvent.ACTION_DOWN) {
                    pullStartY = webView.getScrollY() == 0 ? ev.getY() : -1f;
                    pullTriggered = false;
                } else if (action == MotionEvent.ACTION_MOVE && pullStartY >= 0 && !pullTriggered) {
                    if (webView.getScrollY() == 0 && (ev.getY() - pullStartY) > 180f) {
                        pullTriggered = true;
                        Toast.makeText(MainActivity.this, "Refreshing...", Toast.LENGTH_SHORT).show();
                        webView.reload();
                    }
                } else if (action == MotionEvent.ACTION_UP || action == MotionEvent.ACTION_CANCEL) {
                    pullStartY = -1f;
                    pullTriggered = false;
                }
                return false;
            });
        }

        webView.setWebViewClient(new WebViewClient() {
${encryptAssets ? `            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                if (request == null || request.getUrl() == null) return super.shouldInterceptRequest(view, request);
                Uri uri = request.getUrl();
                String scheme = uri.getScheme() != null ? uri.getScheme().toLowerCase(Locale.US) : "";
                String host = uri.getHost() != null ? uri.getHost().toLowerCase(Locale.US) : "";
                if ("https".equals(scheme) && "appassets.ghb.local".equals(host)) {
                    Map<String, String> headers = new HashMap<>();
                    headers.put("Access-Control-Allow-Origin", "*");
                    headers.put("Cache-Control", "no-store");
                    if ("OPTIONS".equalsIgnoreCase(request.getMethod())) {
                        return new WebResourceResponse("text/plain", "UTF-8", 204, "No Content", headers, new ByteArrayInputStream(new byte[0]));
                    }
                    GHVault.AssetHit hit = GHVault.openAsset(MainActivity.this, uri.getPath());
                    if (hit != null && hit.stream != null) {
                        String mime = GHVault.mime(hit.path);
                        return new WebResourceResponse(mime, GHVault.encoding(mime), 200, "OK", headers, hit.stream);
                    }
                    return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", headers, new ByteArrayInputStream(new byte[0]));
                }
                return super.shouldInterceptRequest(view, request);
            }

` : ''}            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                if (request == null) return false;
                Uri uri = request.getUrl();
                if (uri == null) return false;
                if (Build.VERSION.SDK_INT >= 21 && !request.isForMainFrame()) {
                    return false;
                }
                String scheme = uri.getScheme() != null ? uri.getScheme().toLowerCase(Locale.US) : "";
                if ("http".equals(scheme) || "https".equals(scheme) || "file".equals(scheme)
                        || "about".equals(scheme) || "data".equals(scheme) || "blob".equals(scheme)) {
                    if (OPEN_EXTERNAL && ("http".equals(scheme) || "https".equals(scheme))) {
                        String reqHost = uri.getHost() != null ? uri.getHost().toLowerCase(Locale.US) : "";
                        if (!isOwnOrAllowedHost(reqHost)) {
                            boolean initialAutoRedirect = Build.VERSION.SDK_INT >= 21 && !request.hasGesture() && !hasFinishedInitialLoad;
                            if (!initialAutoRedirect) {
                                openUriExternally(uri);
                                return true;
                            }
                        }
                    }
                    return false;
                }
                if ("intent".equals(scheme)) {
                    try {
                        Intent intent = Intent.parseUri(uri.toString(), Intent.URI_INTENT_SCHEME);
                        if (intent != null && intent.resolveActivity(getPackageManager()) != null) {
                            startActivity(intent);
                            return true;
                        }
                        String fallback = intent != null ? intent.getStringExtra("browser_fallback_url") : null;
                        if (fallback != null && !fallback.isEmpty()) {
                            view.loadUrl(fallback);
                            return true;
                        }
                    } catch (Exception ignored) { }
                    return true;
                }
                openUriExternally(uri);
                return true;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                if (url != null && !"about:blank".equals(url) && !url.startsWith("data:")) {
                    hasFinishedInitialLoad = true;
                }
                dismissSplash();
                if (!CUSTOM_CSS.isEmpty()) {
                    String cssJs = "(function(){var s=document.getElementById('ghb-css');if(!s){s=document.createElement('style');s.id='ghb-css';document.head.appendChild(s);}s.textContent=" + JSONObject.quote(CUSTOM_CSS) + ";})();";
                    view.evaluateJavascript(cssJs, null);
                }
                if (!CUSTOM_JS.isEmpty()) {
                    view.evaluateJavascript(CUSTOM_JS, null);
                }
                updateActiveTabHighlight(url);
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (Build.VERSION.SDK_INT >= 23 && request != null && request.isForMainFrame()) {
                    dismissSplash();
                    String retry = "<!doctype html><html><head><meta charset='utf-8'>"
                            + "<meta name='viewport' content='width=device-width,initial-scale=1'>"
                            + "<style>body{font-family:sans-serif;display:grid;place-items:center;min-height:100vh;margin:0;background:#f4f6fb;color:#0f172a;text-align:center;padding:24px}"
                            + ".card{max-width:340px;background:#fff;padding:24px;border-radius:18px;box-shadow:0 8px 28px rgba(15,23,42,.08)}"
                            + "button{padding:12px 24px;border:0;border-radius:10px;background:" + THEME_COLOR + ";color:#fff;font-size:16px;font-weight:600;margin-top:14px;width:100%}</style>"
                            + "</head><body><div class='card'><h2>" + escapeHtml(APP_NAME) + "</h2><p>" + escapeHtml(OFFLINE_MESSAGE) + "</p>"
                            + "<button onclick=\\"location.href=" + escapeHtml(JSONObject.quote(START_URL)).replace("\\"", "&quot;") + "\\">Retry</button></div></body></html>";
                    view.loadDataWithBaseURL(null, retry, "text/html", "utf-8", null);
                }
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onProgressChanged(WebView view, int newProgress) {
                if (newProgress >= 85) dismissSplash();
                if (newProgress >= 100) {
                    progressBar.setVisibility(View.GONE);
                } else {
                    if (progressBar.getVisibility() != View.VISIBLE) progressBar.setVisibility(View.VISIBLE);
                    progressBar.setProgress(newProgress);
                }
            }

            @Override
            public boolean onCreateWindow(WebView view, boolean isDialog, boolean isUserGesture, Message resultMsg) {
                if (resultMsg == null) return false;
                WebView temp = new WebView(MainActivity.this);
                temp.setWebViewClient(new WebViewClient() {
                    @Override
                    public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest req) {
                        Uri u = req != null ? req.getUrl() : null;
                        if (u != null) {
                            String scheme = u.getScheme() != null ? u.getScheme().toLowerCase(Locale.US) : "";
                            String host = u.getHost() != null ? u.getHost().toLowerCase(Locale.US) : "";
                            if (OPEN_EXTERNAL && ("http".equals(scheme) || "https".equals(scheme)) && !isOwnOrAllowedHost(host)) {
                                openUriExternally(u);
                            } else if ("http".equals(scheme) || "https".equals(scheme)) {
                                webView.loadUrl(u.toString());
                            } else {
                                openUriExternally(u);
                            }
                        }
                        v.destroy();
                        return true;
                    }
                });
                WebView.WebViewTransport transport = (WebView.WebViewTransport) resultMsg.obj;
                transport.setWebView(temp);
                resultMsg.sendToTarget();
                return true;
            }

            @Override
            public void onPermissionRequest(PermissionRequest request) {
                runOnUiThread(() -> handleMediaPermission(request));
            }

            @Override
            public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback callback) {
                handleGeoPermission(origin, callback);
            }

            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = callback;
                try {
                    startActivityForResult(params.createIntent(), REQ_FILE);
                    return true;
                } catch (ActivityNotFoundException e) {
                    fileCallback = null;
                    return false;
                }
            }
        });

        webView.setDownloadListener(new DownloadListener() {
            @Override
            public void onDownloadStart(String url, String userAgent, String contentDisposition, String mimetype, long contentLength) {
                try {
                    if (url != null && (url.startsWith("http://") || url.startsWith("https://"))) {
                        DownloadManager dm = (DownloadManager) getSystemService(DOWNLOAD_SERVICE);
                        if (dm != null) {
                            DownloadManager.Request req = new DownloadManager.Request(Uri.parse(url));
                            if (mimetype != null) req.setMimeType(mimetype);
                            req.addRequestHeader("User-Agent", userAgent);
                            String fname = URLUtil.guessFileName(url, contentDisposition, mimetype);
                            req.setTitle(fname);
                            req.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
                            req.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, fname);
                            dm.enqueue(req);
                            Toast.makeText(MainActivity.this, "Downloading " + fname, Toast.LENGTH_SHORT).show();
                            return;
                        }
                    }
                    startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
                } catch (Exception e) {
                    openUriExternally(Uri.parse(url));
                }
            }
        });

        if (ASK_NOTIF && Build.VERSION.SDK_INT >= 33) {
            if (checkSelfPermission("android.permission.POST_NOTIFICATIONS") != PackageManager.PERMISSION_GRANTED) {
                requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, REQ_NOTIF);
            }
        }

        if (!ADMOB_APP_ID.isEmpty()) {
            initAdMobOptional();
        }
        if (!UPDATE_FEED_URL.isEmpty()) {
            fetchRemoteJsonFeed(UPDATE_FEED_URL);
        }
        if (!REMOTE_CONFIG_URL.isEmpty() && !REMOTE_CONFIG_URL.equals(UPDATE_FEED_URL)) {
            fetchRemoteJsonFeed(REMOTE_CONFIG_URL);
        }
        if (!OTA_BUNDLE_URL.isEmpty()) {
            syncOtaWebBundle();
        }

        String deepUrl = extractLaunchUrl(getIntent());
        if (APP_LOCK_BIO && !appUnlocked) {
            promptDeviceUnlock(savedInstanceState, deepUrl);
        } else if (savedInstanceState != null && deepUrl == null) {
            webView.restoreState(savedInstanceState);
        } else {
            webView.loadUrl(deepUrl != null ? deepUrl : effectiveInitialUrl);
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        String deepUrl = extractLaunchUrl(intent);
        if (deepUrl != null && webView != null && appUnlocked) {
            webView.loadUrl(deepUrl);
        }
    }

    private String resolveEffectiveStartUrl() {
        File otaIndex = new File(new File(getFilesDir(), "ota_www"), "index.html");
        if (otaIndex.isFile() && (START_URL.startsWith("file://") || START_URL.startsWith("https://appassets.ghb.local/"))) {
            return Uri.fromFile(otaIndex).toString();
        }
        return START_URL;
    }

    private String extractLaunchUrl(Intent intent) {
        if (intent == null || !Intent.ACTION_VIEW.equals(intent.getAction())) return null;
        Uri data = intent.getData();
        if (data == null) return null;
        String s = data.toString();
        return (s.startsWith("http://") || s.startsWith("https://")) ? s : null;
    }

    private static String baseDomain(String host) {
        if (host == null) return "";
        String h = host.toLowerCase(Locale.US);
        if (h.startsWith("www.")) h = h.substring(4);
        else if (h.startsWith("m.")) h = h.substring(2);
        else if (h.startsWith("mobile.")) h = h.substring(7);
        return h;
    }

    private boolean isOwnOrAllowedHost(String reqHost) {
        if (reqHost == null || reqHost.isEmpty()) return false;
        String req = reqHost.toLowerCase(Locale.US);
        if (VAULT_SEALED && "appassets.ghb.local".equals(req)) {
            return true;
        }
        String reqBase = baseDomain(req);
        if (!START_HOST.isEmpty()) {
            String startBase = baseDomain(START_HOST);
            if (req.equals(START_HOST) || req.endsWith("." + START_HOST) || reqBase.equals(startBase)) {
                return true;
            }
        }
        for (String rule : ALLOWED_DOMAINS) {
            if (rule == null || rule.isEmpty()) continue;
            if (rule.startsWith("*.")) {
                String root = rule.substring(2);
                if (req.equals(root) || req.endsWith("." + root)) return true;
            } else if (req.equals(rule) || req.endsWith("." + rule)) {
                return true;
            }
        }
        return false;
    }

    private void openUriExternally(Uri uri) {
        if (uri == null) return;
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, uri));
        } catch (ActivityNotFoundException ignored) { }
    }

    @SuppressWarnings("deprecation")
    private boolean isNetworkAvailable() {
        try {
            ConnectivityManager cm = (ConnectivityManager) getSystemService(CONNECTIVITY_SERVICE);
            if (cm == null) return true;
            if (Build.VERSION.SDK_INT >= 23) {
                Network nw = cm.getActiveNetwork();
                if (nw == null) return false;
                NetworkCapabilities caps = cm.getNetworkCapabilities(nw);
                return caps != null && (caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)
                        || caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR)
                        || caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET));
            }
            NetworkInfo info = cm.getActiveNetworkInfo();
            return info != null && info.isConnected();
        } catch (Exception e) {
            return true;
        }
    }

    private View buildSplashOverlay() {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER);
        try {
            box.setBackgroundColor(Color.parseColor(SPLASH_BG));
        } catch (Exception e) {
            box.setBackgroundColor(Color.parseColor("#2563eb"));
        }
        int pad = Math.round(24 * getResources().getDisplayMetrics().density);
        box.setPadding(pad, pad, pad, pad);

        ImageView logo = new ImageView(this);
        int iconRes = getApplicationInfo().icon;
        if (iconRes != 0) logo.setImageResource(iconRes);
        int iconSize = Math.round(88 * getResources().getDisplayMetrics().density);
        box.addView(logo, new LinearLayout.LayoutParams(iconSize, iconSize));

        TextView title = new TextView(this);
        title.setText(APP_NAME);
        title.setTextSize(20f);
        title.setTypeface(null, Typeface.BOLD);
        title.setGravity(Gravity.CENTER);
        title.setTextColor(isLightColor(SPLASH_BG) ? Color.parseColor("#0f172a") : Color.WHITE);
        LinearLayout.LayoutParams tp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        tp.topMargin = Math.round(14 * getResources().getDisplayMetrics().density);
        box.addView(title, tp);
        return box;
    }

    private void dismissSplash() {
        if (splashOverlay == null || splashOverlay.getVisibility() == View.GONE) return;
        splashOverlay.animate().alpha(0f).setDuration(220).withEndAction(() -> splashOverlay.setVisibility(View.GONE)).start();
    }

    private LinearLayout buildBottomNavBar() {
        float d = getResources().getDisplayMetrics().density;
        LinearLayout bar = new LinearLayout(this);
        bar.setOrientation(LinearLayout.HORIZONTAL);
        bar.setElevation(BOTTOM_NAV_FLOATING ? 12f * d : 8f);
        if (BOTTOM_NAV_FLOATING) {
            GradientDrawable pill = new GradientDrawable();
            pill.setColor(Color.parseColor("#ffffff"));
            pill.setCornerRadius(24f * d);
            pill.setStroke(Math.max(1, Math.round(d)), Color.parseColor("#e2e8f0"));
            bar.setBackground(pill);
            bar.setPadding(Math.round(8 * d), Math.round(4 * d), Math.round(8 * d), Math.round(4 * d));
        } else {
            bar.setBackgroundColor(Color.parseColor("#ffffff"));
        }

        int activeColor = parseSafeColor(THEME_COLOR, Color.BLUE);
        int mutedColor = Color.parseColor("#64748b");
        int iconSize = Math.round(20 * d);
        int padV = Math.round(8 * d);

        for (int i = 0; i < navItems.size(); i++) {
            final String[] item = navItems.get(i);
            LinearLayout tab = new LinearLayout(this);
            tab.setOrientation(LinearLayout.VERTICAL);
            tab.setGravity(Gravity.CENTER);
            tab.setPadding(Math.round(4 * d), padV, Math.round(4 * d), padV);

            ImageView iv = new ImageView(this);
            String iconKey = item.length > 2 ? item[2] : "home";
            int drw = getResources().getIdentifier("ic_nav_" + iconKey, "drawable", getPackageName());
            if (drw != 0) iv.setImageResource(drw);
            iv.setColorFilter(i == 0 ? activeColor : mutedColor);
            LinearLayout.LayoutParams ivLp = new LinearLayout.LayoutParams(iconSize, iconSize);
            ivLp.bottomMargin = Math.round(2 * d);
            tab.addView(iv, ivLp);

            TextView tv = new TextView(this);
            tv.setText(item[0]);
            tv.setGravity(Gravity.CENTER);
            tv.setMaxLines(1);
            tv.setEllipsize(TextUtils.TruncateAt.END);
            tv.setTextSize(11.5f);
            tv.setTypeface(null, Typeface.BOLD);
            tv.setTextColor(i == 0 ? activeColor : mutedColor);
            tab.addView(tv, new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT));

            final int idx = i;
            tab.setOnClickListener(v -> {
                String target = item[1];
                if (target != null && !target.isEmpty()) {
                    if (!target.contains("://") && START_URL.startsWith("http")) {
                        try {
                            URL base = new URL(START_URL);
                            target = new URL(base, target).toString();
                        } catch (Exception ignored) { }
                    }
                    highlightTabIndex(idx);
                    webView.loadUrl(target);
                }
            });
            navIconViews.add(iv);
            navLabelViews.add(tv);
            bar.addView(tab, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));
        }
        return bar;
    }

    private void highlightTabIndex(int activeIdx) {
        int active = parseSafeColor(THEME_COLOR, Color.BLUE);
        int muted = Color.parseColor("#64748b");
        for (int i = 0; i < navLabelViews.size(); i++) {
            int color = (i == activeIdx) ? active : muted;
            navLabelViews.get(i).setTextColor(color);
            if (i < navIconViews.size()) navIconViews.get(i).setColorFilter(color);
        }
    }

    private void updateActiveTabHighlight(String url) {
        if (url == null || navLabelViews.isEmpty()) return;
        for (int i = 0; i < navItems.size(); i++) {
            String target = navItems.get(i)[1];
            if (target != null && !target.isEmpty() && url.contains(target)) {
                highlightTabIndex(i);
                return;
            }
        }
    }

    private void promptDeviceUnlock(Bundle savedInstanceState, String deepUrl) {
        KeyguardManager km = (KeyguardManager) getSystemService(KEYGUARD_SERVICE);
        if (km == null || !km.isKeyguardSecure()) {
            appUnlocked = true;
            if (savedInstanceState != null && deepUrl == null) webView.restoreState(savedInstanceState);
            else webView.loadUrl(deepUrl != null ? deepUrl : resolveEffectiveStartUrl());
            return;
        }
        Intent intent = km.createConfirmDeviceCredentialIntent(APP_NAME, "Unlock to continue");
        if (intent != null) {
            try {
                startActivityForResult(intent, REQ_LOCK);
                return;
            } catch (Exception ignored) { }
        }
        appUnlocked = true;
        webView.loadUrl(deepUrl != null ? deepUrl : resolveEffectiveStartUrl());
    }

    private void initAdMobOptional() {
        try {
            Class<?> adsCls = Class.forName("com.google.android.gms.ads.MobileAds");
            Method initM = adsCls.getMethod("initialize", Context.class);
            initM.invoke(null, this);

            if (!ADMOB_BANNER_ID.isEmpty() && adBannerContainer != null) {
                Class<?> adViewCls = Class.forName("com.google.android.gms.ads.AdView");
                Class<?> adSizeCls = Class.forName("com.google.android.gms.ads.AdSize");
                Class<?> adReqCls = Class.forName("com.google.android.gms.ads.AdRequest");
                Class<?> adReqBuilderCls = Class.forName("com.google.android.gms.ads.AdRequest$Builder");
                View adView = (View) adViewCls.getConstructor(Context.class).newInstance(this);
                adViewCls.getMethod("setAdUnitId", String.class).invoke(adView, ADMOB_BANNER_ID);
                Object bannerSize = adSizeCls.getField("BANNER").get(null);
                adViewCls.getMethod("setAdSize", adSizeCls).invoke(adView, bannerSize);
                Object builder = adReqBuilderCls.getConstructor().newInstance();
                Object req = adReqBuilderCls.getMethod("build").invoke(builder);
                adBannerContainer.addView(adView, new FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
                adViewCls.getMethod("loadAd", adReqCls).invoke(adView, req);
            }
        } catch (Throwable ignored) { }
    }

    private void fetchRemoteJsonFeed(String feedUrl) {
        new Thread(() -> {
            HttpURLConnection conn = null;
            try {
                conn = (HttpURLConnection) new URL(feedUrl).openConnection();
                conn.setConnectTimeout(6000);
                conn.setReadTimeout(6000);
                conn.setRequestProperty("Accept", "application/json");
                if (conn.getResponseCode() != 200) return;
                BufferedReader br = new BufferedReader(new InputStreamReader(conn.getInputStream()));
                StringBuilder sb = new StringBuilder();
                String line;
                while ((line = br.readLine()) != null) sb.append(line);
                JSONObject json = new JSONObject(sb.toString());
                if (json.optBoolean("maintenanceMode", false)) {
                    String mMsg = json.optString("maintenanceMessage", APP_NAME + " is currently under maintenance.");
                    runOnUiThread(() -> {
                        if (isFinishing()) return;
                        new AlertDialog.Builder(MainActivity.this)
                                .setTitle(APP_NAME)
                                .setMessage(mMsg)
                                .setCancelable(false)
                                .setPositiveButton("Exit", (d, w) -> finish())
                                .show();
                    });
                    return;
                }
                int remoteCode = json.optInt("versionCode", 0);
                String dlUrl = json.optString("apkUrl", json.optString("html_url", ""));
                if (remoteCode > CURRENT_VERSION_CODE && !dlUrl.isEmpty()) {
                    runOnUiThread(() -> {
                        if (isFinishing()) return;
                        new AlertDialog.Builder(MainActivity.this)
                                .setTitle("Update Available")
                                .setMessage(APP_NAME + " has a newer version available.")
                                .setPositiveButton("Update", (d, w) -> openUriExternally(Uri.parse(dlUrl)))
                                .setNegativeButton("Later", null)
                                .show();
                    });
                    return;
                }
                String noticeMsg = json.optString("noticeMessage", "");
                if (!noticeMsg.isEmpty()) {
                    String noticeTitle = json.optString("noticeTitle", APP_NAME);
                    runOnUiThread(() -> {
                        if (isFinishing()) return;
                        new AlertDialog.Builder(MainActivity.this)
                                .setTitle(noticeTitle)
                                .setMessage(noticeMsg)
                                .setPositiveButton("OK", null)
                                .show();
                    });
                }
            } catch (Exception ignored) {
            } finally {
                if (conn != null) conn.disconnect();
            }
        }).start();
    }

    private void syncOtaWebBundle() {
        new Thread(() -> {
            HttpURLConnection conn = null;
            try {
                conn = (HttpURLConnection) new URL(OTA_BUNDLE_URL).openConnection();
                conn.setConnectTimeout(6000);
                conn.setReadTimeout(6000);
                conn.setRequestProperty("Accept", "application/json");
                if (conn.getResponseCode() != 200) return;
                BufferedReader br = new BufferedReader(new InputStreamReader(conn.getInputStream()));
                StringBuilder sb = new StringBuilder();
                String line;
                while ((line = br.readLine()) != null) sb.append(line);
                JSONObject json = new JSONObject(sb.toString());
                int remoteVer = json.optInt("version", 0);
                String zipUrl = json.optString("bundleUrl", "");
                if (remoteVer <= 0 || zipUrl.isEmpty()) return;
                SharedPreferences sp = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
                int currentOtaVer = sp.getInt("ota_ver", 0);
                if (remoteVer <= currentOtaVer) return;

                HttpURLConnection zc = (HttpURLConnection) new URL(zipUrl).openConnection();
                zc.setConnectTimeout(10000);
                zc.setReadTimeout(20000);
                if (zc.getResponseCode() != 200) {
                    zc.disconnect();
                    return;
                }
                File otaStage = new File(getFilesDir(), "ota_www_tmp");
                deleteRecursive(otaStage);
                otaStage.mkdirs();
                String stageCanon = otaStage.getCanonicalPath() + File.separator;
                try (ZipInputStream zis = new ZipInputStream(new BufferedInputStream(zc.getInputStream()))) {
                    ZipEntry entry;
                    byte[] buf = new byte[8192];
                    while ((entry = zis.getNextEntry()) != null) {
                        File target = new File(otaStage, entry.getName());
                        String targetCanon = target.getCanonicalPath();
                        if (!targetCanon.startsWith(stageCanon)) continue;
                        if (entry.isDirectory()) {
                            target.mkdirs();
                        } else {
                            File parent = target.getParentFile();
                            if (parent != null) parent.mkdirs();
                            try (FileOutputStream fos = new FileOutputStream(target)) {
                                int n;
                                while ((n = zis.read(buf)) > 0) fos.write(buf, 0, n);
                            }
                        }
                        zis.closeEntry();
                    }
                }
                zc.disconnect();
                File idx = new File(otaStage, "index.html");
                if (idx.isFile()) {
                    File finalDir = new File(getFilesDir(), "ota_www");
                    deleteRecursive(finalDir);
                    if (otaStage.renameTo(finalDir)) {
                        sp.edit().putInt("ota_ver", remoteVer).apply();
                        if (START_URL.startsWith("file://") || START_URL.startsWith("https://appassets.ghb.local/")) {
                            String otaUrl = Uri.fromFile(new File(finalDir, "index.html")).toString();
                            runOnUiThread(() -> {
                                if (!isFinishing() && webView != null) webView.loadUrl(otaUrl);
                            });
                        }
                    }
                } else {
                    deleteRecursive(otaStage);
                }
            } catch (Exception ignored) {
            } finally {
                if (conn != null) conn.disconnect();
            }
        }).start();
    }

    private static void deleteRecursive(File f) {
        if (f == null || !f.exists()) return;
        File[] children = f.listFiles();
        if (children != null) {
            for (File c : children) deleteRecursive(c);
        }
        f.delete();
    }

    private class GHBridge {
        @JavascriptInterface
        public boolean isNativeApp() {
            return true;
        }

        @JavascriptInterface
        public void toast(String msg) {
            runOnUiThread(() -> Toast.makeText(MainActivity.this, msg != null ? msg : "", Toast.LENGTH_SHORT).show());
        }

        @JavascriptInterface
        public void vibrate(int ms) {
            int dur = Math.max(10, Math.min(2000, ms));
            try {
                Vibrator v = (Vibrator) getSystemService(VIBRATOR_SERVICE);
                if (v == null) return;
                if (Build.VERSION.SDK_INT >= 26) v.vibrate(VibrationEffect.createOneShot(dur, VibrationEffect.DEFAULT_AMPLITUDE));
                else v.vibrate(dur);
            } catch (Exception ignored) { }
        }

        @JavascriptInterface
        public void share(String title, String text, String url) {
            runOnUiThread(() -> {
                Intent i = new Intent(Intent.ACTION_SEND);
                i.setType("text/plain");
                if (title != null && !title.isEmpty()) i.putExtra(Intent.EXTRA_SUBJECT, title);
                String body = (text != null ? text : "") + (url != null && !url.isEmpty() ? "\\n" + url : "");
                i.putExtra(Intent.EXTRA_TEXT, body.trim());
                try { startActivity(Intent.createChooser(i, title != null ? title : APP_NAME)); }
                catch (Exception ignored) { }
            });
        }

        @JavascriptInterface
        public void copy(String text) {
            runOnUiThread(() -> {
                ClipboardManager cm = (ClipboardManager) getSystemService(CLIPBOARD_SERVICE);
                if (cm != null && text != null) {
                    cm.setPrimaryClip(ClipData.newPlainText(APP_NAME, text));
                }
            });
        }

        @JavascriptInterface
        public void openExternal(String url) {
            if (url == null || url.trim().isEmpty()) return;
            runOnUiThread(() -> openUriExternally(Uri.parse(url.trim())));
        }

        @JavascriptInterface
        public void notify(String title, String body) {
            runOnUiThread(() -> {
                try {
                    NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
                    if (nm == null) return;
                    if (Build.VERSION.SDK_INT >= 26) {
                        NotificationChannel ch = new NotificationChannel(LOCAL_NOTIF_CHANNEL, "App Alerts", NotificationManager.IMPORTANCE_DEFAULT);
                        nm.createNotificationChannel(ch);
                    }
                    Notification.Builder b = Build.VERSION.SDK_INT >= 26
                            ? new Notification.Builder(MainActivity.this, LOCAL_NOTIF_CHANNEL)
                            : new Notification.Builder(MainActivity.this);
                    b.setContentTitle(title != null && !title.isEmpty() ? title : APP_NAME)
                            .setContentText(body != null ? body : "")
                            .setSmallIcon(android.R.drawable.ic_dialog_info)
                            .setAutoCancel(true);
                    nm.notify((int) (System.currentTimeMillis() & 0xfffffff), b.build());
                } catch (Exception ignored) { }
            });
        }

        @JavascriptInterface
        public int batteryLevel() {
            try {
                BatteryManager bm = (BatteryManager) getSystemService(BATTERY_SERVICE);
                return bm != null ? bm.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY) : -1;
            } catch (Exception e) {
                return -1;
            }
        }

        @JavascriptInterface
        public boolean isOnline() {
            return isNetworkAvailable();
        }

        @JavascriptInterface
        public void setStatusBarColor(String hex) {
            if (hex == null) return;
            runOnUiThread(() -> applyWindowStyle(hex));
        }

        @JavascriptInterface
        public boolean torch(boolean on) {
            try {
                if (Build.VERSION.SDK_INT < 23) return false;
                CameraManager cam = (CameraManager) getSystemService(CAMERA_SERVICE);
                if (cam == null) return false;
                String[] ids = cam.getCameraIdList();
                if (ids.length == 0) return false;
                cam.setTorchMode(ids[0], on);
                return true;
            } catch (Throwable e) {
                return false;
            }
        }

        @JavascriptInterface
        public String deviceInfo() {
            try {
                JSONObject o = new JSONObject();
                o.put("appName", APP_NAME);
                o.put("packageName", getPackageName());
                o.put("versionCode", CURRENT_VERSION_CODE);
                o.put("sdk", Build.VERSION.SDK_INT);
                o.put("model", Build.MODEL);
                o.put("online", isNetworkAvailable());
                return o.toString();
            } catch (Exception e) {
                return "{}";
            }
        }
    }

    private static boolean isLightColor(String hex) {
        try {
            int color = Color.parseColor(hex);
            double lum = (0.299 * Color.red(color) + 0.587 * Color.green(color) + 0.114 * Color.blue(color)) / 255.0;
            return lum > 0.65;
        } catch (Exception e) {
            return false;
        }
    }

    private static int parseSafeColor(String hex, int fallback) {
        try { return Color.parseColor(hex); } catch (Exception e) { return fallback; }
    }

    private static String escapeHtml(String s) {
        if (s == null) return "";
        return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;");
    }

    @SuppressWarnings("deprecation")
    private void applyWindowStyle(String hexColor) {
        try {
            int color = Color.parseColor(hexColor);
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
            getWindow().setStatusBarColor(color);
            boolean lightBg = isLightColor(hexColor);
            if (Build.VERSION.SDK_INT >= 30) {
                WindowInsetsController wc = getWindow().getInsetsController();
                if (wc != null) {
                    wc.setSystemBarsAppearance(
                            lightBg ? WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS : 0,
                            WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS);
                    if (FULLSCREEN) wc.hide(WindowInsets.Type.statusBars());
                }
            } else if (Build.VERSION.SDK_INT >= 23) {
                View decor = getWindow().getDecorView();
                int flags = decor.getSystemUiVisibility();
                if (lightBg) flags |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
                else flags &= ~View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
                decor.setSystemUiVisibility(flags);
            }
        } catch (Exception ignored) { }
        if (FULLSCREEN && Build.VERSION.SDK_INT < 30) {
            getWindow().setFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN, WindowManager.LayoutParams.FLAG_FULLSCREEN);
        }
    }

    private boolean hasPerm(String perm) {
        if (Build.VERSION.SDK_INT < 23) return true;
        return checkSelfPermission(perm) == PackageManager.PERMISSION_GRANTED;
    }

    private void handleMediaPermission(PermissionRequest request) {
        if (Build.VERSION.SDK_INT < 23) {
            request.grant(request.getResources());
            return;
        }
        List<String> needed = new ArrayList<>();
        for (String r : request.getResources()) {
            if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(r) && !hasPerm(Manifest.permission.CAMERA)) {
                needed.add(Manifest.permission.CAMERA);
            } else if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(r) && !hasPerm(Manifest.permission.RECORD_AUDIO)) {
                needed.add(Manifest.permission.RECORD_AUDIO);
            }
        }
        if (needed.isEmpty()) {
            request.grant(request.getResources());
            return;
        }
        if (pendingMediaRequest != null) pendingMediaRequest.deny();
        pendingMediaRequest = request;
        requestPermissions(needed.toArray(new String[0]), REQ_MEDIA);
    }

    private void handleGeoPermission(String origin, GeolocationPermissions.Callback callback) {
        if (hasPerm(Manifest.permission.ACCESS_FINE_LOCATION) || hasPerm(Manifest.permission.ACCESS_COARSE_LOCATION)) {
            callback.invoke(origin, true, false);
            return;
        }
        pendingGeoOrigin = origin;
        pendingGeoCallback = callback;
        if (Build.VERSION.SDK_INT >= 23) {
            requestPermissions(new String[]{Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION}, REQ_GEO);
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQ_MEDIA && pendingMediaRequest != null) {
            boolean ok = grantResults.length > 0;
            for (int g : grantResults) {
                if (g != PackageManager.PERMISSION_GRANTED) { ok = false; break; }
            }
            if (ok) pendingMediaRequest.grant(pendingMediaRequest.getResources());
            else pendingMediaRequest.deny();
            pendingMediaRequest = null;
        } else if (requestCode == REQ_GEO && pendingGeoCallback != null) {
            boolean ok = false;
            for (int g : grantResults) {
                if (g == PackageManager.PERMISSION_GRANTED) { ok = true; break; }
            }
            pendingGeoCallback.invoke(pendingGeoOrigin, ok, false);
            pendingGeoOrigin = null;
            pendingGeoCallback = null;
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQ_FILE && fileCallback != null) {
            fileCallback.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(resultCode, data));
            fileCallback = null;
        } else if (requestCode == REQ_LOCK) {
            if (resultCode == RESULT_OK) {
                appUnlocked = true;
                String deepUrl = extractLaunchUrl(getIntent());
                webView.loadUrl(deepUrl != null ? deepUrl : resolveEffectiveStartUrl());
            } else {
                finish();
            }
        }
    }

    private void handleBackAction() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else if (EXIT_CONFIRM) {
            new AlertDialog.Builder(this)
                    .setTitle(APP_NAME)
                    .setMessage("Do you want to exit the app?")
                    .setPositiveButton("Exit", (d, w) -> finish())
                    .setNegativeButton("Stay", null)
                    .show();
        } else {
            finish();
        }
    }

    @SuppressWarnings("deprecation")
    @Override
    public void onBackPressed() {
        handleBackAction();
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        if (webView != null) webView.saveState(outState);
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) webView.onResume();
    }

    @Override
    protected void onPause() {
        if (webView != null) webView.onPause();
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        if (webView != null) webView.destroy();
        super.onDestroy();
    }
}
`);

  if (spec.icon) {
    for (const d of DENSITIES) {
      put(`app/src/main/res/mipmap-${d}/ic_launcher.png`, spec.icon);
    }
  }

  if (webFiles && webFiles.size > 0) {
    for (const [relPath, bytes] of webFiles.entries()) {
      const clean = String(relPath || '').replace(/^\/+/, '');
      if (!clean) continue;
      put(`app/src/main/assets/www/${clean}`, bytes);
    }
  }

  if (encryptAssets) {
    put(`app/src/main/java/${pkgPath}/GHVault.java`, buildGHVaultJava(pkg, vaultKey, pathSalt, sealedStringTable));
    put('GHBuilderSeal.java', buildGHBuilderSealJava());
    put('ghbuilder-vault-seal.json', JSON.stringify({
      key: bytesToBase64(vaultKey),
      salt: bytesToHex(pathSalt),
    }));
  }

  return files;
}

/**
 * Seals all files under app/src/main/assets/www/ into app/src/main/assets/v/<sha256>.bin
 * using WebCrypto AES-256-GCM (for browser .zip exports and direct sealing).
 * @param {Map<string, Uint8Array>} filesMap
 * @returns {Promise<Map<string, Uint8Array>>}
 */
export async function sealProjectAssets(filesMap) {
  const sealRaw = filesMap.get('ghbuilder-vault-seal.json');
  if (!sealRaw) return filesMap;
  const { key: keyB64, salt: saltHex } = JSON.parse(new TextDecoder().decode(sealRaw));
  const keyBytes = base64ToRawBytes(keyB64);
  const cryptoKey = await globalThis.crypto.subtle.importKey('raw', keyBytes, { name: 'AES-GCM' }, false, ['encrypt']);

  const prefix = 'app/src/main/assets/www/';
  const next = new Map();
  for (const [path, bytes] of filesMap.entries()) {
    if (path === 'GHBuilderSeal.java' || path === 'ghbuilder-vault-seal.json') continue;
    if (path.startsWith(prefix)) {
      const rel = path.slice(prefix.length);
      if (!rel) continue;
      const plain = bytes instanceof Uint8Array ? bytes : ENC.encode(String(bytes ?? ''));
      const iv = randomVaultBytes(12);
      const cipherBuf = await globalThis.crypto.subtle.encrypt({ name: 'AES-GCM', iv }, cryptoKey, plain);
      const enc = new Uint8Array(cipherBuf);
      const out = new Uint8Array(12 + enc.length);
      out.set(iv, 0);
      out.set(enc, 12);
      const nameHash = bytesToHex(sha256Bytes(ENC.encode(`${saltHex}:${rel}`)));
      next.set(`app/src/main/assets/v/${nameHash}.bin`, out);
      continue;
    }
    next.set(path, bytes);
  }
  return next;
}


