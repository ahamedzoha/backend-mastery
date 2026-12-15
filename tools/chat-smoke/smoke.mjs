// Runs the chat protocol against one chat app and its auth service, with real sockets:
//   node smoke.mjs <chatUrl> <authUrl>          (ADMIN_PASSWORD env, default admin-password)
// Postman's CLI (newman) can't drive Socket.IO, so the socket behaviour is checked here.
// It registers two users, cleans up after itself, and exits 1 if any check fails.
import { io } from 'socket.io-client';

const [chatUrl = 'http://localhost:3003', authUrl = 'http://localhost:3002'] = process.argv.slice(2);
const adminPassword = process.env.ADMIN_PASSWORD ?? 'admin-password';

let passed = 0;
const failures = [];
function check(name, ok, detail) {
  if (ok) passed++;
  else failures.push(`${name}${detail === undefined ? '' : `: ${JSON.stringify(detail)}`}`);
}

async function http(base, method, path, { token, body } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: {
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

function connect(token) {
  return new Promise((resolve, reject) => {
    const socket = io(chatUrl, { auth: token === undefined ? {} : { token }, transports: ['websocket'], reconnection: false });
    socket.once('connect', () => resolve(socket));
    socket.once('connect_error', (err) => {
      socket.close();
      reject(err);
    });
  });
}

const emit = (socket, event, payload) => socket.timeout(5000).emitWithAck(event, payload);

/** Resolves with the next matching event, or null after `ms`. */
function next(socket, event, match = () => true, ms = 1000) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      socket.off(event, handler);
      resolve(null);
    }, ms);
    function handler(data) {
      if (!match(data)) return;
      clearTimeout(timer);
      socket.off(event, handler);
      resolve(data);
    }
    socket.on(event, handler);
  });
}

async function register(name) {
  const email = `chat-${name.toLowerCase()}-${Date.now()}@example.com`;
  const res = await http(authUrl, 'POST', '/auth/register', { body: { email, password: 'correct-horse-battery', name } });
  if (res.status !== 201) throw new Error(`register ${name} failed: ${res.status} ${JSON.stringify(res.body)}`);
  return { token: res.body.accessToken, id: res.body.user.id, name };
}

