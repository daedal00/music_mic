// electron-builder afterPack hook: castlabs EVS VMP signing so Widevine works in a
// packaged build. Runs before Apple code signing, as macOS requires. Opt in with VMP_SIGN=1.
const { execFileSync } = require('node:child_process');

exports.default = async function vmpSign({ appOutDir, electronPlatformName }) {
  if (electronPlatformName !== 'darwin') return;
  if (process.env.VMP_SIGN !== '1') {
    console.log('  • VMP signing skipped (set VMP_SIGN=1 to sign; Widevine will not play in this build)');
    return;
  }
  const evs = (...args) => execFileSync('python3', ['-m', 'castlabs_evs.vmp', ...args], { stdio: 'inherit' });
  evs('sign-pkg', appOutDir);
  evs('verify-pkg', appOutDir);
};
