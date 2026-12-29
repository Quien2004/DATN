import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';

// Never send test credentials through a build pointing at another server.
const manifest = new URL('../.next/routes-manifest.json', import.meta.url);
const {rewrites} = JSON.parse(await readFile(manifest, 'utf8'));
const routes = [...rewrites.beforeFiles, ...rewrites.afterFiles, ...rewrites.fallback];
assert.deepEqual(routes.map(({source, destination}) => [source, destination]), [
  ['/api/v1/admin/:path*', 'http://127.0.0.1:8100/api/v1/admin/:path*'],
  ['/api/v1/:path*', 'http://127.0.0.1:8100/api/v1/:path*'],
], 'Cần build Web với API cục bộ ở 127.0.0.1:8100 trước khi chạy kiểm thử quản trị.');
