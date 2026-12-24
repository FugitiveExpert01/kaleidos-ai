/* Page logic. Each [data-plate] element marks where a picture sits in the layout;
   PLATES says what the points do there. The engine loads after the text is readable,
   and every plate has a plain <img> for browsers without a GPU or with reduced motion. */
const root = document.documentElement;
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const ramp = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const phone = matchMedia('(max-width: 820px)');

/* The Brightleaf spec ad: real cut lengths, and the camera moves from its shot list. */
const SHOTS = [
  { slot: 1, secs: 3, img: 'shot-1', ground: '#2b1d13', ink: '#f7ead7', text: 'Low sun over the rooftops, iced coffee on the sill.', move: 'Slow push in', cam: (t) => [0.05 - t * 0.09, 0, -t * 0.42] },
  { slot: 2, secs: 3, img: 'shot-2', ground: '#3a2817', ink: '#f7ead7', text: 'Oat milk pours into cold brew over ice.', move: 'Macro with a slight drift', cam: (t) => [-0.16 + t * 0.32, 0.02, -0.05] },
  { slot: 3, secs: 2.5, img: 'shot-3', ground: '#cdd9e3', ink: '#1c242b', text: 'The day kicks in and the light turns cool and bright.', move: 'Tracking past the can', cam: (t) => [0.3 - t * 0.5, 0.03, -0.06 - t * 0.08] },
  { slot: 4, secs: 3.5, img: 'shot-4', ground: '#dcbb95', ink: '#2a180b', text: 'Hero shot, with condensation running down the can.', move: 'Slow push in, label to camera', cam: (t) => [-0.12 + t * 0.12, 0, -t * 0.36] },
  { slot: 5, secs: 3, img: 'shot-5', ground: '#291b12', ink: '#f7ead7', text: 'End card, set as graphics so the type stays sharp.', move: 'Locked off', cam: () => [0, 0, 0] },
];
const TOTAL = SHOTS.reduce((s, x) => s + x.secs, 0);

const ad = { time: 0, playing: true, shot: -1 };
let compare = 0.5;
let processAt = 0;
let started = 0; // seconds since the engine drew its first frame

const PLATES = {
  hero: () => ({
    slot: 0,
    noise: 1 - ramp(0.5, 2.3, started),
    fray: phone.matches ? [0, 0, 0.12, 0.34] : [0.34, 0, 0, 0],
    cam: [Math.sin(started * 0.22) * 0.05, Math.cos(started * 0.17) * 0.02, -0.03 + Math.sin(started * 0.13) * 0.03],
  }),
  ad: () => {
    const { shot, local } = shotAt(ad.time);
    const s = SHOTS[shot];
    return { slot: s.slot, noise: 0, kick: 0.5, cut: 0.75, cam: s.cam(local), sway: 0.4 };
  },
  process: () => {
    const p = processAt;
    const push = ramp(2.45, 3.6, p);
    return {
      slot: 6, noise: 1 - ramp(0.35, 0.95, p),
      mix: { to: 7, blend: ramp(1.4, 2.1, p), order: [0.3, 0, 0.7], kick: 0.5 },
      fray: phone.matches ? [0, 0, 0, 0.2] : [0, 0, 0, 0],
      cam: [push * 0.16 - 0.04, push * 0.02, -push * 0.72],
    };
  },
  compare: () => ({
    slot: 6, noise: 1 - ramp(0.2, 1.6, started),
    mix: { to: 7, blend: compare, order: [0.03, 0.97, 0], kick: 0.32, still: true },
    cam: [Math.sin(started * 0.3) * 0.09, 0.01, -0.04], sway: 1.4,
  }),
  mark: () => ({ slot: 8, noise: 0, kick: 1, cam: [0, 0, 0], sway: 2.2 }),
};

function shotAt(time) {
  let t = time;
  for (let i = 0; i < SHOTS.length; i++) {
    if (t < SHOTS[i].secs || i === SHOTS.length - 1) return { shot: i, local: clamp(t / SHOTS[i].secs) };
    t -= SHOTS[i].secs;
  }
}

