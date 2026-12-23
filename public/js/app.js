import {
  getSession, login, register, logout,
  getTasks, createTask, updateTask, toggleTask, deleteTask,
  updateProfile, updatePassword, forgotPassword, resetPassword,
  createSubtask, toggleSubtask, deleteSubtask,
} from './api.js';
import {
  getElements, renderTasks, clearForm, setLoading, showError,
  showAuth, showApp, setAuthMode, showAuthError, setAuthBusy,
  animateLogout, initTheme, toggleTheme, togglePasswordVisibility,
  showToast, setTaskBusy, updateTaskLength, setClearCompletedConfirm,
  resetTasksView, focusSearch, focusComposer, setLogoutBusy,
  animateTaskToggle, animateTaskRemoval, updateContentHeight, setEditMode,
  initDailyPhrase, initConfirmModal, confirmTaskDeletion, showMoreTasks,
  initUserMenu, closeUserMenu, showProfileView, showTasksView,
  setProfileBusy, setPasswordBusy, showProfileFeedback, showPasswordFeedback, syncProfileUser,
  toggleForgotForm, showResetForm, hideRecoveryForms, setForgotBusy, showForgotFeedback,
  setResetBusy, showResetFeedback, getResetTokenFromUrl, clearResetTokenFromUrl,
  renderComposerSubtasks, showComposerChecklist, hideComposerChecklist, isComposerChecklistOpen,
  setComposerRichText, getComposerRichText, showFormatToolbar, hideFormatToolbar,
} from './ui.js';

const {
  form, input, list, authForm, logoutBtn, tabs, passwordToggle, themeToggle,
  filterGroup, search, searchClear, clearCompleted, emptyAction, appView, taskContent,
  taskCancelEdit, loadMore, profileOpen, profileBack, backupDownload, backupImport, backupFile,
  profileForm, passwordForm, profileNameInput, profileEmailInput, passwordCurrent, passwordNew, passwordConfirm,
  forgotToggle, forgotForm, forgotEmail, forgotCancel, resetForm, resetToken, resetPassword: resetPasswordInput, resetPasswordConfirm,
  taskChecklistToggle, composerChecklist, composerSubtasks, composerSubtaskInput, composerSubtaskAdd,
  formatToolbar, formatButtons,
} = getElements();

/* ---------- Estado ---------- */

let tasks = [];
let authMode = 'login';
let filter = 'pending';
let query = '';
let editingId = null;
let draftSubtasks = [];
let editingSubtasks = [];

const busyIds = new Set();
let searchTimer = null;
let clearConfirm = false;
let clearConfirmTimer = null;

const OFFLINE_QUEUE_KEY = 'taskflow_offline_queue_v1';
const TASKS_CACHE_KEY = 'taskflow_tasks_cache_v1';
const readQueue = () => { try { return JSON.parse(localStorage.getItem(OFFLINE_QUEUE_KEY) || '[]'); } catch { return []; } };
const writeQueue = (q) => localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(q));
const enqueue = (op) => { const q = readQueue(); q.push({ id: crypto.randomUUID?.() || String(Date.now()+Math.random()), ts: Date.now(), ...op }); writeQueue(q); updateSyncStatus(); };
const clearQueue = () => { writeQueue([]); updateSyncStatus(); };
function updateSyncStatus() {
  const n = readQueue().length;
  const el = document.getElementById('sync-status');
  if (!el) return;
  el.classList.toggle('hidden', n === 0 && navigator.onLine);
  el.textContent = !navigator.onLine ? 'Sin conexión · cambios en cola' : (n ? `Pendientes por sincronizar: ${n}` : '');
}

const currentView = () => ({ filter, query });
const refresh = () => renderTasks(tasks, currentView());

const firstWord = (name = '') =>
  String(name).trim().split(/\s+/).filter(Boolean)[0] || 'amigo';

function handleSessionError(error) {
  if (error?.status !== 401) return false;

  resetToAuth();
  showToast('Tu sesión expiró. Vuelve a iniciar sesión.', 'info');
  return true;
}

function resetClearConfirm() {
  clearTimeout(clearConfirmTimer);
  clearConfirm = false;
  setClearCompletedConfirm(false);
}

function resetToAuth() {
  tasks = [];
  filter = 'pending';
  query = '';
  editingId = null;
  draftSubtasks = [];
  editingSubtasks = [];

  busyIds.clear();
  clearTimeout(searchTimer);

  resetClearConfirm();
  resetTasksView();
  setLoading(false);
  renderTasks(tasks, currentView());

  authMode = 'login';
  setAuthMode(authMode);
  hideRecoveryForms();
  setAuthBusy(false);
  setLogoutBusy(false);
  showAuth();
}

function clearSearch({ focus = true } = {}) {
  clearTimeout(searchTimer);
  search.value = '';
  query = '';
  loadTasks();
  if (focus) search.focus();
}

