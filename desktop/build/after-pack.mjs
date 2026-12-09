import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function toWinNumericVersion(semver) {
  const m = /^(\d+)\.(\d+)\.(\d+)/.exec(String(semver || ''));
  return m ? `${m[1]}.${m[2]}.${m[3]}.0` : '0.1.0.0';
}

export default async function afterPack(context) {
  const platform = context.electronPlatformName;
  const productFilename = context.packager.appInfo.productFilename;
  const version = context.packager.appInfo.version;

  if (platform === 'win32') {
    if (!process.env.CSC_LINK) {
      const { default: rcedit } = await import('rcedit');
      const exePath = path.join(context.appOutDir, `${productFilename}.exe`);
      const winVer = toWinNumericVersion(version);
      await rcedit(exePath, {
        icon: path.join(__dirname, 'icon.ico'),
        'version-string': {
          ProductName: 'FuckPilot',
          FileDescription: 'FuckPilot Desktop',
          CompanyName: 'FuckPilot',
        },
        'file-version': winVer,
        'product-version': winVer,
      });
    }
    return;
  }

  if (platform === 'darwin' || platform === 'linux') {
    const runtimeNode =
      platform === 'darwin'
        ? path.join(context.appOutDir, `${productFilename}.app`, 'Contents', 'Resources', 'runtime', 'node')
        : path.join(context.appOutDir, 'resources', 'runtime', 'node');
    if (fs.existsSync(runtimeNode)) {
      fs.chmodSync(runtimeNode, 0o755);
    }
  }
}
