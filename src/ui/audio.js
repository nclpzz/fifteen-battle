// Начало и длительность в секундах внутри audio/effects.wav.
// Между эффектами оставлено 30 мс тишины.
const clips = {
  move0: [0.00, 0.33],
  move1: [0.36, 0.33],
  move2: [0.72, 0.33],
  swap: [1.08, 1.30],
  hit0: [2.41, 0.41],
  hit1: [2.85, 0.71],
  crit: [3.59, 0.90],
  enemy: [4.52, 0.57],
  block: [5.12, 0.70],
  miss: [5.85, 0.26],
  poison: [6.14, 0.87],
  heal: [7.04, 1.40],
  ice: [8.47, 1.00],
  trap: [9.50, 0.37],
  web: [9.90, 0.73],
  reflect: [10.66, 1.25],
  coin: [11.94, 0.52],
  smith: [12.49, 0.96],
  'boost-charge': [13.48, 0.37],
  'boost-done': [13.88, 0.78],
  turnEnd: [14.69, 1.67],
  win: [16.39, 3.18],
  lose: [19.60, 1.92],
};

async function loadFile(name) {
  try {
    const response = await fetch(new URL('../../audio/' + name, import.meta.url));
    if (response.ok) return await response.arrayBuffer();
  } catch {
    // Игра работает и при недоступных аудиофайлах.
  }
  return null;
}

export function createGameAudio(isEnabled) {
  let context, effectsFile, effects, ambience, loop;
  let generation = 0;
  let moves = 0, hits = 0;
  const playing = new Set();
  const audible = () => isEnabled() && !document.hidden;

  async function decode(file) {
    const bytes = await file;
    if (!bytes) return null;
    try {
      return await context.decodeAudioData(bytes);
    } catch {
      return null;
    }
  }

  function startAmbience(buffer) {
    if (!buffer || loop || !audible()) return;
    const source = context.createBufferSource();
    const volume = context.createGain();
    source.buffer = buffer;
    source.loop = true;
    source.connect(volume);
    volume.connect(context.destination);
    volume.gain.setValueAtTime(0, context.currentTime);
    volume.gain.linearRampToValueAtTime(0.075, context.currentTime + 1.5);
    source.start(context.currentTime);
    loop = { source, volume };
  }

  function silence() {
    generation++;
    for (const source of playing) source.stop();
    playing.clear();
    if (loop) {
      const now = context.currentTime;
      loop.volume.gain.cancelScheduledValues(now);
      loop.volume.gain.setTargetAtTime(0, now, 0.008);
      loop.source.stop(now + 0.04);
      loop = null;
    }
  }

  // Браузер разрешает запуск Web Audio после первого действия игрока.
  function activate() {
    if (!audible()) return;
    if (!context) {
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (!Audio) return;
      try {
        context = new Audio();
      } catch {
        return;
      }
      effects = decode(effectsFile ?? loadFile('effects.wav'));
      ambience = decode(loadFile('keep.mp3'));
      ambience.then(startAmbience);
    }
    if (context.state === 'suspended' || context.state === 'interrupted') {
      context.resume().catch(() => {});
    }
  }

  function sync() {
    if (!audible()) return silence();
    if (context) ambience.then(startAmbience);
  }

  function bind() {
    if (!window.AudioContext && !window.webkitAudioContext) return;
    if (isEnabled()) effectsFile ??= loadFile('effects.wav');
    document.addEventListener('pointerdown', activate, true);
    document.addEventListener('keydown', activate, true);
    document.addEventListener('visibilitychange', sync);
  }

  async function play(name, { delay = 0, step = 0 } = {}) {
    if (!audible()) return;
    activate();
    if (!context) return;
    const ticket = generation;
    const when = context.currentTime + Math.max(0, delay);
    const buffer = await effects;
    if (!buffer || ticket !== generation || !audible() || context.currentTime - when > 0.2) return;

    // Чередование записей не расходует случайные числа боя.
    let key = name;
    if (name === 'move') key += moves++ % 3;
    if (name === 'hit') key += hits++ % 2;
    if (!Object.hasOwn(clips, key)) return;
    const [offset, duration] = clips[key];
    const source = context.createBufferSource();
    source.buffer = buffer;
    if (name === 'boost-charge') source.playbackRate.value = 2 ** (step / 4);
    if (name === 'move') source.playbackRate.value = 0.94;
    source.connect(context.destination);
    source.onended = () => playing.delete(source);
    playing.add(source);
    source.start(Math.max(context.currentTime, when), offset, duration);
  }

  return { bind, sync, play };
}
