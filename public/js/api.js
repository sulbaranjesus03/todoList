const BASE_URL = '/api/tasks';
const AUTH_URL = '/api/auth';
const CSRF_EXEMPT = new Set([
  '/api/auth/login',
  '/api/auth/register',
  '/api/auth/forgot-password',
  '/api/auth/reset-password',
]);

let csrfToken = null;
export const getCsrfToken = () => csrfToken;

class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

function hasBody(response, method) {
  if (method === 'HEAD') return false;
  const contentLength = response.headers.get('content-length');
  if (contentLength === '0') return false;
  return response.status !== 204 && response.status !== 205;
}

async function request(url, options = {}) {
  const method = (options.method || 'GET').toUpperCase();
  const headers = new Headers(options.headers || {});

  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  // CSRF en toda mutación excepto login/registro/recuperación (según el front controller).
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method) && !CSRF_EXEMPT.has(url)) {
    if (csrfToken) headers.set('X-CSRF-Token', csrfToken);
  }

  let response;

  try {
    response = await fetch(url, {
      ...options,
      method,
      headers,
      credentials: 'same-origin',
    });
  } catch {
    throw new ApiError('No se pudo conectar con el servidor.', 0);
  }

  let payload = null;
  let rawText = '';

  if (hasBody(response, method)) {
    rawText = await response.text();
    if (rawText) {
      try {
        payload = JSON.parse(rawText);
      } catch {
        payload = null;
      }
    }
  }

  if (!response.ok) {
    const looksLikeHtml =
      /<\s*(!doctype|html|head|body)\b/i.test(rawText) ||
      rawText.trim().startsWith('<');

    const message =
      payload?.error ||
      (looksLikeHtml
        ? 'El servidor devolvió una página en lugar de JSON. Si usas Apache/InfinityFree, revisa que la ruta /api apunte al public/index.php (usa el .htaccess del proyecto) y que /api/auth/me no devuelva 301.'
        : `Error ${response.status} al procesar la solicitud.`);

    throw new ApiError(message, response.status);
  }

  return payload;
}

// --- Sesión / Auth ---

async function authRequest(url, options = {}) {
  const payload = await request(url, options);
  if (payload && Object.prototype.hasOwnProperty.call(payload, 'csrf')) {
    csrfToken = payload.csrf;
  }
  return payload;
}

export const getSession = async () => {
  const payload = await authRequest(`${AUTH_URL}/me`);
  if (!payload || typeof payload !== 'object' || !('data' in payload)) {
    throw new ApiError('No se pudo verificar la sesión. Recarga la página.', 0);
  }
  return payload.data ?? null;
};

export const register = async (name, email, password) =>
  (await authRequest(`${AUTH_URL}/register`, {
    method: 'POST',
    body: JSON.stringify({ name, email, password }),
  })).data;

export const login = async (email, password) =>
  (await authRequest(`${AUTH_URL}/login`, {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  })).data;

export const logout = async () => {
  const payload = await authRequest(`${AUTH_URL}/logout`, { method: 'POST' });
  csrfToken = null;
  return payload;
};

export const updateProfile = async ({ name, email }) =>
  (await authRequest(`${AUTH_URL}/profile`, {
    method: 'POST',
    headers: { 'X-HTTP-Method-Override': 'PATCH' },
    body: JSON.stringify({ name, email }),
  })).data;

export const updatePassword = async ({ current_password, new_password }) => {
  const payload = await authRequest(`${AUTH_URL}/password`, {
    method: 'POST',
    headers: { 'X-HTTP-Method-Override': 'PATCH' },
    body: JSON.stringify({ current_password, new_password }),
  });
  return payload;
};

export const forgotPassword = async (email) =>
  request(`${AUTH_URL}/forgot-password`, {
    method: 'POST',
    body: JSON.stringify({ email }),
  });

export const resetPassword = async ({ token, password }) =>
  request(`${AUTH_URL}/reset-password`, {
    method: 'POST',
    body: JSON.stringify({ token, password }),
  });

// --- Tareas ---
export const getTasks = async () => (await request(BASE_URL)).data;

export const createTask = async (title, content = '') =>
  (await request(BASE_URL, { method: 'POST', body: JSON.stringify({ title, content }) })).data;

export const updateTask = async (id, { title, content = '' }) =>
  (await request(`${BASE_URL}/${id}`, {
    method: 'POST',
    headers: { 'X-HTTP-Method-Override': 'PATCH' },
    body: JSON.stringify({ title, content }),
  })).data;

export const toggleTask = async (id) =>
  (await request(`${BASE_URL}/${id}/toggle`, {
    method: 'POST',
    headers: { 'X-HTTP-Method-Override': 'PATCH' },
  })).data;

export const deleteTask = async (id) =>
  request(`${BASE_URL}/${id}`, {
    method: 'POST',
    headers: { 'X-HTTP-Method-Override': 'DELETE' },
  });

// --- Subtareas ---
export const createSubtask = async (taskId, title) =>
  (await request(`${BASE_URL}/${taskId}/subtasks`, { method: 'POST', body: JSON.stringify({ title }) })).data;

export const toggleSubtask = async (taskId, subtaskId) =>
  (await request(`${BASE_URL}/${taskId}/subtasks/${subtaskId}/toggle`, {
    method: 'POST', headers: { 'X-HTTP-Method-Override': 'PATCH' },
  })).data;

export const deleteSubtask = async (taskId, subtaskId) =>
  request(`${BASE_URL}/${taskId}/subtasks/${subtaskId}`, {
    method: 'POST', headers: { 'X-HTTP-Method-Override': 'DELETE' },
  });
