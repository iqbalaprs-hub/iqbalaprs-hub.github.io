// Parallax for the portfolio.
// 1. Project art: devices and labels drift at different speeds while a card scrolls past (plain CSS transforms).
// 2. About portrait: a 2.5D Three.js scene (colour light at the back, the photo cut-out in the middle, two bokeh
//    lights at the front). Mouse moves the layers by depth and scrolling makes them drift apart. three.js loads
//    only when the portrait comes near the screen; without WebGL the plain photo stays.
// Both stay still when the Pause button or prefers-reduced-motion asks for no motion.
const root = document.documentElement;
const still = () => root.dataset.motion === 'off' || matchMedia('(prefers-reduced-motion: reduce)').matches;
const kicks = [];
new MutationObserver(() => kicks.forEach(k => k())).observe(root, { attributes: true, attributeFilter: ['data-motion'] });

// ---------- 1. project art ----------
const arts = [...document.querySelectorAll('.proj-art.art')];
let dq = 0;
function drift() {
  dq = 0;
  const vh = innerHeight, off = still();
  for (const a of arts) {
    const r = a.getBoundingClientRect();
    if (r.bottom < -100 || r.top > vh + 100) continue;
    const p = Math.max(-1, Math.min(1, (vh / 2 - (r.top + r.height / 2)) / (vh / 2 + r.height / 2)));
    a.style.setProperty('--sp', off ? '0' : p.toFixed(3));
  }
}
const kickDrift = () => { if (!dq) dq = requestAnimationFrame(drift); };
addEventListener('scroll', kickDrift, { passive: true });
addEventListener('resize', kickDrift);
kicks.push(kickDrift);
drift();

// ---------- 2. About portrait ----------
const box = document.querySelector('.portrait');
if (box && 'IntersectionObserver' in window) {
  const io = new IntersectionObserver(es => {
    if (es.some(e => e.isIntersecting)) { io.disconnect(); portrait().catch(() => {}); }
  }, { rootMargin: '400px' });
  io.observe(box);
}

async function portrait() {
  const THREE = await import('https://esm.sh/three@0.162.0');
  const img = box.querySelector('img');
  await img.decode().catch(() => {});
  if (!img.naturalWidth) return;

  const canvas = document.createElement('canvas');
  canvas.className = 'p3d';
  canvas.setAttribute('aria-hidden', 'true');
  let renderer;
  try { renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true }); } catch (e) { return; }
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 100);
  camera.position.z = 5;

  const tex = (w, h, draw) => {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    draw(c.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  };
  const layer = (map, order, opts = {}) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, depthTest: false, ...opts }));
    m.renderOrder = order; scene.add(m); return m;
  };

  // back: the two colour lights the CSS background drew
  const bg = layer(tex(512, 640, (g, w, h) => {
    for (const [x, y, a, c] of [[0.3, 0.25, 0.55, '125,166,227'], [0.8, 0.8, 0.45, '225,76,46']]) {
      const gr = g.createRadialGradient(x * w, y * h, 0, x * w, y * h, 0.62 * w);
      gr.addColorStop(0, `rgba(${c},${a})`); gr.addColorStop(1, `rgba(${c},0)`);
      g.fillStyle = gr; g.fillRect(0, 0, w, h);
    }
  }), 0);

  // middle: the photo with the same soft shadow and bottom fade as the CSS version
  const PAD = 48, IW = img.naturalWidth, IH = img.naturalHeight;
  const photo = layer(tex(IW + PAD * 2, IH + PAD * 2, (g) => {
    g.shadowColor = 'rgba(0,0,0,.18)'; g.shadowBlur = 30; g.shadowOffsetY = 20;
    g.drawImage(img, PAD, PAD, IW, IH);
    g.globalCompositeOperation = 'destination-in'; g.shadowColor = 'transparent';
    const f = g.createLinearGradient(0, PAD + IH * 0.8, 0, PAD + IH);
    f.addColorStop(0, '#000'); f.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = f; g.fillRect(0, 0, IW + PAD * 2, IH + PAD * 2);
  }), 1);

  // front: two blurred lights
  const glow = tex(128, 128, (g, w) => {
    const gr = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, w, w);
  });
  const b1 = layer(glow, 2, { color: 0x7DA6E3, opacity: 0.55 });
  const b2 = layer(glow, 3, { color: 0xFFB38A, opacity: 0.5 });

  // per layer: mouse factor, scroll drift x/y (world units), and a function placing it for the current view size
  const layers = [
    [bg, 0.06, 0, 0.06, (w, h) => [w * 1.25, h * 1.25, 0, 0]],
    [photo, 0.18, 0, 0.16, (w, h) => { const s = 0.94 * h / IH, pw = (IW + PAD * 2) * s, ph = (IH + PAD * 2) * s; return [pw, ph, 0, -h / 2 - PAD * s + ph / 2]; }],
    [b1, 0.38, -0.3, 0.3, (w, h) => [h * 0.34, h * 0.34, -w * 0.3, h * 0.22]],
    [b2, 0.3, 0.3, -0.15, (w, h) => [h * 0.22, h * 0.22, w * 0.34, -h * 0.12]],
  ];
  const base = new Map();
  function fit() {
    const W = box.clientWidth, H = box.clientHeight;
    if (!W || !H) return;
    renderer.setSize(W, H, false);
    camera.aspect = W / H; camera.updateProjectionMatrix();
    const vh = 2 * camera.position.z * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)), vw = vh * camera.aspect;
    for (const [m, , , , place] of layers) { const [w, h, x, y] = place(vw, vh); m.scale.set(w, h, 1); base.set(m, [x, y]); }
  }

  let tX = 0, tY = 0, cX = 0, cY = 0, sp = 0, ssp = 0, seen = false, raf = 0;
  function scrollProg() {
    const r = box.getBoundingClientRect(), vh = innerHeight;
    sp = Math.max(-1.4, Math.min(1.4, (vh / 2 - (r.top + r.height / 2)) / (vh / 2 + r.height / 2)));
  }
  function frame() {
    raf = 0;
    const off = still();
    if (off) { cX = cY = ssp = 0; }
    else { cX += (tX - cX) * 0.065; cY += (tY - cY) * 0.065; ssp += (sp - ssp) * 0.06; }
    camera.rotation.y = cX * 0.035; camera.rotation.x = cY * 0.025;
    for (const [m, f, fx, fy] of layers) { const [x, y] = base.get(m); m.position.set(x + cX * f + fx * ssp, y + cY * f + fy * ssp, 0); }
    renderer.render(scene, camera);
    const moving = Math.abs(tX - cX) + Math.abs(tY - cY) + Math.abs(sp - ssp) > 0.002;
    if (!off && seen && moving) raf = requestAnimationFrame(frame);
  }
  const kick = () => { if (!raf) raf = requestAnimationFrame(frame); };

  box.insertBefore(canvas, box.querySelector('.stamp'));
  fit(); scrollProg(); ssp = sp; frame();
  box.classList.add('on3d');

  addEventListener('mousemove', e => { tX = (e.clientX / innerWidth - 0.5) * 2; tY = -(e.clientY / innerHeight - 0.5) * 2; if (seen) kick(); }, { passive: true });
  addEventListener('scroll', () => { scrollProg(); if (seen) kick(); }, { passive: true });
  new ResizeObserver(() => { fit(); kick(); }).observe(box);
  new IntersectionObserver(es => { seen = es[0].isIntersecting; if (seen) { scrollProg(); kick(); } }).observe(box);
  kicks.push(kick);
}
