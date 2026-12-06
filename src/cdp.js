import { UserError } from './files.js';

// A small Chrome DevTools Protocol client over Node's built-in WebSocket.
export function connect(wsUrl, { WebSocket = globalThis.WebSocket } = {}) {
  const socket = new WebSocket(wsUrl);
  const pending = new Map();
  let nextId = 0;
  let closed = false;
  socket.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    const waiter = pending.get(message.id);
    if (!waiter) return;
    pending.delete(message.id);
    if (message.error)
      waiter.reject(new Error(`${waiter.method}: ${message.error.message}`));
    else waiter.resolve(message.result);
  });
  socket.addEventListener('close', () => {
    closed = true;
    for (const waiter of pending.values())
      waiter.reject(new UserError('Chrome closed the connection.'));
    pending.clear();
  });
  const client = {
    send(method, params, sessionId) {
      // A send on a closed socket is silently dropped, so it would never
      // get a reply.
      if (closed || socket.readyState > 1)
        return Promise.reject(new UserError('Chrome closed the connection.'));
      const id = ++nextId;
      const message = {
        id,
        method,
        ...(params && { params }),
        ...(sessionId && { sessionId }),
      };
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject, method });
        socket.send(JSON.stringify(message));
      });
    },
    close: () => socket.close(),
  };
  return new Promise((resolve, reject) => {
    socket.addEventListener('open', () => resolve(client), { once: true });
    socket.addEventListener(
      'error',
      () => reject(new Error(`Could not connect to Chrome at ${wsUrl}.`)),
      {
        once: true,
      },
    );
  });
}

// The page is laid out at half the frame size and captured at 2x, so the
// site's narrow-screen layout is reused with every text size doubled.
export const SCALE = 2;

export async function openPage(cdp, { width, height }) {
  const { targetId } = await cdp.send('Target.createTarget', {
    url: 'about:blank',
  });
  const { sessionId } = await cdp.send('Target.attachToTarget', {
    targetId,
    flatten: true,
  });
  await cdp.send(
    'Emulation.setDeviceMetricsOverride',
    {
      width: width / SCALE,
      height: height / SCALE,
      deviceScaleFactor: SCALE,
      mobile: false,
    },
    sessionId,
  );
  await cdp.send('Page.enable', undefined, sessionId);
  return { sessionId, targetId };
}
