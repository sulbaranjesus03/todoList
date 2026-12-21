import {
  getSession, login, register, logout,
  getTasks, createTask, updateTask, toggleTask, deleteTask,
  updateProfile, updatePassword, forgotPassword, resetPassword,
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
} from './ui.js';

const {
  form, input, list, authForm, logoutBtn, tabs, passwordToggle, themeToggle,
  filterGroup, search, searchClear, clearCompleted, emptyAction, appView, taskContent,
  taskCancelEdit, loadMore, profileOpen, profileBack, backupDownload, backupImport, backupFile,
  profileForm, passwordForm, profileNameInput, profileEmailInput, passwordCurrent, passwordNew, passwordConfirm,
  forgotToggle, forgotForm, forgotEmail, forgotCancel, resetForm, resetToken, resetPassword: resetPasswordInput, resetPasswordConfirm,
} = getElements();

/* ---------- Estado ---------- */

let tasks = [];
let authMode = 'login';
let filter = 'pending';
let query = '';
let editingId = null;

const busyIds = new Set();
let searchTimer = null;
let clearConfirm = false;
let clearConfirmTimer = null;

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
  busyIds.clear();
  clearTimeout(searchTimer);

  resetClearConfirm();
  resetTasksView();
  setLoading(false);
  renderTasks(tasks, currentView());

  authMode = 'login';
  setAuthMode(authMode);
  setAuthBusy(false);
  setLogoutBusy(false);
  showAuth();
}

function clearSearch({ focus = true } = {}) {
  clearTimeout(searchTimer);
  search.value = '';
  query = '';
  refresh();
  if (focus) search.focus();
}

function startEditing(id) {
  const task = tasks.find((item) => item.id === id);
  if (!task) return;

  editingId = id;
  input.value = task.title;
  taskContent.value = task.content ?? '';

  setEditMode(true);
  updateTaskLength();
  updateContentHeight();
  input.focus();
}

function cancelEditing() {
  editingId = null;
  setEditMode(false);
  clearForm();
}

/* ---------- Carga inicial y sesión ---------- */

async function loadTasks() {
  setLoading(true);

  try {
    tasks = await getTasks();
    setLoading(false);
    refresh();
  } catch (error) {
    setLoading(false);

    if (handleSessionError(error)) return;

    showError(error.message || 'No se pudieron cargar las tareas.');
    refresh();
  }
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
    const user = await updateProfile(name, email);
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
    await updatePassword(current, next);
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

input.addEventListener('input', updateTaskLength);
taskContent.addEventListener('input', updateContentHeight);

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
  const content = String(data.get('content') ?? '').trim();

  if (!title) {
    input.focus();
    return;
  }

  showError('');
  setTaskBusy(true);

  if (editingId !== null) {
    const id = editingId;
    const previous = tasks.find((task) => task.id === id);

    if (!previous) {
      cancelEditing();
      setTaskBusy(false);
      return;
    }

    tasks = tasks.map((task) =>
      task.id === id ? { ...task, title, content } : task,
    );
    refresh();

    try {
      const updated = await updateTask(id, { title, content });

      tasks = tasks.map((task) => (task.id === id ? updated : task));
      editingId = null;
      setEditMode(false);
      refresh();
      clearForm();
      showToast('Tarea actualizada.', 'success');
    } catch (error) {
      tasks = tasks.map((task) => (task.id === id ? previous : task));
      refresh();

      if (handleSessionError(error)) return;

      showError(error.message || 'No se pudo actualizar la tarea.');
      input.focus();
    } finally {
      setTaskBusy(false);
    }
    return;
  }

  try {
    const task = await createTask(title, content);

    tasks = [task, ...tasks];

    // Al añadir, mostramos siempre el resultado recién creado.
    filter = 'pending';
    query = '';
    search.value = '';
    clearTimeout(searchTimer);

    refresh();
    clearForm();
    showToast('Tarea añadida a tu lista.', 'success');
  } catch (error) {
    if (handleSessionError(error)) return;
    showError(error.message || 'No se pudo añadir la tarea.');
  } finally {
    setTaskBusy(false);
  }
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


list.addEventListener('click', (event) => {
  const button = event.target.closest('[data-action]');
  if (!button) return;

  const item = button.closest('li');
  if (!item) return;

  const id = Number(item.dataset.id);
  if (!Number.isFinite(id) || busyIds.has(id)) return;

  if (button.dataset.action === 'toggle') {
    handleToggle(id);
  } else if (button.dataset.action === 'edit') {
    startEditing(id);
  } else if (button.dataset.action === 'delete') {
    handleDelete(id, item);
  }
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

(async function init() {
  const resetToken = getResetTokenFromUrl();
  try {
    const user = await getSession();

    if (user) {
      if (resetToken) clearResetTokenFromUrl();
      await enterApp(user);
    } else {
      showAuth();
      if (resetToken) { setAuthMode('login'); showResetForm(resetToken); }
    }
  } catch {
    showAuth();
    if (resetToken) { setAuthMode('login'); showResetForm(resetToken); }
  }
})();
