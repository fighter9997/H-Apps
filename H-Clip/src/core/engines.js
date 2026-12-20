'use strict';

// Finds the speech (whisper-cli) and language model (llama-server) programs.
// Installed apps carry them in resources/engines; a source checkout keeps them
// in H-Clip/engines/<platform>-<arch> (built by CI or tools/build-engines).

const fs = require('node:fs');
const path = require('node:path');

const EXE = process.platform === 'win32' ? '.exe' : '';

function candidates() {
  const dirs = [];
  if (process.env.H_CLIP_ENGINES) dirs.push(process.env.H_CLIP_ENGINES);
  if (process.resourcesPath) dirs.push(path.join(process.resourcesPath, 'engines'));
  dirs.push(path.join(__dirname, '..', '..', 'engines', `${process.platform}-${process.arch}`));
  return dirs;
}

// whisper.cpp and llama.cpp each bring their own ggml libraries, so each
// program sits in its own folder with them: engines/whisper, engines/llama.
function find(sub, name, envVar) {
  if (envVar && process.env[envVar] && fs.existsSync(process.env[envVar])) return process.env[envVar];
  for (const d of candidates()) {
    const p = path.join(d, sub, name + EXE);
    if (fs.existsSync(p)) return p;
  }
  return null;
}

const whisperPath = () => find('whisper', 'whisper-cli', 'H_CLIP_WHISPER');
const llamaPath = () => find('llama', 'llama-server', 'H_CLIP_LLAMA');

module.exports = { whisperPath, llamaPath, candidates };
