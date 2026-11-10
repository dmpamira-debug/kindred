// Thin fetch wrapper. All requests are same-origin and carry the CSRF header the server requires.
export class ApiError extends Error {
  constructor(message, status, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

/** This page as a relative link ("contact-profile.html?id=3"), used to come back after signing in. */
export function currentPage() {
  const page = location.pathname.split('/').pop() || 'dashboard.html';
  return page + location.search;
}

/** Only allow coming back to one of our own pages (never another site). */
export function safeNext(value) {
  const n = String(value || '');
  return /^[a-z0-9-]+(\.html)?(\?[^#\\/]*)?$/i.test(n) && !/^(login|register)(\.html)?/i.test(n) ? n : null;
}

async function request(method, url, body, { form = false, headers = {}, redirectOn401 = true } = {}) {
  const opts = { method, credentials: 'same-origin', headers: { 'X-Requested-With': 'kindred', ...headers } };
  if (body !== undefined) {
    if (form) {
      opts.body = body;
      // PHP only reads multipart uploads on POST, so updates with a photo are sent as POST + method override.
      if (method !== 'POST') { opts.method = 'POST'; opts.headers['X-HTTP-Method-Override'] = method; }
    }
    else {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
  }
  let res;
  try {
    res = await fetch(`api${url}`, opts);
  } catch {
    throw new ApiError('We can’t reach Kindred right now. Check your internet connection and try again.', 0);
  }
  let data = null;
  const type = res.headers.get('content-type') || '';
  if (type.includes('application/json')) data = await res.json().catch(() => null);
  if (!res.ok) {
    if (res.status === 401 && redirectOn401 && !url.startsWith('/auth/') && !url.startsWith('/public/')) {
      const next = encodeURIComponent(currentPage());
      location.href = `login.html?next=${next}`;
    }
    throw new ApiError((data && data.error) || 'Something went wrong. Please try again.', res.status, data && data.details);
  }
  return data;
}

export const api = {
  get: (url, opts) => request('GET', url, undefined, opts),
  post: (url, body = {}, opts) => request('POST', url, body, opts),
  put: (url, body = {}, opts) => request('PUT', url, body, opts),
  patch: (url, body = {}, opts) => request('PATCH', url, body, opts),
  del: (url, body, opts) => request('DELETE', url, body, opts),
  upload: (url, formData, method = 'POST') => request(method, url, formData, { form: true }),
};

export function qs(params) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === '') continue;
    if (Array.isArray(v)) v.forEach((x) => p.append(`${k}[]`, x));
    else p.set(k, v);
  }
  const s = p.toString();
  return s ? `?${s}` : '';
}
