// Переиспользуемая минимальная DOM-заглушка для запуска state.js в Node (анализ/симуляции/тесты).
// Не влияет на игру: используется только тестовыми скриптами.

function makeClassList() {
  const set = new Set();
  return {
    add(...c) { c.forEach(x => set.add(x)); },
    remove(...c) { c.forEach(x => set.delete(x)); },
    toggle(c, force) {
      if (force === undefined) { if (set.has(c)) set.delete(c); else set.add(c); }
      else if (force) set.add(c); else set.delete(c);
      return set.has(c);
    },
    contains(c) { return set.has(c); },
  };
}

class El {
  constructor(tag = 'div') {
    this.tagName = String(tag).toUpperCase();
    this.children = [];
    this.classList = makeClassList();
    this.style = {};
    this.dataset = {};
    this.attributes = {};
    this.listeners = {};
    this._html = '';
    this._text = '';
    this.disabled = false;
    this.inert = false;
    this.title = '';
    this.tabIndex = -1;
    this.scrollLeft = 0;
    this.scrollTop = 0;
    this.scrollWidth = 0;
    this.scrollHeight = 0;
    this.offsetLeft = 0;
    this.offsetTop = 0;
    this.offsetWidth = 0;
  }
  get innerHTML() { return this._html; }
  set innerHTML(v) { this._html = String(v); if (v === '') this.children = []; }
  get textContent() { return this._text; }
  set textContent(v) { this._text = String(v); }
  appendChild(c) { this.children.push(c); return c; }
  insertAdjacentHTML() {}
  addEventListener(type, fn) { (this.listeners[type] = this.listeners[type] || []).push(fn); }
  setAttribute(k, v) { this.attributes[k] = v; }
  getBoundingClientRect() { return { left: 0, top: 0, right: 10, bottom: 10, width: 10, height: 10 }; }
  focus() {}
  click() {}
  querySelectorAll() { return []; }
  closest() { return null; }
}

let saveStore = {};
let domInstalled = false;

// Ставит глобальные document/window/localStorage. save — объект сохранения (или null).
export function installDomStub(save = null) {
  saveStore = save ? { pyat_save: JSON.stringify(save) } : {};
  const elements = new Map();
  const docListeners = {};
  globalThis.document = {
    documentElement: { style: { setProperty() {} } },
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, new El('div'));
      return elements.get(id);
    },
    createElement(tag) { return new El(tag); },
    querySelectorAll() { return { forEach() {} }; },
    addEventListener(type, fn) { (docListeners[type] = docListeners[type] || []).push(fn); },
    _listeners: docListeners,
  };
  globalThis.window = {
    innerWidth: 1280, innerHeight: 800, devicePixelRatio: 1,
    matchMedia: () => ({ matches: false }),
    addEventListener() {},
  };
  globalThis.requestAnimationFrame = () => 0;
  // Анимационные паузы endTurn не нужны: выполняем колбэки сразу
  globalThis.setTimeout = (fn) => { fn(); return 0; };
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem(k) { return Object.prototype.hasOwnProperty.call(saveStore, k) ? saveStore[k] : null; },
      setItem(k, v) { saveStore[k] = String(v); },
      removeItem(k) { delete saveStore[k]; },
    },
  });
  domInstalled = true;
}

// Читает текущее сохранение из заглушки localStorage (как оно записано saveMeta)
export function readStoredSave() {
  const raw = saveStore.pyat_save;
  return raw ? JSON.parse(raw) : null;
}

// Отправляет событие document (keydown/click) подписчикам bindUI — для проверки клавиш и Escape.
export function dispatchDocumentEvent(type, extra = {}) {
  const list = (globalThis.document._listeners && globalThis.document._listeners[type]) || [];
  const ev = {
    defaultPrevented: false, target: null,
    preventDefault() { this.defaultPrevented = true; },
    stopPropagation() {},
    ...extra,
  };
  for (const fn of list) fn(ev);
  return ev;
}

// Элементы-оверлеи в реальной разметке изначально скрыты классом hidden.
export function hideOverlayElements(ids) {
  for (const id of ids) globalThis.document.getElementById(id).classList.add('hidden');
}

// Загружает свежую копию state.js. tag различает экземпляры модуля (имитация перезагрузки страницы).
export async function loadStateModule(tag = '') {
  if (!domInstalled) installDomStub();
  const url = new URL('../src/game/state.js' + (tag ? `?${tag}` : ''), import.meta.url);
  return import(url.href);
}
