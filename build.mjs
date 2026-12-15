// Cloudflare Pages 静态资源白名单。Functions 由 Pages 单独处理。
import { copyFile, mkdir } from 'node:fs/promises';

const dist = new URL('./dist/', import.meta.url);
const files = ['index.html', 'styles.css', 'src.js', 'billing.js', 'platform.js', 'qrcode.js',
  'QRCODE-LICENSE.txt', '_headers', '_redirects'];
await mkdir(dist, { recursive: true });
for (const file of files) {
  await copyFile(new URL(file, import.meta.url), new URL(file, dist));
}
