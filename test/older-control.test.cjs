/**
 * Offline checks for the Chat "load earlier" control adapter.
 *
 * Loads client.js in a VM, exposes its internal helpers for this test only, and
 * runs them against small fake DOM shapes matching DSH 0.2.x (one label) and
 * 0.3.0 (five spans with aria-hidden state markers).
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'client.js'), 'utf8');
const marker = /    return \{\r?\n      inject: \['slots', 'locale'\],/;
if (!marker.test(source)) throw new Error('test marker not found in client.js');
const instrumented = source.replace(
  marker,
  "    return {\n      __test: { visibleOlderLabel, olderControlState, hasOlderControl, findOlderControl },\n      inject: ['slots', 'locale'],",
);

function buttonFrom({ texts, visibleIndex, disabled, legacy }) {
  const spans = legacy ? [] : texts.map((text, index) => ({
    textContent: text,
    getAttribute: (name) => (name === 'aria-hidden' ? (index === visibleIndex ? 'false' : 'true') : null),
  }));
  const button = {
    disabled: Boolean(disabled),
    textContent: texts.join(''),
    querySelectorAll: (selector) => (selector === ':scope > span' ? spans : []),
    getAttribute: () => null,
  };
  return button;
}

function scopeWith({ control, native }) {
  const scope = {
    querySelector(selector) {
      if (selector === '[data-chat-history] button') return native && control ? control : null;
      return null;
    },
    querySelectorAll(selector) {
      if (selector === 'button') return control ? [control] : [];
      return [];
    },
  };
  return scope;
}

function load(control, native) {
  let captured = null;
  const sandbox = {
    window: {
      __ModuleLoader__: {
        load(spec) {
          captured = spec;
        },
      },
      setTimeout,
      clearTimeout,
      requestAnimationFrame: (fn) => setTimeout(fn, 0),
      cancelAnimationFrame: (id) => clearTimeout(id),
    },
    document: {
      querySelector: (selector) => (selector === '[data-conversation-scroll]' ? scopeWith({ control, native }) : null),
    },
    console,
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(instrumented, sandbox, { filename: 'client.js' });
  const mod = captured.factory(() => ({ createElement: () => null }));
  return mod.__test;
}

let failed = 0;
function check(name, actual, expected) {
  const ok = actual === expected;
  if (!ok) failed += 1;
  console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : ` (got ${JSON.stringify(actual)}, want ${JSON.stringify(expected)})`));
}

const states = ['加载更早', '正在加载', '正在处理', '重新加载', '已到会话开头'];

for (const [visibleIndex, expected] of [[0, 'more'], [1, 'loading'], [2, 'processing'], [3, 'error'], [4, 'start']]) {
  const button = buttonFrom({ texts: states, visibleIndex, disabled: visibleIndex === 4, legacy: false });
  const t = load(button, true);
  check(`0.3.0 state span ${visibleIndex} -> ${expected}`, t.olderControlState(button), expected);
  check(`0.3.0 findOlderControl indexes native control (state ${visibleIndex})`, t.findOlderControl() === button, true);
  check(`0.3.0 hasOlderControl (state ${visibleIndex})`, t.hasOlderControl(), expected !== 'start');
}

{
  const button = buttonFrom({ texts: ['加载更早'], visibleIndex: 0, disabled: false, legacy: true });
  const t = load(button, false);
  check('0.2.x legacy label -> more', t.olderControlState(button), 'more');
  check('0.2.x findOlderControl finds legacy button', t.findOlderControl() === button, true);
}
{
  const button = buttonFrom({ texts: ['Load earlier'], visibleIndex: 0, disabled: false, legacy: true });
  const t = load(button, false);
  check('0.2.x English legacy label -> more', t.olderControlState(button), 'more');
}
{
  const button = buttonFrom({ texts: ['加载中'], visibleIndex: 0, disabled: true, legacy: true });
  const t = load(button, false);
  check('0.2.x loading label -> loading', t.olderControlState(button), 'loading');
}
{
  const t = load(null, true);
  check('no control -> null', t.findOlderControl(), null);
  check('no control -> hasOlder false', t.hasOlderControl(), false);
}

if (failed > 0) {
  console.error(`${failed} check(s) failed`);
  process.exitCode = 1;
} else {
  console.log('all older-control checks passed');
}
