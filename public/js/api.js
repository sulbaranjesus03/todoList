const BASE_URL = '/api/tasks';
const AUTH_URL = '/api/auth';

let csrfToken = '';

export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

async function request(url, options = {}) {
  const method = options.method || 'GET';
  const headers = { Accept: 'application/json', ...(options.headers || {}) };
  if (options.body) headers['Content-Type'] = 'application/json';
  if (method !== 'GET') headers['X-CSRF-Token'] = csrfToken;

  const response = await fetch(url, { credentials: 'same-origin', ...options, headers });
  const payload = await response.json().catch(() => ({}));

  if (payload.csrf) csrfToken = payload.csrf;

  if (!response.ok) {
    throw new ApiError(payload.error || `Error ${response.status}`, response.status);
  }
  return payload;
}

// --- Auth ---
export const getSession = async () => (await request(`${AUTH_URL}/me`)).data;

export const login = async (email, password) =>
  (await request(`${AUTH_URL}/login`, { method: 'POST', body: JSON.stringify({ email, password }) })).data;

export const register = async (name, email, password) =>
  (await request(`${AUTH_URL}/register`, { method: 'POST', body: JSON.stringify({ name, email, password }) })).data;

export const logout = () => request(`${AUTH_URL}/logout`, { method: 'POST' });

export const updateProfile = async (name, email) =>
  (await request(`${AUTH_URL}/profile`, {
    method: 'POST',
    headers: { 'X-HTTP-Method-Override': 'PATCH' },
    body: JSON.stringify({ name, email }),
  })).data;

export const updatePassword = async (current_password, new_password) =>
  request(`${AUTH_URL}/password`, {
    method: 'POST',
    headers: { 'X-HTTP-Method-Override': 'PATCH' },
    body: JSON.stringify({ current_password, new_password }),
  });

export const forgotPassword = (email) =>
  request(`${AUTH_URL}/forgot-password`, { method: 'POST', body: JSON.stringify({ email }) });

export const resetPassword = (token, password) =>
  request(`${AUTH_URL}/reset-password`, { method: 'POST', body: JSON.stringify({ token, password }) });

// --- Tareas ---
export const getTasks = async () => (await request(BASE_URL)).data;

export const createTask = async (title, content = '') =>
  (await request(BASE_URL, { method: 'POST', body: JSON.stringify({ title, content }) })).data;

// PATCH/DELETE no existen en InfinityFree: se envían como POST + override.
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

export const deleteTask = (id) =>
  request(`${BASE_URL}/${id}`, {
    method: 'POST',
    headers: { 'X-HTTP-Method-Override': 'DELETE' },
  });