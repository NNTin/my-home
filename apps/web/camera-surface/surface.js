(function (window) {
  'use strict';
  var document = window.document;
  var PROTOCOL = 1;
  var state = { port: null, next: 1, waiting: {}, busy: false };
  var el = function (id) {
    return document.getElementById(id);
  };
  var say = function (text) {
    el('status').textContent = text;
  };
  var show = function (name) {
    document.body.setAttribute('data-surface', name);
  };

  function call(method, params) {
    return new Promise(function (resolve, reject) {
      if (!state.port) return reject(new Error('no camera'));
      var id = state.next++;
      state.waiting[id] = { resolve: resolve, reject: reject };
      state.port.postMessage(
        JSON.stringify({ surface: PROTOCOL, id: id, method: method, params: params || {} }),
      );
    });
  }

  function answered(text) {
    var message;
    try {
      message = JSON.parse(text);
    } catch {
      return;
    }
    var waiting = state.waiting[message.id];
    if (!waiting) return;
    delete state.waiting[message.id];
    if (message.ok) waiting.resolve(message.result || {});
    else waiting.reject(new Error((message.error && message.error.code) || 'failed'));
  }

  function ready(capabilities) {
    el('shutter').removeAttribute('disabled');
    if (capabilities.zoom) el('zoom').removeAttribute('hidden');
    if (capabilities.torch) el('torch').removeAttribute('hidden');
    say('');
    show('ready');
  }

  function capture() {
    if (state.busy) return;
    state.busy = true;
    el('shutter').setAttribute('disabled', '');
    el('shutter-mark').setAttribute('busy', '');
    say('Saving');
    show('capturing');
    call('camera.capture').then(
      function () {
        say('Saved on this phone');
        show('saved');
        return call('camera.close');
      },
      function (error) {
        state.busy = false;
        el('shutter').removeAttribute('disabled');
        el('shutter-mark').removeAttribute('busy');
        say('The photo was not taken: ' + error.message);
        show('ready');
      },
    );
  }

  function connect(port) {
    state.port = port;
    port.onmessage = function (event) {
      if (typeof event.data === 'string') answered(event.data);
    };
    call('camera.capabilities').then(ready, function (error) {
      say('The camera is not available: ' + error.message);
      show('unavailable');
    });
  }

  window.addEventListener('message', function (event) {
    if (state.port || !event.ports || event.ports.length !== 1) return;
    if (event.origin !== window.location.origin && event.origin !== '') return;
    connect(event.ports[0]);
  });
  el('shutter').addEventListener('click', capture);
  el('close').addEventListener('click', function () {
    call('camera.close').catch(function () {});
  });
  el('zoom').addEventListener('input', function (event) {
    var value = Number(event.target.valueAsNumber || 0);
    call('camera.zoom', { fraction: Math.max(0, Math.min(1, value / 100)) }).catch(function () {});
  });
  el('torch').addEventListener('change', function (event) {
    call('camera.torch', { on: Boolean(event.target.checked) }).catch(function () {});
  });
})(globalThis);
