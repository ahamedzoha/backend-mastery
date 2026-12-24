// Demo client for the week 3 chat. Plain JavaScript, no build step.
// The same file is served by the Express and the NestJS chat apps (keep both copies identical).
// Tokens come from the week 2 auth service; the chat app only verifies them.

const $ = (selector) => document.querySelector(selector);

// sessionStorage, not localStorage: each tab keeps its own login, so two tabs can be two users.
const store = {
  get(key) {
    try {
      return sessionStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key, value) {
    try {
      if (value == null) sessionStorage.removeItem(key);
      else sessionStorage.setItem(key, value);
    } catch {
      // Storage blocked (private mode): the session just won't survive a reload.
    }
  },
};

const state = {
  config: null,
  accessToken: store.get('accessToken'),
  refreshToken: store.get('refreshToken'),
  me: JSON.parse(store.get('me') ?? 'null'),
  socket: null,
  rooms: [],
  roomId: null,
  members: new Map(),
  oldestId: null,
  unread: new Map(),
  rejoin: null,
  roomsTimer: null,
};

// ---------- small helpers ----------

function apiError(body, status) {
  const err = new Error(body?.error?.message ?? body?.error?.code ?? `HTTP ${status}`);
  err.code = body?.error?.code;
  err.details = body?.error?.details;
  err.status = status;
  return err;
}

function describe(error) {
  if (error?.code === 'VALIDATION' && error.details?.length) {
    return error.details.map((d) => `${d.path?.join('.') || 'input'}: ${d.message}`).join(', ');
  }
  return error?.message ?? String(error);
}

let toastTimer;
function toast(message) {
  const el = $('#toast');
  el.textContent = message;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), 4000);
}

function setStatus(kind, label = kind) {
  const el = $('#status');
  el.dataset.state = kind;
  el.querySelector('b').textContent = label;
}

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  Object.assign(node, props);
  for (const child of children) node.append(child);
  return node;
}

const time = (iso) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

/** Adds a line to the "Socket events" panel, so the protocol is visible while you chat. */
function logEvent(direction, name, payload) {
  const list = $('#eventLog');
  let text = payload === undefined ? '' : JSON.stringify(payload);
  if (text.length > 140) text = `${text.slice(0, 140)}…`;
  list.prepend(
    el('li', { className: direction === '→' ? 'out' : 'in' },
      el('span', { className: 'dir', textContent: direction }),
      el('b', { textContent: name }),
      el('span', { className: 'payload', textContent: text })),
  );
  while (list.children.length > 80) list.lastChild.remove();
}

// ---------- auth service ----------

async function authPost(path, body) {
  const res = await fetch(state.config.authUrl + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) throw apiError(data, res.status);
  return data;
}

function saveSession({ accessToken, refreshToken, user }) {
  state.accessToken = accessToken;
  store.set('accessToken', accessToken);
  if (refreshToken) {
    state.refreshToken = refreshToken;
    store.set('refreshToken', refreshToken);
  }
  if (user) {
    state.me = { id: user.id, name: user.name };
    store.set('me', JSON.stringify(state.me));
  }
}