function syncComposer() {
  const items = editingId ? editingSubtasks : draftSubtasks;
  if (items.length > 0 || isComposerChecklistOpen()) {
    showComposerChecklist();
    renderComposerSubtasks(items);
  } else {
    hideComposerChecklist();
  }
}

function startEditing(id) {
  const task = tasks.find((item) => item.id === id);
  if (!task) return;

  editingId = id;
  editingSubtasks = Array.isArray(task.subtasks) ? task.subtasks.map((s) => ({ ...s })) : [];
  draftSubtasks = [];
  input.value = task.title;
  setComposerRichText(task.content ?? '');

  setEditMode(true);
  updateTaskLength();
  updateContentHeight();
  syncComposer();
  input.focus();
}

function cancelEditing() {
  editingId = null;
  editingSubtasks = [];
  draftSubtasks = [];
  setEditMode(false);
  clearForm();
}

/* ---------- Carga inicial y sesión ---------- */

function cacheTasksState() {
  try { localStorage.setItem(TASKS_CACHE_KEY, JSON.stringify({ tasks, ts: Date.now() })); } catch {}
}
function loadTasksCache() {
  try { return JSON.parse(localStorage.getItem(TASKS_CACHE_KEY) || 'null'); } catch { return null; }
}

async function loadTasks() {
  setLoading(true);
  try {
    const data = await getTasks();
    tasks = Array.isArray(data) ? data : (Array.isArray(data?.data) ? data.data : []);
    setLoading(false);
    refresh();
    cacheTasksState();
  } catch (error) {
    setLoading(false);
    if (handleSessionError(error)) return;
    const cache = loadTasksCache();
    if (cache?.tasks) {
      tasks = cache.tasks;
      refresh();
      showToast('Mostrando datos guardados (sin conexión).', 'info');
    } else {
      showError(error.message || 'No se pudieron cargar las tareas.');
      refresh();
    }
  } finally { updateSyncStatus(); }
}

async function syncOfflineQueue() {
  const q = readQueue();
  if (!q.length || !navigator.onLine) { updateSyncStatus(); return; }
  const rest = [];
  for (const op of q) {
    try {
      if (op.type === 'create') { const t = await createTask(op.title, op.content || ''); for (const st of (op.draftSubtasks||[])) { try { await createSubtask(t.id, st); } catch {} } }
      else if (op.type === 'update') await updateTask(op.localId, { title: op.title, content: op.content || '' });
      else if (op.type === 'toggle') await toggleTask(op.localId);
      else if (op.type === 'delete') await deleteTask(op.localId);
      else if (op.type === 'sub-create') await createSubtask(op.taskId, op.title);
      else if (op.type === 'sub-toggle') await toggleSubtask(op.taskId, op.subId);
      else if (op.type === 'sub-delete') await deleteSubtask(op.taskId, op.subId);
    } catch (e) {
      if (e?.status === 401) { writeQueue([op, ...rest]); updateSyncStatus(); return; }
      if (e?.status === 404) continue; // ya no existe en servidor
      rest.push(op); // reintentar luego (red/offline)
    }
  }
  writeQueue(rest);
  updateSyncStatus();
  if (rest.length === 0 && q.length) showToast('Cambios sincronizados.', 'success');
  await loadTasks();
}

async function enterApp(user) {
  authForm.reset();
  tasks = [];
  filter = 'pending';
  query = '';
  editingId = null;

  resetTasksView();
  resetClearConfirm();
  showApp(user);

  await loadTasks();
}

/* ---------- Autenticación ---------- */

tabs.forEach((tab) => {
  tab.addEventListener('click', () => {
    authMode = tab.dataset.mode === 'register' ? 'register' : 'login';
    setAuthMode(authMode);
    setAuthBusy(false);
  });
});

passwordToggle.addEventListener('click', togglePasswordVisibility);

forgotToggle?.addEventListener('click', () => {
  if (authMode !== 'login') setAuthMode('login');
  toggleForgotForm();
});

forgotCancel?.addEventListener('click', () => {
  hideRecoveryForms();
  showForgotFeedback('');
});

forgotForm?.addEventListener('submit', async (event) => {
  event.preventDefault();
  const email = String(forgotEmail?.value ?? '').trim().toLowerCase();
  showForgotFeedback('');
  setForgotBusy(true);
  try {
    const res = await forgotPassword(email);
    showForgotFeedback(res.message || 'Si el correo existe, te enviamos un enlace.', 'success');
    showToast('Revisa tu correo para continuar.', 'info');
  } catch (error) {
    showForgotFeedback(error.message || 'No se pudo enviar el correo de recuperación.', 'error');
  } finally {
    setForgotBusy(false);
  }
});

