#!/usr/bin/env node
// Installs the freshly built AlphaMarkets (Windows) into a per-version folder and points the desktop shortcut there.
// - Copies alphamarkets.exe to %LOCALAPPDATA%\AlphaMarkets\versiones\<version>\ (if that version is open, to a folder
//   next to it with a time stamp).
// - Creates or updates the "AlphaMarkets <version>" desktop shortcut, and any AlphaMarkets shortcut pinned to the taskbar.
// Deletes nothing: earlier versions stay in their folders. Your panel lives apart (state.json in
// %LOCALAPPDATA%\uy.alphamarkets.app), so every version opens with it.
//
// Usage: node scripts/install.mjs [--desde <build folder>]   (default src-tauri/target/release)
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const arg = (name) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const from = path.resolve(arg("--desde") ?? path.join(repo, "src-tauri", "target", "release"));
const version = JSON.parse(fs.readFileSync(path.join(repo, "src-tauri", "tauri.conf.json"), "utf8")).version;
const EXE = "alphamarkets.exe";

if (process.platform !== "win32") {
  console.error("Este instalador es para Windows.");
  process.exit(1);
}
if (!fs.existsSync(path.join(from, EXE))) {
  console.error(`Falta ${EXE} en ${from}. ¿Se compiló? (npx tauri build --no-bundle)`);
  process.exit(1);
}

const base = path.join(process.env.LOCALAPPDATA ?? path.join(process.env.USERPROFILE, "AppData", "Local"), "AlphaMarkets", "versiones");
function install() {
  const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "");
  for (const dir of [path.join(base, version), path.join(base, `${version}-${stamp}`)]) {
    try {
      fs.mkdirSync(dir, { recursive: true });
      fs.copyFileSync(path.join(from, EXE), path.join(dir, EXE));
      return dir;
    } catch (e) {
      if (e.code !== "EBUSY" && e.code !== "EPERM") throw e;
      console.log(`${dir} está en uso (esa versión está abierta): se instala al lado.`);
    }
  }
  throw new Error("No se pudo copiar la versión nueva.");
}
const dir = install();
const exe = path.join(dir, EXE);

// Shortcuts through inline PowerShell (WScript.Shell): works even where .ps1 files are blocked.
const ps = (script) => execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], { encoding: "utf8" }).trim();
const q = (s) => `'${s.replace(/'/g, "''")}'`;
const point = (file) =>
  ps(
    [
      `$sh = New-Object -ComObject WScript.Shell`,
      `$l = $sh.CreateShortcut(${q(file)})`,
      `$antes = $l.TargetPath`,
      `$l.TargetPath = ${q(exe)}`,
      `$l.IconLocation = ${q(`${exe},0`)}`,
      `$l.Description = ${q(`AlphaMarkets ${version}`)}`,
      `if (-not $l.WorkingDirectory) { $l.WorkingDirectory = $env:USERPROFILE }`,
      `$l.Save()`,
      `$antes`,
    ].join("; "),
  );
const targetOf = (file) => ps(`(New-Object -ComObject WScript.Shell).CreateShortcut(${q(file)}).TargetPath`);

const desktop = ps("[Environment]::GetFolderPath('Desktop')");
const name = `AlphaMarkets ${version}.lnk`;
const ours = fs
  .readdirSync(desktop)
  .filter((f) => /^AlphaMarkets.*\.lnk$/i.test(f))
  .filter((f) => /alphamarkets\.exe$/i.test(targetOf(path.join(desktop, f))));
const main = ours.find((f) => f.toLowerCase() === name.toLowerCase()) ?? ours[0] ?? name;
const before = point(path.join(desktop, main));
if (main !== name) fs.renameSync(path.join(desktop, main), path.join(desktop, name));
console.log(`Escritorio: ${name}${main !== name ? ` (antes "${main}")` : ""}\n  antes: ${before || "(nuevo)"}\n  ahora: ${exe}`);

const taskbar = path.join(process.env.APPDATA ?? "", "Microsoft", "Internet Explorer", "Quick Launch", "User Pinned", "TaskBar");
if (fs.existsSync(taskbar)) {
  for (const f of fs.readdirSync(taskbar).filter((f) => /^AlphaMarkets.*\.lnk$/i.test(f))) {
    if (!/alphamarkets\.exe$/i.test(targetOf(path.join(taskbar, f)))) continue;
    point(path.join(taskbar, f));
    console.log(`Barra de tareas: ${f} → ${exe}`);
  }
}
console.log(`\nAlphaMarkets ${version} instalada en ${dir}.`);
