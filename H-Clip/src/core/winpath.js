'use strict';

// whisper.cpp and llama.cpp read their command line in the Windows code page, so a
// path with letters outside it (an Arabic user name: C:\Users\حسين\AppData\...) reaches
// them as question marks, the file is "not found" and the engine prints its usage.
// On Windows they are started in a working folder that holds every file they need, and
// get paths relative to it: those hold only names the app made, which are plain ASCII.

const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ASCII = /^[\x20-\x7e]*$/;

function commonDir(files, P) {
  const parts = files.map((f) => P.resolve(f).split(P.sep));
  const first = parts[0];
  let n = 0;
  while (n < first.length - 1 && parts.every((p) => p.length > n + 1 && p[n].toLowerCase() === first[n].toLowerCase())) n++;
  return n === 0 ? null : first.slice(0, n).join(P.sep) + (n === 1 ? P.sep : '');
}

// The old 8.3 name of an existing file (C:\Users\9C1F~1\...), where the disk keeps them.
function shortName(file) {
  try {
    const out = execFileSync('cmd.exe', ['/d', '/c', `for %A in ("${file}") do @echo %~sA`], { windowsHide: true, encoding: 'utf8' });
    return out.trim().split(/\r?\n/).pop();
  } catch {
    return null;
  }
}

// files: every path the engine gets. Returns { cwd, arg(file) } for spawning it.
function engineFiles(files, { platform = process.platform, short = shortName } = {}) {
  const P = platform === 'win32' ? path.win32 : path;
  if (platform !== 'win32' || files.every((f) => ASCII.test(f))) return { cwd: undefined, arg: (f) => f };
  const cwd = commonDir(files, P);
  const arg = (f) => {
    if (ASCII.test(f)) return f;
    const rel = cwd ? P.relative(cwd, f) : f;
    if (ASCII.test(rel) && !P.isAbsolute(rel)) return rel;
    const s = short(f);
    if (s && ASCII.test(s)) return s;
    throw Object.assign(new Error(`This folder name can't be read by the speech engine: ${f}`), { code: 'NON_ASCII_PATH' });
  };
  return { cwd: cwd || undefined, arg };
}

module.exports = { engineFiles, commonDir };
