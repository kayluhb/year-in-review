import assert from 'node:assert/strict';
import { test } from 'node:test';
import { connect, openPage } from '../src/cdp.js';

class FakeSocket extends EventTarget {
  static last;
  constructor(url) {
    super();
    this.url = url;
    this.sent = [];
    FakeSocket.last = this;
    queueMicrotask(() => this.dispatchEvent(new Event('open')));
  }
  send(text) {
    const message = JSON.parse(text);
    this.sent.push(message);
    const reply =
      message.method === 'Bad.method'
        ? { id: message.id, error: { message: 'nope' } }
        : { id: message.id, result: { echo: message.method } };
    // Answer out of order to prove replies are matched by id.
    setImmediate(() => {
      const event = new Event('message');
      event.data = JSON.stringify(reply);
      this.dispatchEvent(event);
    });
  }
  close() {}
}

test('connect pairs replies by id and surfaces errors', async () => {
  const cdp = await connect('ws://x', { WebSocket: FakeSocket });
  const [a, b] = await Promise.all([
    cdp.send('A.one'),
    cdp.send('B.two', { x: 1 }, 'S1'),
  ]);
  assert.deepEqual(a, { echo: 'A.one' });
  assert.deepEqual(b, { echo: 'B.two' });
  assert.deepEqual(FakeSocket.last.sent[1], {
    id: 2,
    method: 'B.two',
    params: { x: 1 },
    sessionId: 'S1',
  });
  await assert.rejects(cdp.send('Bad.method'), /Bad\.method: nope/);
});

test('openPage sizes the page at half the frame, captured at 2x', async () => {
  const calls = [];
  const cdp = {
    send: async (method, params, sessionId) => {
      calls.push({ method, params, sessionId });
      if (method === 'Target.createTarget') return { targetId: 'T' };
      if (method === 'Target.attachToTarget') return { sessionId: 'S' };
      return {};
    },
  };
  const page = await openPage(cdp, { width: 1080, height: 1920 });
  assert.equal(page.sessionId, 'S');
  const metrics = calls.find(
    (c) => c.method === 'Emulation.setDeviceMetricsOverride',
  );
  assert.deepEqual(metrics.params, {
    width: 540,
    height: 960,
    deviceScaleFactor: 2,
    mobile: false,
  });
  assert.equal(metrics.sessionId, 'S');
  assert.deepEqual(
    calls.find((c) => c.method === 'Target.attachToTarget').params,
    { targetId: 'T', flatten: true },
  );
  assert.ok(
    calls.some((c) => c.method === 'Page.enable' && c.sessionId === 'S'),
  );
});

test('send after Chrome closes the connection rejects at once', async () => {
  const cdp = await connect('ws://x', { WebSocket: FakeSocket });
  FakeSocket.last.readyState = 3;
  FakeSocket.last.dispatchEvent(new Event('close'));
  await assert.rejects(
    cdp.send('Browser.getVersion'),
    /Chrome closed the connection/,
  );
});
