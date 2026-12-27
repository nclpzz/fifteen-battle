// Начало и длительность в секундах внутри audio/arcade.wav.
// Между эффектами оставлено 30 мс тишины.
const clips = {
  move0: [0.00, 0.21],
  move1: [0.24, 0.19],
  move2: [0.46, 0.22],
  swap: [0.71, 0.30],
  hit0: [1.04, 0.34],
  hit1: [1.41, 0.38],
  crit: [1.82, 0.51],
  enemy: [2.36, 0.40],
  block: [2.79, 0.38],
  miss: [3.20, 0.31],
  heal: [3.54, 0.75],
  ice: [4.32, 0.68],
  trap: [5.03, 0.24],
  web: [5.30, 0.52],
  reflect: [5.85, 0.49],
  coin: [6.37, 0.35],
  smith: [6.75, 0.59],
  turnEnd: [7.37, 0.38],
  win: [7.78, 1.72],
  lose: [9.53, 1.97],
  poison: [11.53, 0.87],
  'boost-charge': [12.43, 0.37],
  'boost-done': [12.83, 0.78],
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
  let context, effectsFile, effects, music, loop;
  let musicOffset = 0;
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

  function startMusic(buffer) {
    if (!buffer || loop || !audible()) return;
    const source = context.createBufferSource();
    const volume = context.createGain();
    source.buffer = buffer;
    source.loop = true;
    source.connect(volume);
    volume.connect(context.destination);
    volume.gain.setValueAtTime(0, context.currentTime);
    volume.gain.linearRampToValueAtTime(0.087, context.currentTime + 1.5);
    const startedAt = context.currentTime;
    source.start(startedAt, musicOffset);
    loop = { source, volume, startedAt };
  }

  function silence() {
    generation++;
    for (const source of playing) source.stop();
    playing.clear();
    if (loop) {
      const now = context.currentTime;
      // После паузы продолжаем с того же такта.
      musicOffset = (musicOffset + now - loop.startedAt) % loop.source.buffer.duration;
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
      effects = decode(effectsFile ?? loadFile('arcade.wav'));
      music = decode(loadFile('castle.mp3'));
      music.then(startMusic);
    }
    if (context.state === 'suspended' || context.state === 'interrupted') {
      context.resume().catch(() => {});
    }
  }

  function sync() {
    if (!audible()) return silence();
    if (context) music.then(startMusic);
  }

  function bind() {
    if (!window.AudioContext && !window.webkitAudioContext) return;
    if (isEnabled()) effectsFile ??= loadFile('arcade.wav');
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
