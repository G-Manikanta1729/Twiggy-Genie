import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const SCAN_DIRS = [
  path.join(ROOT, "test-results"),
  path.join(ROOT, "playwright-report"),
];

const PATTERNS = [
  { name: "bearer_token", re: /Bearer\s+(?!\[REDACTED\])[A-Za-z0-9\-._~+/=]{20,}/i },
  { name: "raw_jwt", re: /eyJ[A-Za-z0-9\-_]{10,}\.[A-Za-z0-9\-_]{10,}\.[A-Za-z0-9\-_]{10,}/ },
  { name: "groq_key", re: /\bgsk_[A-Za-z0-9]{20,}\b/ },
  { name: "gemini_key", re: /\bAIza[0-9A-Za-z_-]{20,}\b/ },
  { name: "openrouter_key", re: /\bsk-or-[0-9A-Za-z-]{20,}\b/ },
  { name: "session_cookie_value", re: /twiggy_session=(?!\[REDACTED\])[A-Za-z0-9\-._~+/=]{16,}/i },
];

const findings = [];

function scanString(fileLabel, content) {
  for (const p of PATTERNS) {
    if (p.re.test(content)) {
      findings.push({ file: fileLabel, pattern: p.name });
    }
  }
}

function scanJsonExcludingBinaryBody(fileLabel, raw) {
  const data = JSON.parse(raw);
  const walk = (node) => {
    if (typeof node === "string") {
      scanString(fileLabel, node);
      return;
    }
    if (Array.isArray(node)) {
      for (const item of node) walk(item);
      return;
    }
    if (node && typeof node === "object") {
      for (const [k, v] of Object.entries(node)) {
        // Skip base64-encoded PNG screenshot bodies in Playwright JSON summary
        if (k === "body" && typeof v === "string" && v.length > 500) continue;
        walk(v);
      }
    }
  };
  walk(data);
}

function scanZip(zipPath) {
  try {
    const out = execFileSync(
      "powershell.exe",
      [
        "-NoProfile",
        "-Command",
        `Add-Type -AssemblyName System.IO.Compression.FileSystem; $z=[IO.Compression.ZipFile]::OpenRead('${zipPath.replace(/'/g, "''")}'); try { foreach ($e in $z.Entries) { if ($e.Length -gt 0 -and $e.Name -match '\\.(json|network|trace|txt|html|log)$') { $sr=New-Object IO.StreamReader($e.Open()); $t=$sr.ReadToEnd(); $sr.Close(); if ($t -match 'Bearer\\s+[A-Za-z0-9\\-._~+/=]{20,}|eyJ[A-Za-z0-9\\-_]{10,}\\.[A-Za-z0-9\\-_]{10,}\\.[A-Za-z0-9\\-_]{10,}|gsk_[A-Za-z0-9]{20,}|AIza[0-9A-Za-z_-]{20,}|sk-or-[0-9A-Za-z-]{20,}|twiggy_session=[A-Za-z0-9\\-._~+/=]{16,}') { Write-Output ($e.FullName) } } } } finally { $z.Dispose() }`,
      ],
      { encoding: "utf8" },
    ).trim();
    if (out) {
      for (const entry of out.split(/\r?\n/).filter(Boolean)) {
        findings.push({ file: `${zipPath}!${entry}`, pattern: "zip_sensitive_entry" });
      }
    }
  } catch (err) {
    console.warn(`[SCAN] Could not inspect zip ${zipPath}:`, err instanceof Error ? err.message : String(err));
  }
}

let filesScanned = 0;

function walkDir(dir) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkDir(full);
      continue;
    }
    const ext = path.extname(entry.name).toLowerCase();
    if (ext === ".zip") {
      filesScanned += 1;
      scanZip(full);
    } else if (ext === ".json") {
      filesScanned += 1;
      const raw = fs.readFileSync(full, "utf8");
      try {
        scanJsonExcludingBinaryBody(full, raw);
      } catch {
        scanString(full, raw);
      }
    } else if (ext === ".txt" || ext === ".log" || ext === ".html") {
      filesScanned += 1;
      const raw = fs.readFileSync(full, "utf8");
      const stripped = raw.replace(/data:image\/[a-z]+;base64,[A-Za-z0-9+/=]+/gi, "");
      scanString(full, stripped);
    }
  }
}

for (const d of SCAN_DIRS) {
  walkDir(d);
}

console.log(
  JSON.stringify(
    {
      filesScanned,
      findingsCount: findings.length,
      findings,
    },
    null,
    2,
  ),
);

if (findings.length > 0) {
  process.exit(1);
}