/* The page takes its colour from the picture on screen. */
let groundNow = '';
function setGround(ground, ink) {
  if (ground + ink === groundNow) return;
  groundNow = ground + ink;
  root.style.setProperty('--ground', ground);
  root.style.setProperty('--ink', ink);
}

const bands = $$('[data-band]').map((el) => ({ el, ground: el.style.getPropertyValue('--ground'), ink: el.style.getPropertyValue('--ink') }));
const steps = $$('.steps > li');
const processEl = $('.process');

function layout() {
  const mid = innerHeight * 0.55;
  if (processEl) {
    const r = processEl.getBoundingClientRect();
    processAt = clamp((innerHeight * 0.5 - r.top) / r.height) * steps.length;
    const on = clamp(Math.floor(processAt), 0, steps.length - 1);
    steps.forEach((li, i) => li.classList.toggle('on', i === on));
  }
  const band = bands.find(({ el }) => { const r = el.getBoundingClientRect(); return r.top <= mid && r.bottom > mid; });
  if (!band) return;
  if (band.el.id === 'work') {
    const s = SHOTS[Math.max(ad.shot, 0)];
    setGround(s.ground, s.ink);
  } else if (band.el === processEl) {
    const t = ramp(1.4, 2.1, processAt) > 0.5;
    setGround(t ? '#121a12' : band.ground, t ? '#eef3ea' : band.ink);
  } else setGround(band.ground, band.ink);
}
addEventListener('scroll', layout, { passive: true });
addEventListener('resize', layout);

/* Header: out of the way going down, back when you scroll up. */
const header = $('header.site');
let lastY = scrollY;
addEventListener('scroll', () => {
  const y = scrollY;
  if (Math.abs(y - lastY) < 6) return;
  header.classList.toggle('away', y > lastY && y > 200 && !header.contains(document.activeElement));
  header.classList.toggle('solid', y > 80);
  lastY = y;
}, { passive: true });

/* The ad player. It works with or without the points. */
const player = $('.player');
if (player) {
  const track = $('.track', player), head = $('.head', player), clock = $('.clock', player);
  const range = $('input', track), button = $('.play', player), img = $('#work [data-plate] img');
  track.style.gridTemplateColumns = SHOTS.map((s) => `${s.secs}fr`).join(' ');
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) ad.playing = false;

  ad.draw = () => {
    const { shot } = shotAt(ad.time);
    head.style.transform = `translateX(${(ad.time / TOTAL) * track.clientWidth}px)`;
    clock.textContent = `${ad.time.toFixed(1)} s`;
    if (document.activeElement !== range || ad.playing) range.value = ad.time;
    if (shot === ad.shot) return;
    ad.shot = shot;
    const s = SHOTS[shot];
    $('.shot-text', player).textContent = s.text;
    $('.shot-move', player).textContent = s.move;
    range.setAttribute('aria-valuetext', `Shot ${shot + 1} of ${SHOTS.length}. ${s.text}`);
    img.src = `assets/stills/${s.img}.webp`;
    img.alt = s.text;
    $$('i', track).forEach((el, i) => el.classList.toggle('on', i === shot));
    layout();
  };
  ad.set = (playing) => {
    ad.playing = playing;
    button.textContent = playing ? 'Pause' : 'Play';
  };
  range.max = TOTAL;
  range.addEventListener('input', () => { ad.time = Math.min(Number(range.value), TOTAL - 0.01); ad.set(false); ad.draw(); });
  button.addEventListener('click', () => ad.set(!ad.playing));
  ad.set(ad.playing);
  ad.draw();

  const inView = () => { const r = $('#work [data-plate]').getBoundingClientRect(); return r.top < innerHeight * 0.75 && r.bottom > innerHeight * 0.25; };
  let last = performance.now();
  const tick = (now) => {
    const dt = Math.min((now - last) / 1000, 0.1);
    last = now;
    if (ad.playing && !document.hidden && inView()) { ad.time = (ad.time + dt) % TOTAL; ad.draw(); }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

/* Before and after, on the 3D2AI page. */
const wipe = $('#wipe');
if (wipe) {
  const box = wipe.closest('[data-plate]');
  const set = () => { compare = wipe.value / 100; box.style.setProperty('--cut', `${wipe.value}%`); };
  wipe.addEventListener('input', set);
  set();
}

/* The reel only contacts Vimeo once someone presses play. */
const dialog = $('#reel-player');
if (dialog) {
  $$('[data-reel]').forEach((a) => a.addEventListener('click', (e) => {
    if (e.metaKey || e.ctrlKey || !dialog.showModal) return;
    e.preventDefault();
    const frame = document.createElement('iframe');
    frame.src = 'https://player.vimeo.com/video/1185087327?autoplay=1&dnt=1';
    frame.allow = 'autoplay; fullscreen; picture-in-picture';
    frame.title = 'Latentiq showreel 2026';
    $('.frame', dialog).replaceChildren(frame);
    dialog.showModal();
  }));
  dialog.addEventListener('close', () => $('.frame', dialog).replaceChildren());
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });
}