// Access tokens last 15 minutes. One refresh at a time, shared by everyone who needs it.
let refreshing = null;
function refreshTokens() {
  refreshing ??= (async () => {
    try {
      saveSession(await authPost('/auth/refresh', { refreshToken: state.refreshToken }));
    } catch (err) {
      signOut('Your session ended. Sign in again.');
      throw err;
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

// ---------- chat HTTP API ----------

async function api(path, options = {}, retry = true) {
  const res = await fetch(path, {
    ...options,
    headers: {
      ...(options.body ? { 'content-type': 'application/json' } : {}),
      authorization: `Bearer ${state.accessToken}`,
    },
  });
  if (res.status === 401 && retry && state.refreshToken) {
    await refreshTokens();
    return api(path, options, false);
  }
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) throw apiError(data, res.status);
  return data;
}

async function loadRooms() {
  try {
    state.rooms = await api('/rooms');
    renderRooms();
  } catch (err) {
    if (state.accessToken) toast(`Could not load rooms: ${describe(err)}`);
  }
}

// ---------- socket ----------

function emit(event, payload) {
  logEvent('→', event, payload);
  return state.socket
    .timeout(8000)
    .emitWithAck(event, payload)
    .then((res) => {
      logEvent('←', `ack ${event}`, res.ok ? { ok: true } : res);
      return res;
    });
}

function connect() {
  if (typeof io !== 'function') {
    setStatus('error', 'socket.io client missing');
    return;
  }
  state.socket?.disconnect();
  // auth as a function: every (re)connect sends the current token, including a refreshed one.
  const socket = io({ auth: (cb) => cb({ token: state.accessToken }), transports: ['websocket'] });
  state.socket = socket;
  setStatus('connecting', 'connecting');

  socket.on('connect', () => {
    setStatus('online', 'connected');
    logEvent('←', 'connect', { id: socket.id });
    if (state.roomId) state.rejoin = joinRoom(state.roomId);
  });

  socket.on('disconnect', (reason) => {
    logEvent('←', 'disconnect', { reason });
    setStatus(reason === 'io client disconnect' ? 'offline' : 'connecting', reason === 'io client disconnect' ? 'offline' : 'reconnecting');
  });

  // A handshake rejected by the server's middleware is not retried automatically.
  socket.on('connect_error', async (err) => {
    logEvent('←', 'connect_error', err.data ?? { message: err.message });
    if (err.data?.code === 'INVALID_TOKEN' && state.refreshToken) {
      try {
        await refreshTokens();
        socket.connect();
      } catch {
        // signOut already ran
      }
    } else {
      setStatus('error', err.data?.code ?? 'connection failed');
    }
  });

  socket.on('message:new', (message) => {
    logEvent('←', 'message:new', { roomId: message.roomId, from: message.userName });
    if (message.roomId === state.roomId) {
      appendMessage(message);
    } else {
      state.unread.set(message.roomId, (state.unread.get(message.roomId) ?? 0) + 1);
      renderRooms();
    }
  });

  socket.on('user:joined', ({ roomId, user }) => {
    logEvent('←', 'user:joined', { roomId, user: user.name });
    if (roomId !== state.roomId) return;
    state.members.set(user.id, user);
    appendNotice(`${user.name} joined`);
    renderMembers();
  });

  socket.on('user:left', ({ roomId, user }) => {
    logEvent('←', 'user:left', { roomId, user: user.name });
    if (roomId !== state.roomId) return;
    state.members.delete(user.id);
    appendNotice(`${user.name} left`);
    renderMembers();
  });
}

function reconnect() {
  return new Promise((resolve) => {
    state.socket.once('connect', () => resolve());
    state.socket.disconnect();
    state.socket.connect();
  });
}

async function joinRoom(roomId, retried = false) {
  if (!state.socket?.connected) return;
  const previous = state.roomId;
  if (previous && previous !== roomId) {
    await emit('room:leave', { roomId: previous }).catch(() => {});
  }
  let res;
  try {
    res = await emit('room:join', { roomId });
  } catch {
    toast('The server did not answer. Try again.');
    return;
  }
  if (!res.ok) {
    // The socket outlived its 15-minute token: refresh, reconnect, join again.
    if (res.error.code === 'TOKEN_EXPIRED' && !retried) {
      try {
        await refreshTokens();
      } catch {
        return; // signOut already ran
      }
      // So the connect handler doesn't also rejoin the room we just left.
      state.roomId = null;
      await reconnect();
      return joinRoom(roomId, true);
    }
    toast(describe(res.error));
    return;
  }
  state.roomId = roomId;
  state.unread.delete(roomId);
  state.members = new Map(res.members.map((m) => [m.id, m]));
  $('#messageList').replaceChildren();
  for (const message of res.messages) appendMessage(message, false);
  state.oldestId = res.messages[0]?.id ?? null;
  $('#older').hidden = res.messages.length < 50;
  $('#roomTitle').textContent = `#${res.room.name}`;
  $('#emptyRoom').hidden = res.messages.length > 0;
  $('#emptyRoom').textContent = 'No messages yet. Say hello.';
  $('#text').disabled = false;
  $('#composer button').disabled = false;
  $('#text').focus();
  renderMembers();
  renderRooms();
  scrollToBottom();
}

async function sendMessage(text, retried = false) {
  const roomId = state.roomId;
  let res;
  try {
    res = await emit('message:send', { roomId, text });
  } catch {
    toast('The server did not answer. Your message may not have been sent.');
    return false;
  }
  if (res.ok) return true;
  // The socket outlived its 15-minute token: refresh, reconnect, rejoin, send again.
  if (res.error.code === 'TOKEN_EXPIRED' && !retried) {
    await refreshTokens();
    await reconnect();
    await state.rejoin;
    return sendMessage(text, true);
  }
  toast(describe(res.error));
  return false;
}

async function loadOlder() {
  if (!state.roomId || !state.oldestId) return;
  try {
    const page = await api(`/rooms/${state.roomId}/messages?before=${state.oldestId}&limit=50`);
    const list = $('#messageList');
    const box = $('#messages');
    const fromBottom = box.scrollHeight - box.scrollTop;
    list.prepend(...page.data.map((m) => messageItem(m)));
    state.oldestId = page.data[0]?.id ?? state.oldestId;
    $('#older').hidden = !page.hasMore;
    box.scrollTop = box.scrollHeight - fromBottom;
  } catch (err) {
    toast(describe(err));
  }
}

// ---------- rendering ----------

function renderRooms() {
  const list = $('#roomList');
  list.replaceChildren(
    ...state.rooms.map((room) => {
      const unread = state.unread.get(room.id);
      const button = el('button', { type: 'button', className: 'room' },
        el('span', { className: 'name', textContent: `#${room.name}` }),
        el('span', { className: 'online', textContent: `${room.id === state.roomId ? state.members.size : room.online} online` }));
      if (unread) button.append(el('span', { className: 'unread', textContent: String(unread) }));
      if (room.id === state.roomId) button.setAttribute('aria-current', 'true');
      button.addEventListener('click', () => joinRoom(room.id));
      return el('li', {}, button);
    }),
  );
}

function renderMembers() {
  const members = [...state.members.values()].sort((a, b) => a.name.localeCompare(b.name));
  $('#onlineCount').textContent = members.length ? String(members.length) : '';
  $('#roomMeta').textContent = state.roomId ? `${members.length} online` : '';
  $('#memberList').replaceChildren(
    ...members.map((m) =>
      el('li', {},
        el('i', { className: 'dot' }),
        el('span', { textContent: m.name }),
        ...(m.id === state.me?.id ? [el('span', { className: 'you', textContent: 'you' })] : []))),
  );
  renderRooms();
}

function messageItem(message) {
  const mine = message.userId === state.me?.id;
  return el('li', { className: mine ? 'msg mine' : 'msg' },
    el('div', { className: 'meta' },
      el('b', { textContent: mine ? 'You' : message.userName }),
      el('time', { textContent: time(message.createdAt), dateTime: message.createdAt })),
    el('p', { textContent: message.text }));
}

function appendMessage(message, scroll = true) {
  const box = $('#messages');
  const nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 120;
  $('#messageList').append(messageItem(message));
  $('#emptyRoom').hidden = true;
  if (scroll && (nearBottom || message.userId === state.me?.id)) scrollToBottom();
}

function appendNotice(text) {
  $('#messageList').append(el('li', { className: 'notice', textContent: text }));
  scrollToBottom();
}

function scrollToBottom() {
  const box = $('#messages');
  box.scrollTop = box.scrollHeight;
}

// ---------- screens ----------

let authMode = 'login';
function setAuthMode(mode) {
  authMode = mode;
  for (const tab of document.querySelectorAll('.tab')) tab.setAttribute('aria-selected', String(tab.dataset.mode === mode));
  for (const node of document.querySelectorAll('[data-register-only]')) node.hidden = mode !== 'register';
  $('#authSubmit').textContent = mode === 'login' ? 'Sign in' : 'Create account';
  $('#authForm').password.autocomplete = mode === 'login' ? 'current-password' : 'new-password';
  $('#authError').hidden = true;
}

function showAuth() {
  $('#app').hidden = true;
  $('#auth').hidden = false;
  $('#me').hidden = true;
  $('#logout').hidden = true;
  setStatus('offline');
}

function showApp() {
  $('#auth').hidden = true;
  $('#app').hidden = false;
  $('#me').hidden = false;
  $('#me').textContent = state.me?.name ?? '';
  $('#logout').hidden = false;
  connect();
  loadRooms();
  clearInterval(state.roomsTimer);
  // Online counts of rooms you are not in come from GET /rooms.
  state.roomsTimer = setInterval(loadRooms, 10000);
}

function signOut(message) {
  const refreshToken = state.refreshToken;
  if (refreshToken && !message) authPost('/auth/logout', { refreshToken }).catch(() => {});
  clearInterval(state.roomsTimer);
  state.socket?.disconnect();
  state.socket = null;
  for (const key of ['accessToken', 'refreshToken', 'me']) store.set(key, null);
  Object.assign(state, { accessToken: null, refreshToken: null, me: null, roomId: null, rooms: [], members: new Map(), unread: new Map() });
  $('#messageList').replaceChildren();
  $('#emptyRoom').hidden = false;
  $('#emptyRoom').textContent = 'Choose a room on the left to join it.';
  $('#roomTitle').textContent = 'Pick a room';
  $('#text').disabled = true;
  $('#composer button').disabled = true;
  showAuth();
  if (message) toast(message);
}

// ---------- wiring ----------

async function start() {
  try {
    state.config = await (await fetch('/client-config')).json();
  } catch {
    toast('Could not load /client-config');
    return;
  }
  $('#framework').textContent = state.config.framework;
  $('#authUrl').textContent = state.config.authUrl;
  if (state.config.peerDemoUrl) {
    const peer = $('#peer');
    peer.href = state.config.peerDemoUrl;
    peer.textContent = `Same chat on ${state.config.framework === 'Express' ? 'NestJS' : 'Express'} →`;
    peer.hidden = false;
  }

  for (const tab of document.querySelectorAll('.tab')) tab.addEventListener('click', () => setAuthMode(tab.dataset.mode));

  $('#authForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const button = $('#authSubmit');
    const body = { email: form.email.value.trim(), password: form.password.value };
    if (authMode === 'register') body.name = form.name.value.trim();
    button.disabled = true;
    $('#authError').hidden = true;
    try {
      saveSession(await authPost(authMode === 'login' ? '/auth/login' : '/auth/register', body));
      form.reset();
      showApp();
    } catch (err) {
      $('#authError').textContent =
        err.code === 'TOO_MANY_ATTEMPTS' ? 'Too many attempts. Wait a few minutes and try again.' : describe(err);
      $('#authError').hidden = false;
    } finally {
      button.disabled = false;
    }
  });

  $('#composer').addEventListener('submit', async (event) => {
    event.preventDefault();
    const input = $('#text');
    const text = input.value.trim();
    if (!text || !state.roomId) return;
    input.value = '';
    if (!(await sendMessage(text))) input.value = text;
  });

  $('#newRoom').addEventListener('submit', async (event) => {
    event.preventDefault();
    const input = event.currentTarget.name;
    try {
      const room = await api('/rooms', { method: 'POST', body: JSON.stringify({ name: input.value }) });
      input.value = '';
      await loadRooms();
      await joinRoom(room.id);
    } catch (err) {
      toast(err.code === 'ALREADY_EXISTS' ? 'That room already exists.' : describe(err));
    }
  });

  $('#older').addEventListener('click', loadOlder);
  $('#logout').addEventListener('click', () => signOut());

  if (state.accessToken && state.me) showApp();
  else showAuth();
}

start();