resetForm?.addEventListener('submit', async (event) => {
  event.preventDefault();
  const token = String(resetToken?.value ?? '').trim();
  const pass = String(resetPasswordInput?.value ?? '');
  const confirm = String(resetPasswordConfirm?.value ?? '');
  if (pass !== confirm) {
    showResetFeedback('La confirmación no coincide.', 'error');
    return;
  }
  showResetFeedback('');
  setResetBusy(true);
  try {
    const res = await resetPassword(token, pass);
    clearResetTokenFromUrl();
    resetForm.reset();
    hideRecoveryForms();
    setAuthMode('login');
    showResetFeedback('');
    showToast(res.message || 'Contraseña actualizada. Inicia sesión.', 'success');
  } catch (error) {
    showResetFeedback(error.message || 'No se pudo restablecer la contraseña.', 'error');
  } finally {
    setResetBusy(false);
  }
});

authForm.addEventListener('submit', async (event) => {
  event.preventDefault();

  const { name, email, password } = Object.fromEntries(new FormData(authForm));

  showAuthError('');
  setAuthBusy(true);

  try {
    const user =
      authMode === 'login'
        ? await login(email, password)
        : await register(name, email, password);

    const mode = authMode;

    await enterApp(user);

    showToast(
      mode === 'register'
        ? `Cuenta creada. Bienvenido, ${firstWord(user.name)}.`
        : `Hola de nuevo, ${firstWord(user.name)}.`,
      'success',
    );
  } catch (error) {
    showAuthError(error.message || 'No pudimos completar la operación.');
  } finally {
    setAuthBusy(false);
  }
});

logoutBtn.addEventListener('click', async () => {
  setLogoutBusy(true);
  closeUserMenu();

  await Promise.allSettled([logout(), animateLogout()]);

  resetToAuth();
  showToast('Sesión cerrada. ¡Hasta pronto!', 'info');
});

profileOpen?.addEventListener('click', () => {
  showProfileView();
  window.scrollTo({ top: 0, behavior: 'smooth' });
});

profileBack?.addEventListener('click', () => {
  showTasksView();
});

profileForm?.addEventListener('submit', async (event) => {
  event.preventDefault();
  const name = String(profileNameInput?.value ?? '').trim();
  const email = String(profileEmailInput?.value ?? '').trim().toLowerCase();
  showProfileFeedback('');
  setProfileBusy(true);
  try {
    const user = await updateProfile({ name, email });
    syncProfileUser(user);
    showProfileFeedback('Perfil actualizado.', 'success');
    showToast('Perfil actualizado.', 'success');
  } catch (error) {
    if (handleSessionError(error)) return;
    showProfileFeedback(error.message || 'No se pudo actualizar el perfil.', 'error');
  } finally {
    setProfileBusy(false);
  }
});

passwordForm?.addEventListener('submit', async (event) => {
  event.preventDefault();
  const current = String(passwordCurrent?.value ?? '');
  const next = String(passwordNew?.value ?? '');
  const confirm = String(passwordConfirm?.value ?? '');

  if (next !== confirm) {
    showPasswordFeedback('La confirmación no coincide.', 'error');
    return;
  }

  showPasswordFeedback('');
  setPasswordBusy(true);
  try {
    await updatePassword({ current_password: current, new_password: next });
    passwordForm.reset();
    showPasswordFeedback('Contraseña actualizada.', 'success');
    showToast('Contraseña actualizada.', 'success');
  } catch (error) {
    if (handleSessionError(error)) return;
    showPasswordFeedback(error.message || 'No se pudo actualizar la contraseña.', 'error');
  } finally {
    setPasswordBusy(false);
  }
});

backupDownload?.addEventListener('click', () => {
  const payload = {
    exported_at: new Date().toISOString(),
    total: tasks.length,
    tasks: tasks.map((task) => ({
      id: task.id,
      title: task.title,
      content: task.content ?? '',
      completed: Boolean(task.completed),
      created_at: task.created_at ?? null,
    })),
  };

  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const stamp = new Date().toISOString().slice(0, 10);
  link.href = url;
  link.download = `taskflow-notas-${stamp}.json`;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
  showToast('Copia de seguridad descargada.', 'success');
});

backupImport?.addEventListener('click', () => {
  backupFile?.click();
});