/* Contact form: writes the email in the visitor's own mail app. */
const form = $('#brief');
if (form) {
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(form));
    const body = [
      v.message, '',
      v.length && `Length and formats: ${v.length}`,
      v.date && `Goes live: ${v.date}`, '',
      v.name, v.company,
    ].filter((x) => x === '' || x).join('\n');
    const subject = `Video ad for ${v.company || v.name}`;
    location.href = `mailto:emile@latentiq.co.uk?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    $('#brief-status').textContent = 'Your email app should open with the brief filled in. If nothing opens, copy the address above and write to us directly.';
  });
}
$$('[data-copy]').forEach((b) => b.addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(b.dataset.copy); b.textContent = 'Copied'; } catch { b.textContent = 'Press and hold to copy'; }
  setTimeout(() => { b.textContent = 'Copy address'; }, 2000);
}));

layout();

/* ---- Points ---- */
const plates = $$('[data-plate]').map((el) => ({ el, name: el.dataset.plate }));
if (root.classList.contains('gl') && plates.length) boot().catch(stills);

function stills(err) {
  console.warn('Points are off, showing stills instead.', err || '');
  root.classList.remove('gl', 'live');
  $('#engine-credit')?.replaceChildren();
}

async function boot(webgl = false) {
  const { createEngine } = await import('./engine.js');
  let running = true, timer;
  const engine = await createEngine($('#points'), {
    webgl,
    // WebGPU can fail after a good start (old drivers mostly). Try WebGL on a fresh canvas, then stills.
    onLost(wasWebGPU) {
      running = false;
      clearInterval(timer);
      if (!wasWebGPU) return stills();
      const old = $('#points');
      old.replaceWith(old.cloneNode());
      setTimeout(() => boot(true).catch(stills), 800); // the browser's GPU process may be restarting
    },
  });
  const { u } = engine;
  root.classList.add('live');
  const credit = $('#engine-credit');
  const say = () => { if (credit) credit.textContent = `Pictures on this page are ${engine.points.toLocaleString('en-GB')} points, drawn live with ${engine.webgpu ? 'WebGPU' : 'WebGL'}.`; };
  say();
  timer = setInterval(say, 4000);

  const mouse = { x: 0, y: 0, px: 0, py: 0, sx: 0, sy: 0, heat: 0 };
  addEventListener('pointermove', (e) => { mouse.x = e.clientX; mouse.y = e.clientY; }, { passive: true });
  addEventListener('pointerdown', (e) => { mouse.x = mouse.px = e.clientX; mouse.y = mouse.py = e.clientY; }, { passive: true });

  let current = null, from = null, rectT = 1;   // which plate, and the glide between plates
  let a = 0, b = 0, cutT = 1, cutLen = 1, cutKick = 0.6; // which picture, and the change-over
  let last = performance.now();
  const cam = { x: 0, y: 0, z: 0 };
  let rect = null;

  const nearest = () => {
    let best = null, score = Infinity;
    for (const p of plates) {
      const r = p.el.getBoundingClientRect();
      if (!r.width) continue;
      const gap = Math.max(r.top - innerHeight * 0.5, innerHeight * 0.5 - r.bottom, 0) + Math.abs(r.top + r.height / 2 - innerHeight / 2) * 0.01;
      if (gap < score) { score = gap; best = p; }
    }
    return best;
  };

  function draw(now) {
    if (!running) return;
    requestAnimationFrame(draw);
    const dt = Math.min((now - last) / 1000, 0.1);
    last = now;
    started += Math.min(dt, 0.05);

    const plate = nearest();
    if (!plate) return;
    if (plate !== current) {
      if (current) { from = rect; rectT = 0; }
      current = plate;
    }
    const s = PLATES[plate.name]();
    const r = plate.el.getBoundingClientRect();
    rectT = Math.min(1, rectT + dt / 1.3);
    const g = ramp(0, 1, rectT);
    const lerp = (x, y) => x + (y - x) * g;
    rect = from && rectT < 1
      ? { left: lerp(from.left, r.left), top: lerp(from.top, r.top), width: lerp(from.width, r.width), height: lerp(from.height, r.height) }
      : { left: r.left, top: r.top, width: r.width, height: r.height };

    const want = s.mix && s.mix.blend > 0.5 ? s.mix.to : s.slot;
    const known = b === want || (s.mix && (b === s.mix.to || b === s.slot));
    if (!known) {
      a = b; b = want; cutT = 0;
      cutLen = rectT < 1 ? 1.2 : s.cut || 1.1;
      cutKick = rectT < 1 ? 1 : s.kick ?? 0.6;
    }
    cutT = Math.min(1, cutT + dt / cutLen);
    if (s.mix && cutT >= 1) {
      b = want;
      u.a.value = s.slot; u.b.value = s.mix.to; u.blend.value = s.mix.blend;
      u.order.value.set(...s.mix.order); u.kick.value = s.mix.kick;
    } else {
      u.a.value = a; u.b.value = b; u.blend.value = cutT;
      u.order.value.set(1, 0, 0); u.kick.value = cutKick;
    }
    engine.range('rangeA', u.a.value);
    engine.range('rangeB', u.b.value);
    u.noise.value = s.noise;
    u.fray.value.set(...(s.fray || [0, 0, 0, 0]));

    // Pointer: moving fast heats the brush, and the picture falls back to noise under it.
    const dx = mouse.x - mouse.px, dy = mouse.y - mouse.py;
    mouse.px = mouse.x; mouse.py = mouse.y;
    mouse.heat = Math.min(1, mouse.heat * Math.exp(-dt * 7) + Math.hypot(dx, dy) / 90);
    u.brush.value = s.mix?.still ? 0 : mouse.heat;
    u.pointer.value.set((mouse.x - rect.left) / rect.width, (mouse.y - rect.top) / rect.height);
    u.push.value.set(clamp(dx / 30, -1, 1), clamp(-dy / 30, -1, 1));

    const ease = 1 - Math.exp(-dt * 3.5), sway = s.sway ?? 1;
    mouse.sx += (((mouse.x || innerWidth / 2) / innerWidth - 0.5) - mouse.sx) * ease;
    mouse.sy += (((mouse.y || innerHeight / 2) / innerHeight - 0.5) - mouse.sy) * ease;
    const camEase = cutT < 0.3 ? 1 - Math.exp(-dt * 14) : 1 - Math.exp(-dt * 7);
    cam.x += (s.cam[0] + mouse.sx * 0.12 * sway - cam.x) * camEase;
    cam.y += (s.cam[1] - mouse.sy * 0.06 * sway - cam.y) * camEase;
    cam.z += (s.cam[2] - cam.z) * camEase;
    engine.frame(dt, rect, cam);
  }
  requestAnimationFrame(draw);
}
