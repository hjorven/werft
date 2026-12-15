// Nach dem Bau: Groessen pruefen (03-design 7.9).
import { readdirSync, statSync, readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { join } from 'node:path';
const dir = 'dist/assets';
let js = 0, all = 0;
for (const f of readdirSync(dir)) {
  const gz = gzipSync(readFileSync(join(dir, f))).length;
  all += gz;
  if (f.endsWith('.js')) js += gz;
}
for (const f of readdirSync('dist/fonts')) if (f.endsWith('.woff2')) all += statSync(join('dist/fonts', f)).size;
console.log(`JS gzip ${(js / 1024).toFixed(1)} KB (Grenze 260), erster Aufruf ca. ${(all / 1024).toFixed(1)} KB (Grenze 480)`);
if (js > 260 * 1024) { console.error('JS zu gross'); process.exit(1); }
