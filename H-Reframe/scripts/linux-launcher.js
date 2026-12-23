'use strict';
// electron-builder afterPack hook, Linux only.
//
// Ubuntu 23.10 and later block the user namespaces that Chromium's sandbox needs
// (kernel.apparmor_restrict_unprivileged_userns=1), and an AppImage cannot carry a
// setuid chrome-sandbox. Opened with a double-click on a fresh Ubuntu 24.04, the
// app stopped at once with "GPU process isn't usable. Goodbye."
// So the program file becomes a small launcher: from an AppImage on such a system
// it starts the app with --no-sandbox, everywhere else exactly as before.
const fs = require('node:fs');
const path = require('node:path');

function launcher(bin) {
  return `#!/bin/sh
# Starts ${bin}. Written by scripts/linux-launcher.js: see there why.
here="$(dirname "$(readlink -f "$0")")"
if [ -n "$APPIMAGE" ]; then
  case " $* " in
    *" --no-sandbox "*) ;;
    *)
      if [ "$(cat /proc/sys/kernel/apparmor_restrict_unprivileged_userns 2>/dev/null)" = 1 ] || ! unshare -Ur true 2>/dev/null; then
        exec "$here/${bin}" --no-sandbox "$@"
      fi
      ;;
  esac
fi
exec "$here/${bin}" "$@"
`;
}

exports.default = async function linuxLauncher(context) {
  if (context.electronPlatformName !== 'linux') return;
  const name = context.packager.executableName;
  const exe = path.join(context.appOutDir, name);
  const bin = `${name}.bin`;
  fs.renameSync(exe, path.join(context.appOutDir, bin));
  fs.writeFileSync(exe, launcher(bin), { mode: 0o755 });
};