const sockets = [];
const cleanup = [];
try {
  const alice = await register('Alice');
  const bob = await register('Bob');
  cleanup.push(alice.id, bob.id);

  // HTTP: rooms
  const rooms = await http(chatUrl, 'GET', '/rooms', { token: alice.token });
  check('GET /rooms is 200', rooms.status === 200, rooms.status);
  const general = rooms.body.find((r) => r.name === 'general');
  check('general room exists (seed)', !!general);
  const random = rooms.body.find((r) => r.name === 'random');

  // Handshake auth
  try {
    await connect('not-a-token');
    check('bad token is rejected', false);
  } catch (err) {
    check('bad token is rejected with INVALID_TOKEN', err.data?.code === 'INVALID_TOKEN', err.data);
  }
  try {
    await connect(undefined);
    check('missing token is rejected', false);
  } catch (err) {
    check('missing token is rejected with UNAUTHENTICATED', err.data?.code === 'UNAUTHENTICATED', err.data);
  }

  const a = await connect(alice.token);
  const b1 = await connect(bob.token);
  sockets.push(a, b1);

  // Join + history + presence
  const aJoin = await emit(a, 'room:join', { roomId: general.id });
  check('Alice joins general', aJoin.ok === true, aJoin);
  check('join returns the room', aJoin.room?.name === 'general', aJoin.room);
  check('join returns history (an array, at most 50)', Array.isArray(aJoin.messages) && aJoin.messages.length <= 50);
  check('Alice is in the member list', aJoin.members?.some((m) => m.id === alice.id && m.name === 'Alice'), aJoin.members);

  const joinedEvent = next(a, 'user:joined', (e) => e.user.id === bob.id);
  const bJoin = await emit(b1, 'room:join', { roomId: general.id });
  check('Bob joins general', bJoin.ok === true, bJoin);
  check('Bob sees both members', bJoin.members?.length >= 2, bJoin.members);
  const joined = await joinedEvent;
  check('Alice is told Bob joined', joined?.roomId === general.id && joined?.user?.name === 'Bob', joined);

  // Messages
  const text = `hello from Bob ${Date.now()}`;
  const aGets = next(a, 'message:new', (m) => m.text === text);
  const bGets = next(b1, 'message:new', (m) => m.text === text);
  const sent = await emit(b1, 'message:send', { roomId: general.id, text: `  ${text}  ` });
  check('send is acked with the saved message', sent.ok === true && sent.message?.text === text, sent);
  const [aMsg, bMsg] = await Promise.all([aGets, bGets]);
  check('Alice receives the message', aMsg?.userName === 'Bob' && aMsg?.userId === bob.id, aMsg);
  check('Bob (the sender) receives it too', bMsg?.id === sent.message?.id, bMsg);
  check('message has the shared shape', aMsg && ['id', 'roomId', 'userId', 'userName', 'text', 'createdAt'].every((k) => k in aMsg), aMsg);

  // Errors come back through the ack, in the HTTP error shape
  const empty = await emit(b1, 'message:send', { roomId: general.id, text: '   ' });
  check('empty text is VALIDATION', empty.ok === false && empty.error?.code === 'VALIDATION', empty);
  const notIn = await emit(a, 'message:send', { roomId: random.id, text: 'hi' });
  check('sending to a room you did not join is NOT_IN_ROOM', notIn.error?.code === 'NOT_IN_ROOM', notIn);
  const unknown = await emit(a, 'room:join', { roomId: 2147483647 });
  check('joining an unknown room is ROOM_NOT_FOUND', unknown.error?.code === 'ROOM_NOT_FOUND', unknown);
  const badRoom = await emit(a, 'room:join', { roomId: 'general' });
  check('a non-numeric roomId is VALIDATION', badRoom.error?.code === 'VALIDATION', badRoom);

  // A second tab: no duplicate join/leave announcements, presence counts users not sockets
  const quietJoin = next(a, 'user:joined', (e) => e.user.id === bob.id, 500);
  const b2 = await connect(bob.token);
  sockets.push(b2);
  const b2Join = await emit(b2, 'room:join', { roomId: general.id });
  check('Bob joins again from a second tab', b2Join.ok === true, b2Join);
  check('no second "joined" for the same user', (await quietJoin) === null);
  const online = await http(chatUrl, 'GET', '/rooms', { token: alice.token });
  const generalOnline = online.body.find((r) => r.id === general.id)?.online;
  check('GET /rooms counts users, not tabs (2 online)', generalOnline === 2, generalOnline);
  const quietLeave = next(a, 'user:left', (e) => e.user.id === bob.id, 500);
  b2.close();
  check('closing one of two tabs says nothing', (await quietLeave) === null);

  // Leaving
  const leftEvent = next(a, 'user:left', (e) => e.user.id === bob.id);
  const bLeave = await emit(b1, 'room:leave', { roomId: general.id });
  check('Bob leaves', bLeave.ok === true, bLeave);
  check('Alice is told Bob left', (await leftEvent)?.user?.name === 'Bob');
  const leaveAgain = await emit(b1, 'room:leave', { roomId: general.id });
  check('leaving twice is NOT_IN_ROOM', leaveAgain.error?.code === 'NOT_IN_ROOM', leaveAgain);

  // Disconnect counts as leaving
  await emit(b1, 'room:join', { roomId: general.id });
  const dropEvent = next(a, 'user:left', (e) => e.user.id === bob.id);
  b1.close();
  check('a disconnect announces the leave', (await dropEvent)?.user?.id === bob.id);

  // History over HTTP
  const page = await http(chatUrl, 'GET', `/rooms/${general.id}/messages?limit=1`, { token: alice.token });
  check('history page is 200', page.status === 200, page.status);
  check('history returns the newest message', page.body.data?.[0]?.text === text, page.body);
  check('history says whether there is more', typeof page.body.hasMore === 'boolean', page.body);
  const rejoin = await emit(a, 'room:join', { roomId: general.id });
  check('history on join includes the message', rejoin.messages?.at(-1)?.text === text, rejoin.messages?.at(-1));

  // Rooms over HTTP
  const name = `smoke-${Date.now()}`;
  const created = await http(chatUrl, 'POST', '/rooms', { token: alice.token, body: { name: name.toUpperCase() } });
  check('POST /rooms is 201, name lowercased', created.status === 201 && created.body.name === name, created);
  const dup = await http(chatUrl, 'POST', '/rooms', { token: alice.token, body: { name } });
  check('a taken name is 409 ALREADY_EXISTS', dup.status === 409 && dup.body.error?.code === 'ALREADY_EXISTS', dup);
  const bad = await http(chatUrl, 'POST', '/rooms', { token: alice.token, body: { name: 'no spaces allowed' } });
  check('a bad name is 400 VALIDATION', bad.status === 400 && bad.body.error?.code === 'VALIDATION', bad);
  const notAdmin = await http(chatUrl, 'DELETE', `/rooms/${created.body.id}`, { token: alice.token });
  check('customers cannot delete rooms (403)', notAdmin.status === 403, notAdmin.status);

  const admin = await http(authUrl, 'POST', '/auth/login', { body: { email: 'admin@auth.test', password: adminPassword } });
  if (admin.status === 200) {
    const del = await http(chatUrl, 'DELETE', `/rooms/${created.body.id}`, { token: admin.body.accessToken });
    check('admin deletes the room (204)', del.status === 204, del.status);
    for (const id of cleanup) await http(authUrl, 'DELETE', `/admin/users/${id}`, { token: admin.body.accessToken });
  } else {
    console.log(`(admin login failed with ${admin.status}: room ${name} and the two users were left behind)`);
  }
} catch (err) {
  failures.push(`crashed: ${err.stack ?? err}`);
} finally {
  for (const s of sockets) s.close();
}

console.log(`${chatUrl}: ${passed} passed, ${failures.length} failed`);
for (const f of failures) console.log(`  FAIL ${f}`);
process.exit(failures.length ? 1 : 0);