backupFile?.addEventListener('change', async (event) => {
  const file = event.target.files?.[0];
  event.target.value = '';
  if (!file) return;

  try {
    const raw = JSON.parse(await file.text());
    const items = Array.isArray(raw) ? raw : Array.isArray(raw?.tasks) ? raw.tasks : null;
    if (!items) throw new Error('Formato inválido: se esperaba un arreglo de tareas.');

    const existing = new Set(tasks.map((t) => `${String(t.title).trim()}\n${String(t.content ?? '').trim()}`));
    let imported = 0;
    let skipped = 0;
    let failed = 0;

    for (const item of items) {
      const title = String(item?.title ?? '').trim();
      const content = String(item?.content ?? '').trim();
      const completed = Boolean(item?.completed);
      if (!title) { skipped += 1; continue; }

      const key = `${title}\n${content}`;
      if (existing.has(key)) { skipped += 1; continue; }

      try {
        const created = await createTask(title, content);
        let finalTask = created;
        if (completed && !created.completed) {
          finalTask = await toggleTask(created.id);
        }
        tasks = [finalTask, ...tasks];
        existing.add(key);
        imported += 1;
      } catch (error) {
        if (handleSessionError(error)) return;
        failed += 1;
      }
    }

    refresh();
    const parts = [`${imported} importada${imported === 1 ? '' : 's'}`];
    if (skipped) parts.push(`${skipped} omitida${skipped === 1 ? '' : 's'}`);
    if (failed) parts.push(`${failed} con error`);
    showToast(`Copia importada: ${parts.join(', ')}.`, failed ? 'error' : 'success');
  } catch (error) {
    showToast(error.message || 'No se pudo importar la copia.', 'error');
  }
});

/* ---------- Tema ---------- */

themeToggle.addEventListener('click', toggleTheme);

/* ---------- Crear tarea ---------- */

input.addEventListener('input', () => {
  updateTaskLength();
  if (els.error.textContent) showError('');
});

input.addEventListener('keydown', (event) => {
  if (event.key !== 'Enter' || event.ctrlKey || event.metaKey || event.shiftKey) return;
  event.preventDefault();
  taskContent.focus();
});

taskContent.addEventListener('input', updateContentHeight);

function currentRange() {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0) return null;
  const range = selection.getRangeAt(0);
  if (!taskContent.contains(range.commonAncestorContainer)) return null;
  return { selection, range };
}

// Range.toString() no convierte <div>/<br> en saltos de línea; por eso el
// número se repetía. Recorremos el DOM hasta el caret preservando los saltos.
function textBeforeCaret(root, range) {
  const endContainer = range.endContainer;
  const endOffset = range.endOffset;
  const blockTags = new Set(['DIV', 'P', 'LI', 'BLOCKQUOTE', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6']);
  let out = '';

  const isBlock = (node) =>
    node.nodeType === Node.ELEMENT_NODE &&
    (node.tagName === 'BR' || blockTags.has(node.tagName));

  const walk = (node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      if (node === endContainer) {
        out += node.nodeValue.slice(0, endOffset);
        return true;
      }
      out += node.nodeValue;
      return false;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return false;

    if (isBlock(node)) {
      if (node.tagName === 'BR') {
        if (!out.endsWith('\n')) out += '\n';
        return false;
      }
      if (out && !out.endsWith('\n')) out += '\n';
    }

    if (node === endContainer) {
      const children = [...node.childNodes];
      for (let i = 0; i < endOffset && i < children.length; i += 1) {
        if (walk(children[i])) return true;
      }
      return true;
    }

    for (const child of node.childNodes) {
      if (walk(child)) return true;
    }
    return false;
  };

  for (const child of root.childNodes) {
    if (walk(child)) break;
  }
  return out;
}

function applyTextFormat(kind, color) {
  const ctx = currentRange();
  if (!ctx || ctx.selection.isCollapsed) return;
  const { selection, range } = ctx;
  if (kind === 'clear') document.execCommand('removeFormat');
  else if (kind === 'color') {
    const safe = /^#[0-9a-fA-F]{6}$/.test(color || '') ? color : '#dc2626';
    document.execCommand('styleWithCSS', false, false);
    document.execCommand('foreColor', false, safe);
  } else document.execCommand(kind === 'bold' ? 'bold' : 'underline');
  selection.removeAllRanges();
  selection.addRange(range);
  taskContent.dispatchEvent(new Event('input', { bubbles: true }));
  taskContent.focus();
}

formatButtons.forEach((button) => {
  button.addEventListener('mousedown', (event) => event.preventDefault());
  button.addEventListener('click', () => applyTextFormat(button.dataset.format, button.dataset.color));
});

function updateFormatToolbar() {
  const ctx = currentRange();
  if (!ctx || ctx.selection.isCollapsed) { hideFormatToolbar(); return; }
  const rect = ctx.range.getBoundingClientRect();
  if (!rect.width && !rect.height) { hideFormatToolbar(); return; }
  showFormatToolbar(rect);
}
document.addEventListener('selectionchange', updateFormatToolbar);
window.addEventListener('scroll', hideFormatToolbar, true);

taskContent.addEventListener('keydown', (event) => {
  if (event.key !== 'Enter' || event.shiftKey || event.ctrlKey || event.metaKey) return;
  const ctx = currentRange();
  if (!ctx || !ctx.selection.isCollapsed) return;
  const before = textBeforeCaret(taskContent, ctx.range);
  const lineStart = before.lastIndexOf('\n') + 1;
  const line = before.slice(lineStart);
  const match = line.match(/^(\s*)(\d+)([.)])(?:\s+(.*))?$/);
  if (!match) return;
  event.preventDefault();
  const next = Number(match[2]) + 1;
  document.execCommand('insertText', false, `\n${match[1]}${next}${match[3]} `);
  taskContent.dispatchEvent(new Event('input', { bubbles: true }));
});

taskContent.addEventListener('paste', (event) => {
  event.preventDefault();
  document.execCommand('insertText', false, event.clipboardData?.getData('text/plain') ?? '');
});

function currentComposerItems() {
  return editingId ? editingSubtasks : draftSubtasks;
}
function setComposerItems(items) {
  if (editingId) editingSubtasks = items; else draftSubtasks = items;
}
function addComposerSubtask() {
  const title = String(composerSubtaskInput?.value || '').trim();
  if (!title) return;
  const items = currentComposerItems();
  if (editingId) {
    // crear en servidor al vuelo para la tarea en edición
    (async () => {
      try {
        const created = await createSubtask(editingId, title);
        editingSubtasks.push(created);
        const task = tasks.find(t => t.id === editingId);
        if (task) task.subtasks = editingSubtasks.map(s => ({...s}));
        composerSubtaskInput.value = '';
        syncComposer(); refresh();
      } catch (e) { if (!handleSessionError(e)) showToast(e.message || 'No se pudo añadir la subtarea.', 'error'); }
    })();
    return;
  }
  items.push({ title, completed: false });
  setComposerItems(items);
  composerSubtaskInput.value = '';
  showComposerChecklist();
  renderComposerSubtasks(items);
}

taskChecklistToggle?.addEventListener('click', () => {
  if (isComposerChecklistOpen()) {
    if (currentComposerItems().length === 0) hideComposerChecklist();
    else { els.composerChecklist.classList.add('hidden'); els.taskChecklistToggle?.setAttribute('aria-pressed','false'); }
  } else {
    showComposerChecklist();
    renderComposerSubtasks(currentComposerItems());
    composerSubtaskInput?.focus();
  }
});

composerSubtaskAdd?.addEventListener('click', addComposerSubtask);
composerSubtaskInput?.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    event.preventDefault();
    addComposerSubtask();
  }
});

