import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const androidRoot = path.join(root, 'android');
const srcNativeDir = path.join(root, 'native', 'android');

if (!fs.existsSync(androidRoot)) {
  console.error('Error: android/ directory does not exist. Run "npx cap add android" first.');
  process.exit(1);
}

const packagePath = path.join(androidRoot, 'app', 'src', 'main', 'java', 'com', 'pedro', 'dungeontable');
fs.mkdirSync(packagePath, { recursive: true });

for (const fileName of ['DungeonLanSocketPlugin.java', 'MainActivity.java']) {
  const from = path.join(srcNativeDir, fileName);
  const to = path.join(packagePath, fileName);
  if (!fs.existsSync(from)) {
    console.error(`Error: missing native template file ${from}`);
    process.exit(1);
  }
  fs.copyFileSync(from, to);
  console.log(`Copied ${fileName} -> ${path.relative(root, to)}`);
}

// Ensure required network permissions exist in AndroidManifest.xml without overwriting Capacitor entries
const manifestPath = path.join(androidRoot, 'app', 'src', 'main', 'AndroidManifest.xml');
if (!fs.existsSync(manifestPath)) {
  console.error(`Error: AndroidManifest.xml not found at ${manifestPath}`);
  process.exit(1);
}

let manifest = fs.readFileSync(manifestPath, 'utf8');
const permissions = [
  'android.permission.INTERNET',
  'android.permission.ACCESS_WIFI_STATE',
  'android.permission.ACCESS_NETWORK_STATE',
];

let injectedCount = 0;
for (const perm of permissions) {
  const marker = `android:name="${perm}"`;
  if (!manifest.includes(marker)) {
    const tag = `    <uses-permission android:name="${perm}" />\n`;
    if (manifest.includes('</manifest>')) {
      manifest = manifest.replace('</manifest>', `${tag}</manifest>`);
      injectedCount++;
    }
  }
}

if (injectedCount > 0) {
  fs.writeFileSync(manifestPath, manifest, 'utf8');
  console.log(`Injected ${injectedCount} LAN permissions into AndroidManifest.xml`);
} else {
  console.log('AndroidManifest.xml already contains all required LAN permissions.');
}
