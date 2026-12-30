/* ============================================================
   NEXVIAN 2.0 — fx.js (theme-aware orb + interactive bg)
   ============================================================ */
(() => {
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const root = document.getElementById('app');

  const N = 560;
  const dots = Array.from({ length: N }, (_, i) => {
    const y = 1 - 2 * (i + .5) / N;
    const r = Math.sqrt(1 - y * y);
    const a = i * 2.39996;
    return [Math.cos(a) * r, y, Math.sin(a) * r];
  });

  let mx = 0, my = 0, frame, canvas;

  function themeColors() {
    const light = document.documentElement.getAttribute('data-theme') === 'light';
    return light
      ? { front: 'rgba(24,52,140,', back: 'rgba(59,124,255,', ring: 'rgba(59,124,255,.42)', glow: 'rgba(59,124,255,.18)', size: 2.2 }
      : { front: 'rgba(220,235,255,', back: 'rgba(70,130,255,', ring: 'rgba(59,124,255,.55)', glow: 'rgba(59,124,255,.22)', size: 1.8 };
  }

  function orb(c) {
    const g = c.getContext('2d');
    const t0 = performance.now();
    const draw = t => {
      if (!c.isConnected) return;
      const d = Math.min(devicePixelRatio, 2);
      const w = c.clientWidth, h = c.clientHeight;
      if (!w || !h) { frame = requestAnimationFrame(draw); return; }
      if (c.width !== Math.round(w * d) || c.height !== Math.round(h * d)) {
        c.width = Math.round(w * d);
        c.height = Math.round(h * d);
      }
      g.setTransform(d, 0, 0, d, 0, 0);
      g.clearRect(0, 0, w, h);

      const T = themeColors();
      const cx = w / 2, cy = h / 2;
      const R = Math.min(w, h) * .34;
      const time = (t - t0) / 1000;
      const a = time * .28 + mx;
      const b = .32 + my;
      const parallax = calm ? 0 : scrollY * .12;

      const grad = g.createRadialGradient(cx, cy + parallax, 0, cx, cy + parallax, R * 2);
      grad.addColorStop(0, T.glow);
      grad.addColorStop(1, 'rgba(59,124,255,0)');
      g.fillStyle = grad;
      g.fillRect(0, 0, w, h);

      for (const [x, y, z] of dots) {
        const X = x * Math.cos(a) + z * Math.sin(a);
        const Z = z * Math.cos(a) - x * Math.sin(a);
        const Y = y * Math.cos(b) - Z * Math.sin(b);
        const D = y * Math.sin(b) + Z * Math.cos(b);
        const s = 2.6 / (2.6 - D);
        const px = cx + X * R * s;
        const py = cy + Y * R * s + parallax;
        const front = D > .2;
        const base = front ? T.front : T.back;
        const alpha = (.25 + (D + 1) * .35) * (front ? 1 : .75);
        g.fillStyle = base + alpha.toFixed(2) + ')';
        const sz = T.size * Math.min(1.6, s);
        g.fillRect(px, py, sz, sz);
      }

      if (w > 220) {
        g.strokeStyle = T.ring;
        g.lineWidth = 1;
        for (const k of [1.25, 1.5]) {
          g.beginPath();
          g.ellipse(cx, cy + parallax, R * k, R * k * .30, k * .35 + mx * .45, 0, Math.PI * 2);
          g.stroke();
        }
      }

      if (!calm) frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
  }

  const seen = new IntersectionObserver(es => es.forEach(e => {
    if (e.isIntersecting) { e.target.classList.add('in'); seen.unobserve(e.target); }
  }), { rootMargin: '0px 0px -40px 0px' });

  function scan() {
    const c = document.getElementById('orb');
    if (c && c !== canvas) { cancelAnimationFrame(frame); canvas = c; orb(c); }
    if (!calm) {
      root.querySelectorAll('.card:not(.js-reveal),form.box:not(.js-reveal),.reveal:not(.js-reveal),.order-card:not(.js-reveal)').forEach(el => {
        el.classList.add('js-reveal');
        seen.observe(el);
      });
    }
  }
  new MutationObserver(scan).observe(root, { childList: true, subtree: true });
  scan();

  addEventListener('pointermove', e => {
    if (calm || e.pointerType === 'touch') return;
    mx = (e.clientX / innerWidth - .5) * 1.2;
    my = (e.clientY / innerHeight - .5) * .6;
    const card = e.target.closest?.('.card');
    if (!card) return;
    const r = card.getBoundingClientRect();
    const x = e.clientX - r.left, y = e.clientY - r.top;
    card.style.setProperty('--x', x + 'px');
    card.style.setProperty('--y', y + 'px');
    if (!card.classList.contains('line')) {
      card.style.setProperty('--ry', (x / r.width - .5) * 8 + 'deg');
      card.style.setProperty('--rx', (.5 - y / r.height) * 8 + 'deg');
    }
  });
  root.addEventListener('pointerout', e => {
    const c = e.target.closest('.card');
    if (c && !c.contains(e.relatedTarget)) { c.style.removeProperty('--rx'); c.style.removeProperty('--ry'); }
  });

  const prog = document.getElementById('progress');
  addEventListener('scroll', () => {
    const max = Math.max(1, document.body.scrollHeight - innerHeight);
    prog.style.transform = `scaleX(${Math.min(1, scrollY / max)})`;
  }, { passive: true });

  const hdr = document.getElementById('hdr');
  addEventListener('scroll', () => hdr?.classList.toggle('scrolled', scrollY > 8), { passive: true });
})();
