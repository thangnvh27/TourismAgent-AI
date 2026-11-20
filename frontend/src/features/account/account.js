import { requestJSON } from '../../shared/http/request.js';

let configRequest;
let initial;
let user = null;
let accountVersion = 0;
const listeners = new Set();

function setUser(next) {
  user = next;
  accountVersion++;
  for (const listener of listeners) listener(next);
}

export function onAccountChange(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function currentUser() {
  return user;
}

function apiError(data, status, fallback) {
  return Object.assign(new Error(data.error || fallback), { code: data.code, status, state: data.state });
}

export function accountConfig() {
  configRequest ??= requestJSON('/api/config').then(({ response, data }) => {
    if (!response.ok) throw apiError(data, response.status, 'Không đọc được cấu hình server.');
    if (!data.backendReady) configRequest = undefined;
    return data;
  }).catch(error => {
    configRequest = undefined;
    throw error;
  });
  return configRequest;
}

async function authRequest(action, payload) {
  const options = payload === undefined ? {} : {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  };
  const { response, data } = await requestJSON('/api/auth/' + action, options).catch(error => {
    if (['BACKEND_TIMEOUT', 'BACKEND_UNREACHABLE'].includes(error.code)) {
      error.message = 'Không kết nối được máy chủ để xác nhận phiên đăng nhập. Thử lại sau.';
    }
    throw error;
  });
  if (!response.ok) throw apiError(data, response.status, 'Không hoàn tất được thao tác tài khoản.');
  return data;
}

export function initAccount() {
  const version = accountVersion;
  initial ??= authRequest('session').then(data => {
    if (version === accountVersion) setUser(data.user);
    return user;
  }).catch(error => {
    initial = undefined;
    throw error;
  });
  return initial;
}

export async function signInEmail(email, password, register = false) {
  const { user: account } = await authRequest(register ? 'register' : 'login', { email, password });
  setUser(account);
  initial = Promise.resolve(account);
  return account;
}

export async function signOut() {
  await authRequest('logout', {});
  setUser(null);
  initial = Promise.resolve(null);
}

function sameAccount(account) {
  if (user?.uid !== account.uid) throw new Error('Tài khoản đã thay đổi. Vui lòng thử lại.');
}

function checkSession(response, account) {
  if (response.status === 401 && user?.uid === account.uid) {
    setUser(null);
    initial = undefined;
  }
}

async function pendingJob(account, path, body) {
  const storageKey = 'vietjourney-job:' + account.uid + ':' + path;
  const bytes = new TextEncoder().encode(JSON.stringify(body));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  let pending;
  try {
    const previous = JSON.parse(localStorage.getItem(storageKey) || 'null');
    if (previous?.hash === hash) pending = previous;
  } catch { /* Storage can be disabled. */ }
  pending ??= { key: crypto.randomUUID(), hash };
  const save = value => {
    try { localStorage.setItem(storageKey, JSON.stringify(value)); } catch { /* Storage can be disabled. */ }
  };
  const forget = () => {
    try { localStorage.removeItem(storageKey); } catch { /* Storage can be disabled. */ }
  };
  save(pending);
  return { pending, save, forget };
}

export async function backendApi(path, body, options = {}) {
  await initAccount();
  const account = user;
  if (!account) throw new Error('Đăng nhập để dùng AI và lưu tour trong tài khoản.');
  const headers = { 'Content-Type': 'application/json', 'X-Vietjourney-User': account.uid };
  const isJob = body && (['/api/trip', '/api/trips', '/api/guide'].includes(path) || path.endsWith('/guide'));
  const tracked = isJob ? await pendingJob(account, path, body) : null;
  if (options.key || body) headers['Idempotency-Key'] = options.key || tracked?.pending.key || crypto.randomUUID();

  const poll = jobId => {
    sameAccount(account);
    return requestJSON('/api/jobs/' + encodeURIComponent(jobId), { headers, signal: AbortSignal.timeout(15000) });
  };
  const resumed = tracked?.pending.jobId;
  sameAccount(account);
  const { response, data } = await (resumed ? poll(resumed) : requestJSON(path, {
    method: options.method || (body ? 'POST' : 'GET'),
    headers,
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(135000),
  }));
  checkSession(response, account);
  if (!response.ok) {
    if (response.status < 500) tracked?.forget();
    throw apiError(data, response.status, 'Không hoàn thành được yêu cầu.');
  }
  sameAccount(account);
  if ((!resumed && response.status !== 202) || !data.jobId) {
    if (data.error) throw apiError(data, response.status, 'Không hoàn thành được yêu cầu.');
    return data;
  }

  const jobId = data.jobId;
  tracked?.save({ ...tracked.pending, jobId });
  let delay = 1800;
  const until = Date.now() + 155000;
  while (Date.now() < until) {
    await new Promise(resolve => setTimeout(resolve, delay));
    const { response: jobResponse, data: job } = await poll(jobId);
    checkSession(jobResponse, account);
    if (!jobResponse.ok || ['failed', 'unknown', 'cancelled'].includes(job.state)) {
      if (['failed', 'cancelled'].includes(job.state)) tracked?.forget();
      throw apiError(job, job.status || jobResponse.status, 'Công việc bị gián đoạn.');
    }
    sameAccount(account);
    if (job.state === 'succeeded') {
      const result = job.result;
      tracked?.forget();
      if (job.emailRequested && result?.tripId) {
        try {
          const delivery = await backendApi('/api/email', {
            tripId: result.tripId, expectedRevision: result.revision,
          });
          result.emailSent = delivery.emailSent === true;
          result.emailStatus = delivery.emailStatus;
          result.emailTestMode = delivery.emailTestMode === true;
        } catch (error) {
          result.emailStatus = ['EMAIL_NOT_CONFIGURED', 'EMAIL_SEND_FAILED'].includes(error.code) ? 'failed' : 'unknown';
          result.emailError = error.message;
        }
      }
      return result;
    }
    delay = Math.min(6000, delay + 800);
  }
  throw new Error('Công việc vẫn đang xử lý. Mở tour đã lưu để kiểm tra, không tạo lại ngay.');
}
