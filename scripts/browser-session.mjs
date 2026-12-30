import { createServer } from 'node:net';
// Exact unpacked Firefox tree verified against the public 0.8.0 checksums.
export const publicFirefox080 = 'c67d0c24a36441fc74cd5bf6b748c9f10ef65df7ae647b6837ab1fd7b5c949f3';
export const firefoxSettings = {
  schemaVersion: 2,
  sites: {
    bilibili: { enabled: false },
    zhihu: { enabled: true, features: { copy: false } },
    douyin: { enabled: true, features: { player: false } },
  },
};
export async function freePort() {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  await new Promise((resolve) => server.close(resolve));
  return port;
}
export async function bidi(port) {
  const ws = new WebSocket('ws://127.0.0.1:' + port + '/session');
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = () => reject(Error('Firefox BiDi unavailable'));
  });
  let id = 0;
  function send(method, params) {
    return new Promise((resolve, reject) => {
      const current = ++id;
      const timer = setTimeout(() => reject(Error(method + ' timeout')), 8000);
      ws.onmessage = (e) => {
        const data = JSON.parse(e.data);
        if (data.id !== current) return;
        clearTimeout(timer);
        if (data.error) reject(Error(data.message));
        else resolve(data.result);
      };
      ws.send(JSON.stringify({ id: current, method, params }));
    });
  }
  await send('session.new', { capabilities: { alwaysMatch: {} } });
  return { send, close: () => ws.close() };
}
