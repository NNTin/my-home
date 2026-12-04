(function (window) {
  'use strict';
  var document = window.document;
  var PROTOCOL = 1;
  var STALE_MS = 500;
  var MAX_OBJECTS = 5;
  var state = {
    port: null,
    next: 1,
    waiting: {},
    busy: false,
    objects: false,
    sequence: 0,
    timer: 0,
  };
  var el = function (id) {
    return document.getElementById(id);
  };
  var say = function (text) {
    el('status').textContent = text;
  };
  var show = function (name) {
    document.body.setAttribute('data-surface', name);
  };
  var vision = function (name) {
    document.body.setAttribute('data-app-vision', name);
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
    if (!message || typeof message !== 'object') return;
    if (message.id === undefined && typeof message.event === 'string') return evented(message);
    var waiting = state.waiting[message.id];
    if (!waiting) return;
    delete state.waiting[message.id];
    if (message.ok) waiting.resolve(message.result || {});
    else waiting.reject(new Error((message.error && message.error.code) || 'failed'));
  }

  function fraction(value) {
    return typeof value === 'number' && value >= 0 && value <= 1;
  }

  function clear() {
    window.clearTimeout(state.timer);
    el('outlines').replaceChildren();
  }

  function outline(object) {
    var box = object && object.box;
    if (!Array.isArray(box) || box.length !== 4 || !box.every(fraction)) return null;
    if (box[2] <= box[0] || box[3] <= box[1]) return null;
    var mark = document.createElement('div');
    mark.className = 'outline';
    mark.style.left = box[0] * 100 + '%';
    mark.style.top = box[1] * 100 + '%';
    mark.style.width = (box[2] - box[0]) * 100 + '%';
    mark.style.height = (box[3] - box[1]) * 100 + '%';
    var label = Array.isArray(object.labels) && object.labels[0];
    if (label && typeof label.text === 'string') {
      var name = document.createElement('span');
      name.textContent = label.text.slice(0, 64);
      mark.appendChild(name);
    }
    return mark;
  }

  function framed(data) {
    if (!state.objects || !data || !Array.isArray(data.objects)) return;
    if (typeof data.sequence !== 'number' || data.sequence <= state.sequence) return;
    if (typeof data.ageMs !== 'number' || data.ageMs < 0 || data.ageMs >= STALE_MS) return;
    state.sequence = data.sequence;
    clear();
    var marks = data.objects.slice(0, MAX_OBJECTS).map(outline).filter(Boolean);
    el('outlines').replaceChildren.apply(el('outlines'), marks);
    state.timer = window.setTimeout(clear, STALE_MS - data.ageMs);
  }

  function stated(data) {
    if (!data) return;
    if (data.state === 'running' && state.objects) vision('running');
    if (data.state === 'paused' && state.objects) {
      clear();
      vision('paused');
    }
    if (data.state === 'off') {
      state.objects = false;
      el('objects').checked = false;
      clear();
      vision('off');
      if (data.reason === 'thermal') say('Objects stopped: the phone is too warm');
    }
  }

  function evented(message) {
    if (message.event === 'vision.frame') framed(message.data);
    else if (message.event === 'vision.state') stated(message.data);
  }

  function objects(on) {
    state.objects = on;
    el('objects').checked = on;
    clear();
    if (!on) {
      vision('off');
      call('vision.stream.stop').catch(function () {});
      return;
    }
    vision('starting');
    call('vision.stream.start').then(
      function () {
        if (state.objects) vision('running');
      },
      function (error) {
        state.objects = false;
        el('objects').checked = false;
        vision('unavailable');
        say(
          error.message === 'busy'
            ? 'Objects: the phone is too warm'
            : 'Objects are not available: ' + error.message,
        );
      },
    );
  }

  function ready(capabilities) {
    el('shutter').removeAttribute('disabled');
    if (capabilities.zoom) el('zoom').removeAttribute('hidden');
    if (capabilities.torch) el('torch').removeAttribute('hidden');
    say('');
    show('ready');
    if (capabilities.stream !== true) return vision('unavailable');
    el('objects').removeAttribute('hidden');
    if (capabilities.objects === true) objects(true);
    else vision('off');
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
  el('objects').addEventListener('change', function (event) {
    objects(Boolean(event.target.checked));
  });
  vision('off');
})(globalThis);