composerSubtasks?.addEventListener('click', async (event) => {
  const btn = event.target.closest('[data-composer-action]');
  if (!btn) return;
  const action = btn.dataset.composerAction;
  const index = Number(btn.dataset.index);
  const items = currentComposerItems();
  if (!Number.isFinite(index) || !items[index]) return;

  if (action === 'toggle-draft') {
    items[index].completed = !items[index].completed;
    setComposerItems(items); renderComposerSubtasks(items); return;
  }
  if (action === 'delete-draft') {
    items.splice(index, 1); setComposerItems(items); renderComposerSubtasks(items); return;
  }

  if (action === 'toggle' && editingId) {
    const sub = items[index];
    try {
      const updated = await toggleSubtask(editingId, sub.id);
      items[index] = updated; editingSubtasks = items;
      const task = tasks.find(t => t.id === editingId);
      if (task) task.subtasks = items.map(s => ({...s}));
      renderComposerSubtasks(items); refresh();
    } catch (e) { if (!handleSessionError(e)) showToast(e.message || 'No se pudo actualizar.', 'error'); }
  }
  if (action === 'delete' && editingId) {
    const sub = items[index];
    try {
      await deleteSubtask(editingId, sub.id);
      items.splice(index, 1); editingSubtasks = items;
      const task = tasks.find(t => t.id === editingId);
      if (task) task.subtasks = items.map(s => ({...s}));
      renderComposerSubtasks(items); refresh();
    } catch (e) { if (!handleSessionError(e)) showToast(e.message || 'No se pudo eliminar.', 'error'); }
  }
});

taskCancelEdit.addEventListener('click', () => {
  if (editingId !== null) cancelEditing();
});

form.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
    event.preventDefault();
    form.requestSubmit();
  }
});

