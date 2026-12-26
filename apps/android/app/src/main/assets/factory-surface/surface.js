(function (window) {
  'use strict';
  var document = window.document;
  var PROTOCOL = 1;
  var STALE_MS = 500;
  var MAX_OBJECTS = 5;
  var NAMES = ['coarse', 'words', 'classifier'];
  var SPECIFIC = 0.5;
  var FRAMES_WITHIN_MS = 2000;
  var state = {
    port: null,
    next: 1,
    waiting: {},
    busy: false,
    objects: false,
    sequence: 0,
    timer: 0,
    names: 'coarse',
    show: { furniture: true, animals: true, people: false, other: true },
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

  function allowed(table, labels) {
    if (!table || !Array.isArray(labels)) return '';
    var best = '';
    var most = -1;
    labels.forEach(function (label) {
      var known = label && table[label.index];
      if (!known || known[0] !== label.text || !state.show[known[1]]) return;
      if (typeof label.confidence !== 'number' || label.confidence < SPECIFIC) return;
      if (label.confidence > most) {
        most = label.confidence;
        best = label.text;
      }
    });
    return best;
  }

  function nameOf(object, names) {
    var first = Array.isArray(object.labels) && object.labels[0];
    var coarse = first && typeof first.text === 'string' ? first.text : '';
    var tables = window.SurfaceNames;
    if (names === 'words') return allowed(tables && tables.words, object.words) || coarse;
    if (names === 'classifier') return allowed(tables && tables.classifier, object.labels);
    return coarse;
  }

  function outline(object, names) {
    var box = object && object.box;
    if (!Array.isArray(box) || box.length !== 4 || !box.every(fraction)) return null;
    if (box[2] <= box[0] || box[3] <= box[1]) return null;
    var mark = document.createElement('div');
    mark.className = 'outline';
    mark.style.left = box[0] * 100 + '%';
    mark.style.top = box[1] * 100 + '%';
    mark.style.width = (box[2] - box[0]) * 100 + '%';
    mark.style.height = (box[3] - box[1]) * 100 + '%';
    var text = nameOf(object, names);
    if (text) {
      var name = document.createElement('span');
      name.textContent = text.slice(0, 64);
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
    var names = NAMES.indexOf(data.names) >= 0 ? data.names : 'coarse';
    var marks = data.objects
      .slice(0, MAX_OBJECTS)
      .map(function (object) {
        return outline(object, names);
      })
      .filter(Boolean);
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

  function named(names) {
    state.names = names;
    el('names').textContent = 'Names: ' + names;
  }

  function nextNames() {
    var next = NAMES[(NAMES.indexOf(state.names) + 1) % NAMES.length];
    call('vision.names', { names: next }).then(
      function () {
        named(next);
      },
      function (error) {
        say('Names did not change: ' + error.message);
      },
    );
  }

  function decoded(url) {
    var text = window.atob(url.slice(url.indexOf(',') + 1));
    var bytes = new Uint8Array(text.length);
    for (var i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
    return window.createImageBitmap(new window.Blob([bytes], { type: 'image/webp' }));
  }

  function painted() {
    var toggle = window.customElements && window.customElements.get('sakuga-toggle');
    if (!toggle || toggle.frames || typeof window.createImageBitmap !== 'function') return;
    var load = function () {
      var frames = document.createElement('script');
      frames.src = 'frames.js';
      frames.onload = function () {
        if (typeof window.SurfaceFrames !== 'string') return;
        toggle.decode = decoded;
        toggle.frames = { all: window.SurfaceFrames };
        toggle.warm();
      };
      document.head.appendChild(frames);
    };
    if (typeof window.requestIdleCallback === 'function')
      window.requestIdleCallback(load, { timeout: FRAMES_WITHIN_MS });
    else window.setTimeout(load, FRAMES_WITHIN_MS);
  }

  function ready(capabilities) {
    painted();
    el('shutter').removeAttribute('disabled');
    if (capabilities.zoom) el('zoom').removeAttribute('hidden');
    if (capabilities.torch) el('torch').removeAttribute('hidden');
    say('');
    show('ready');
    if (capabilities.stream !== true) return vision('unavailable');
    el('objects').removeAttribute('hidden');
    if (Array.isArray(capabilities.show)) {
      state.show = {};
      capabilities.show.forEach(function (category) {
        state.show[category] = true;
      });
    }
    if (NAMES.indexOf(capabilities.names) >= 0 && window.SurfaceNames) {
      named(capabilities.names);
      el('names').removeAttribute('hidden');
    }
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
  el('names').addEventListener('click', nextNames);
  el('objects').addEventListener('change', function (event) {
    objects(Boolean(event.target.checked));
  });
  vision('off');
})(globalThis);
