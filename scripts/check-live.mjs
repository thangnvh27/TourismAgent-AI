import { readFile } from 'node:fs/promises';
import { parseEnv } from './env.mjs';

const local = parseEnv(await readFile(new URL('../.env', import.meta.url), 'utf8').catch(error => {
  if (error.code === 'ENOENT') return '';
  throw error;
}));
const config = { ...local, ...process.env };
const probes = [
  ['N8N_TRIP_URL', 'INVALID_INPUT'],
  ['N8N_GUIDE_URL', 'INVALID_GUIDE_INPUT'],
];
const headers = { 'Content-Type': 'application/json' };
if (config.N8N_WEBHOOK_SECRET) headers['X-Tourism-Key'] = config.N8N_WEBHOOK_SECRET;

for (const [key, expectedCode] of probes) {
  try {
    const url = new URL(config[key] || '');
    if (!['http:', 'https:'].includes(url.protocol)) throw new Error('URL phải dùng HTTP hoặc HTTPS.');
    if (url.pathname.includes('/webhook-test/')) {
      console.warn(key + ' đang dùng Test URL. Để ứng dụng gọi thường xuyên, dùng Production URL.');
    }
    const response = await fetch(url, {
      method: 'POST',
      headers,
      body: '{}',
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
    });
    const data = await response.json().catch(() => ({}));
    if (response.status === 400 && data.code === expectedCode) {
      console.log(key + ' đã đăng ký và từ chối dữ liệu trống như dự kiến.');
    } else {
      console.error(key + ' trả HTTP ' + response.status + '. Kiểm tra URL, Header Auth và trạng thái Publish.');
      process.exitCode = 1;
    }
  } catch {
    console.error(key + ' không phản hồi. Kiểm tra cấu hình địa chỉ và dịch vụ n8n.');
    process.exitCode = 1;
  }
}