form.addEventListener('submit', async (event) => {
  event.preventDefault();

  const data = new FormData(form);
  const title = String(data.get('title') ?? '').trim();
  const content = getComposerRichText().trim();

  if (!title) {
    showError('Escribe un título para la tarea.');
    input.focus();
    return;
  }

  showError('');
  setTaskBusy(true);

  if (editingId !== null) {
    const id = editingId;
    const previous = tasks.find((task) => task.id === id);
    if (!previous) { cancelEditing(); setTaskBusy(false); return; }
    tasks = tasks.map((task) => task.id === id ? { ...task, title, content } : task);
    refresh();
    try {
      if (!navigator.onLine) throw Object.assign(new Error('offline'), { offline: true });
      const updated = await updateTask(id, { title, content });
      tasks = tasks.map((task) => (task.id === id ? { ...updated, subtasks: task.subtasks || previous.subtasks || [] } : task));
      editingId = null; editingSubtasks = []; setEditMode(false); clearForm();
      await loadTasks();
      showToast('Tarea actualizada.', 'success');
    } catch (error) {
      if (error?.offline || !navigator.onLine) {
        if (!previous._offline) enqueue({ type: 'update', localId: id, title, content });
        cacheTasksState(); updateSyncStatus();
        editingId = null; editingSubtasks = []; setEditMode(false); clearForm(); refresh();
        showToast('Edición guardada sin conexión.', 'info');
      } else {
        tasks = tasks.map((task) => (task.id === id ? previous : task)); refresh();
        if (handleSessionError(error)) return;
        showError(error.message || 'No se pudo actualizar la tarea.'); input.focus();
      }
    } finally { setTaskBusy(false); }
    return;
  }

  try {
    if (!navigator.onLine) throw Object.assign(new Error('offline'), { offline: true });
    const task = await createTask(title, content);
    const pendingDrafts = draftSubtasks.map((s) => String(s.title || '').trim()).filter(Boolean);
    if (pendingDrafts.length) {
      const createdSubs = [];
      for (const stTitle of pendingDrafts) { try { createdSubs.push(await createSubtask(task.id, stTitle)); } catch (e) { if (handleSessionError(e)) return; } }
      task.subtasks = createdSubs;
    } else { task.subtasks = task.subtasks || []; }
    filter = 'pending'; query = ''; search.value = ''; clearTimeout(searchTimer); draftSubtasks = [];
    clearForm(); await loadTasks(); showToast('Tarea añadida a tu lista.', 'success');
  } catch (error) {
    if (error?.offline || !navigator.onLine) {
      const temp = { id: Date.now(), title, content, completed: false, created_at: new Date().toISOString(), subtasks: draftSubtasks.map((s,i)=>({id:`tmp-${Date.now()}-${i}`,task_id:0,title:s.title,completed:false,position:i+1})), _offline:true };
      enqueue({ type: 'create', title, content, draftSubtasks: draftSubtasks.map(s=>s.title) });
      tasks = [temp, ...tasks]; draftSubtasks = []; clearForm(); refresh(); cacheTasksState(); updateSyncStatus();
      showToast('Tarea guardada sin conexión. Se sincronizará al volver.', 'info');
    } else {
      if (handleSessionError(error)) return;
      showError(error.message || 'No se pudo añadir la tarea.');
    }
  } finally { setTaskBusy(false); }
});

/* ---------- Filtros y búsqueda ---------- */

filterGroup.addEventListener('click', (event) => {
  const button = event.target.closest('[data-filter]');
  if (!button) return;

  const nextFilter = button.dataset.filter;
  if (nextFilter === filter) return;

  filter = nextFilter;
  refresh();
});

search.addEventListener('input', () => {
  query = search.value.trim();

  clearTimeout(searchTimer);
  searchTimer = setTimeout(refresh, 120);
});

searchClear.addEventListener('click', () => clearSearch());

loadMore.addEventListener('click', () => {
  showMoreTasks();
  refresh();
});

/* ---------- Acciones sobre tareas ---------- */

async function handleToggle(id) {
  const task = tasks.find((item) => item.id === id);
  if (!task) return;

  const wasCompleted = task.completed;
  busyIds.add(id);

  // Actualización optimista: respuesta inmediata en la interfaz.
  tasks = tasks.map((item) =>
    item.id === id ? { ...item, completed: !wasCompleted } : item,
  );
  refresh();

  const updatedItem = list.querySelector(`li[data-id="${id}"]`);
  animateTaskToggle(updatedItem);

  try {
    await toggleTask(id);

    showToast(
      wasCompleted ? 'Tarea reabierta.' : '¡Tarea completada!',
      'success',
    );
  } catch (error) {
    // Rollback solo de esta tarea, sin afectar a otras acciones en curso.
    tasks = tasks.map((item) =>
      item.id === id ? { ...item, completed: wasCompleted } : item,
    );
    refresh();

    if (handleSessionError(error)) return;

    showToast(error.message || 'No se pudo actualizar la tarea.', 'error');
  } finally {
    busyIds.delete(id);
  }
}

async function handleDelete(id, item) {
  const index = tasks.findIndex((task) => task.id === id);
  if (index === -1) return;

  const removed = tasks[index];
  const confirmed = await confirmTaskDeletion(removed.title);
  if (!confirmed) return;

  busyIds.add(id);

  // Adjuntamos el manejo de la promesa de inmediato para evitar
  // rechazos no controlados mientras corre la animación.
  const request = deleteTask(id).then(
    () => ({ ok: true }),
    (error) => ({ ok: false, error }),
  );

  await animateTaskRemoval(item);

  tasks = tasks.filter((task) => task.id !== id);

  if (editingId === id) {
    editingId = null;
    setEditMode(false);
    clearForm();
  }

  refresh();

  const result = await request;

  if (result.ok) {
    showToast('Tarea eliminada.', 'success');
  } else {
    const restored = [...tasks];
    restored.splice(Math.min(index, restored.length), 0, removed);
    tasks = restored;
    refresh();

    if (!handleSessionError(result.error)) {
      showToast(result.error?.message || 'No se pudo eliminar la tarea.', 'error');
    }
  }

  busyIds.delete(id);
}


