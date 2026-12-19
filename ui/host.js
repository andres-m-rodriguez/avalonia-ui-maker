/* The designer UI's only link to whatever runs it (see intentions.md).
 * In VS Code it wraps the webview API. Any other shell sets window.designerTransport = { send, getState, setState }
 * before this script loads and posts messages to the window. Without either, sends go nowhere. */
(function () {
  'use strict';
  const listeners = [];
  let memory = null;
  let transport;
  if (typeof acquireVsCodeApi === 'function') {
    const api = acquireVsCodeApi();
    transport = { send: (m) => api.postMessage(m), getState: () => api.getState(), setState: (s) => api.setState(s) };
  } else if (window.designerTransport && typeof window.designerTransport.send === 'function') {
    transport = window.designerTransport;
  } else {
    transport = { send() {}, getState: () => memory, setState: (s) => { memory = s; } };
  }
  window.addEventListener('message', (ev) => {
    const msg = ev.data;
    if (!msg || typeof msg.type !== 'string') return;
    for (const fn of listeners.slice()) fn(msg);
  });
  window.DesignerHost = {
    /** The protocol version this UI speaks (src/Features/Common/Protocol/messages.ts PROTOCOL_VERSION). */
    protocol: 1,
    send: (msg) => transport.send(msg),
    onMessage: (fn) => { listeners.push(fn); },
    getState: () => (transport.getState ? transport.getState() : null),
    setState: (s) => { if (transport.setState) transport.setState(s); },
  };
})();