async function handleSubtaskToggle(taskId, subtaskId) {
  const task = tasks.find((t) => t.id === taskId);
  const sub = task?.subtasks?.find((s) => s.id === subtaskId);
  if (!task || !sub) return;
  const key = `s-${subtaskId}`;
  if (busyIds.has(key)) return;
  busyIds.add(key);
  const prev = sub.completed; sub.completed = !prev; refresh();
  try {
    if (!navigator.onLine) throw Object.assign(new Error('offline'), { offline:true });
    const updated = await toggleSubtask(taskId, subtaskId); Object.assign(sub, updated); refresh(); cacheTasksState();
  } catch (error) {
    if (error?.offline || !navigator.onLine) { enqueue({ type:'sub-toggle', taskId, subId: subtaskId }); cacheTasksState(); updateSyncStatus(); showToast('Cambio guardado sin conexión.', 'info'); }
    else { sub.completed = prev; refresh(); if (!handleSessionError(error)) showToast(error.message || 'No se pudo actualizar la subtarea.', 'error'); }
  } finally { busyIds.delete(key); }
}

async function handleSubtaskDelete(taskId, subtaskId) {
  const task = tasks.find((t) => t.id === taskId);
  if (!task?.subtasks) return;
  const index = task.subtasks.findIndex((s) => s.id === subtaskId);
  if (index === -1) return;
  const [removed] = task.subtasks.splice(index, 1); refresh();
  try {
    if (!navigator.onLine) throw Object.assign(new Error('offline'), { offline:true });
    await deleteSubtask(taskId, subtaskId); cacheTasksState();
  } catch (error) {
    if (error?.offline || !navigator.onLine) { enqueue({ type:'sub-delete', taskId, subId: subtaskId }); cacheTasksState(); updateSyncStatus(); showToast('Cambio guardado sin conexión.', 'info'); }
    else { task.subtasks.splice(index, 0, removed); refresh(); if (!handleSessionError(error)) showToast(error.message || 'No se pudo eliminar la subtarea.', 'error'); }
  }
}

async function handleSubtaskAdd(taskId, title, formEl) {
  const task = tasks.find((t) => t.id === taskId);
  if (!task) return;
  const clean = String(title || '').trim();
  if (!clean) return;
  const submit = formEl.querySelector('button[type="submit"]');
  if (submit) submit.disabled = true;
  try {
    if (!navigator.onLine) throw Object.assign(new Error('offline'), { offline:true });
    const created = await createSubtask(taskId, clean);
    task.subtasks = Array.isArray(task.subtasks) ? task.subtasks : []; task.subtasks.push(created); formEl.reset(); refresh(); cacheTasksState();
  } catch (error) {
    if (error?.offline || !navigator.onLine) {
      const tmp = { id:`tmp-${Date.now()}`, task_id:taskId, title:clean, completed:false, position:(task.subtasks?.length||0)+1, _offline:true };
      task.subtasks = Array.isArray(task.subtasks) ? task.subtasks : []; task.subtasks.push(tmp); formEl.reset(); refresh();
      enqueue({ type:'sub-create', taskId, title: clean }); cacheTasksState(); updateSyncStatus(); showToast('Subtarea guardada sin conexión.', 'info');
    } else if (!handleSessionError(error)) showToast(error.message || 'No se pudo añadir la subtarea.', 'error');
  } finally { if (submit) submit.disabled = false; }
}

list.addEventListener('click', (event) => {
  const button = event.target.closest('[data-action]');
  if (!button) return;

  const item = button.closest('li[data-id]');
  if (!item) return;

  const id = Number(item.dataset.id);
  if (!Number.isFinite(id)) return;

  if (button.dataset.action === 'toggle-subtask') {
    const sid = Number(button.dataset.subtaskId);
    if (Number.isFinite(sid)) handleSubtaskToggle(id, sid);
    return;
  }
  if (button.dataset.action === 'delete-subtask') {
    const sid = Number(button.dataset.subtaskId);
    if (Number.isFinite(sid)) handleSubtaskDelete(id, sid);
    return;
  }

  if (busyIds.has(id)) return;
  if (button.dataset.action === 'toggle') {
    handleToggle(id);
  } else if (button.dataset.action === 'edit') {
    startEditing(id);
  } else if (button.dataset.action === 'delete') {
    handleDelete(id, item);
  }
});

list.addEventListener('submit', (event) => {
  const formEl = event.target.closest('form[data-action="add-subtask"]');
  if (!formEl) return;
  event.preventDefault();
  const item = formEl.closest('li[data-id]');
  const id = Number(item?.dataset.id);
  if (!Number.isFinite(id)) return;
  const inputEl = formEl.querySelector('input[name="subtask"]');
  handleSubtaskAdd(id, inputEl?.value || '', formEl);
});

/* ---------- Limpiar completadas (con confirmación) ---------- */

async function clearCompletedTasks() {
  const completedTasks = tasks.filter((task) => task.completed);
  if (completedTasks.length === 0) return;

  const previous = tasks;
  const completedIds = new Set(completedTasks.map((task) => task.id));

  tasks = tasks.filter((task) => !task.completed);
  refresh();

  const results = await Promise.allSettled(
    completedTasks.map((task) => deleteTask(task.id)),
  );

  const failedTasks = [];
  let sessionExpired = false;

  results.forEach((result, index) => {
    if (result.status === 'rejected') {
      failedTasks.push(completedTasks[index]);
      if (result.reason?.status === 401) sessionExpired = true;
    }
  });

  if (failedTasks.length === 0) {
    showToast(
      `${completedTasks.length} tarea${completedTasks.length === 1 ? '' : 's'} eliminada${completedTasks.length === 1 ? '' : 's'}.`,
      'success',
    );
    return;
  }

  const failedIds = new Set(failedTasks.map((task) => task.id));
  tasks = previous.filter(
    (task) => !completedIds.has(task.id) || failedIds.has(task.id),
  );
  refresh();

  if (sessionExpired) {
    resetToAuth();
    showToast('Tu sesión expiró. Vuelve a iniciar sesión.', 'info');
    return;
  }

  showToast(
    `No se pudieron eliminar ${failedTasks.length} tarea${failedTasks.length === 1 ? '' : 's'}.`,
    'error',
  );
}

clearCompleted.addEventListener('click', async () => {
  if (!clearConfirm) {
    clearConfirm = true;
    setClearCompletedConfirm(true);

    clearTimeout(clearConfirmTimer);
    clearConfirmTimer = setTimeout(() => {
      clearConfirm = false;
      setClearCompletedConfirm(false);
    }, 3500);
    return;
  }

  resetClearConfirm();
  await clearCompletedTasks();
});

/* ---------- Estado vacío ---------- */

emptyAction.addEventListener('click', () => {
  if (query) {
    clearSearch();
    return;
  }

  if (filter !== 'all') {
    filter = 'all';
    refresh();
    return;
  }

  focusComposer();
});

/* ---------- Atajos de teclado ---------- */

document.addEventListener('keydown', (event) => {
  if (appView.classList.contains('hidden')) return;

  const target = event.target;
  const isField =
    target instanceof HTMLElement &&
    (target.matches('input, textarea, select') || target.isContentEditable);

  // Ctrl/Cmd + K abre el buscador (estilo command palette)
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault();
    focusSearch();
    return;
  }

  if (event.key === '/' && !isField) {
    event.preventDefault();
    focusSearch();
    return;
  }

  if (
    event.key.toLocaleLowerCase('es') === 'n' &&
    !isField &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.altKey
  ) {
    event.preventDefault();
    focusComposer();
    return;
  }

  if (event.key === 'Escape') {
    if (editingId !== null) {
      event.preventDefault();
      cancelEditing();
    } else if (search.value) {
      clearSearch({ focus: document.activeElement === search });
    } else if (isField) {
      target.blur();
    }
  }
});

/* ---------- Arranque ---------- */

initTheme();
initDailyPhrase();
initConfirmModal();
initUserMenu();
setAuthMode(authMode);

/* ---------- PWA ---------- */

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      // Sin service worker la app sigue funcionando con normalidad.
    });
  });
}

window.addEventListener('online', () => { updateSyncStatus(); syncOfflineQueue().catch(()=>{}); });
window.addEventListener('offline', updateSyncStatus);

(async function init() {
  const resetToken = getResetTokenFromUrl();
  try {
    const user = await getSession();

    if (user) {
      if (resetToken) clearResetTokenFromUrl();
      await enterApp(user);
      await syncOfflineQueue();
    } else {
      showAuth();
      if (resetToken) { setAuthMode('login'); showResetForm(resetToken); }
    }
  } catch (e) {
    showAuth();
    if (e?.status === 401) {
      if (resetToken) { setAuthMode('login'); showResetForm(resetToken); }
    } else {
      showAuthError(e?.status === 0
        ? 'Sin conexión. Verifica tu red y recarga.'
        : 'No se pudo verificar la sesión. Recarga la página.');
    }
  }
  updateSyncStatus();
})();
