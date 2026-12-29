'use client';

import { useEffect, useRef } from 'react';

/* -- The turning globe of the hero --
   public/globalnew-hero.webp is one flat picture, so it cannot turn. This canvas lies exactly on it and redraws only the
   sphere inside the ring of trees as a real globe (WebGL2, one shader, no library); the ring, the factory, the panels and
   the ship stay the picture's own pixels, kept free by hero-globe-mask.webp.
     hero-globe-surface.webp  the picture's own globe laid on a world map (equirectangular). The side the picture does not
                              show comes from NASA Blue Marble, coloured like it and bent so that the coasts meet.
     hero-globe-flag.webp     the picture's own Turkish flag, cut out, so that it stands upright on Türkiye while the globe turns
   Seen from HOME the globe therefore is the picture. When the page opens it makes one full turn and comes to rest on
   Türkiye; then it only sways, so Türkiye stays in front. A drag turns it with the pointer (up and down tilts it, within
   limits); on release it glides on and, after a moment, comes home. The arrow keys turn it when its button has the focus.
   The picture is always underneath: it is what shows before the map loads, without WebGL2, and with reduced motion. */

const ART = 1254, CX = 638, CY = 690, R = 484;            // the sphere inside the picture, in its pixels
const RAD = Math.PI / 180, TURN = 2 * Math.PI;
const HOME = { lon: 6 * RAD, lat: 23 * RAD };              // the view the picture was laid on the map from: the two must agree
const INTRO = 5;                                           // seconds for the opening turn
const SWAY = { angle: 20 * RAD, period: 26 };
const MAX_TILT = 50 * RAD, MAX_SPEED = 5;
const FLAG = (() => {                                      // the foot of the flag pole in the picture, as longitude and latitude
  const x = (755.2 - CX) / R, y = (CY - 579.5) / R, z = Math.sqrt(1 - x * x - y * y);
  const c = Math.cos(HOME.lat), s = Math.sin(HOME.lat);
  return { lon: HOME.lon + Math.atan2(x, z * c - y * s), lat: Math.asin(y * c + z * s) };
})();

const FLAG_Z = Math.sqrt(1 - ((755.2 - CX) ** 2 + (CY - 579.5) ** 2) / R ** 2);   // its depth at HOME, where it has the picture's own size

const VERT = `#version 300 es
in vec2 p; out vec2 uv;
void main() { uv = vec2(p.x, -p.y) * .5 + .5; gl_Position = vec4(p, 0., 1.); }`;

const FRAG = `#version 300 es
precision highp float;
in vec2 uv; out vec4 color;
uniform sampler2D surface, mask;
uniform vec2 view;      // longitude, latitude at the centre
const float PI = 3.14159265;
// the map wraps at 180 degrees: take the continuous one of two u's, so no seam line shows
vec4 wrap(sampler2D t, vec2 m) {
  float a = fract(m.x), b = fract(m.x + .5) - .5;
  return texture(t, vec2(fwidth(a) <= fwidth(b) + 1e-5 ? a : b, m.y));
}
void main() {
  vec2 q = (uv * ${ART}. - vec2(${CX}., ${CY}.)) / ${R}.;
  q.y = -q.y;
  float r2 = min(dot(q, q), .9999);
  vec3 n = vec3(q, sqrt(1. - r2));
  float c = cos(view.y), s = sin(view.y);
  vec3 w = vec3(n.x, n.y * c + n.z * s, n.z * c - n.y * s);
  vec2 m = vec2((view.x + atan(w.x, w.z)) / (2. * PI) + .5, .5 - asin(clamp(w.y, -1., 1.)) / PI);
  vec3 col = wrap(surface, m).rgb;
  // the picture brings its own light; only the edge is shaded, for roundness, with a thin line of air
  float edge = pow(1. - n.z, 3.), day = smoothstep(-.6, .7, dot(n.xy, vec2(-.6, .8)));
  col *= 1. - edge * .45 * (1. - day);
  col = mix(col, vec3(.66, .88, .97), edge * (.3 + .45 * day));
  float a = texture(mask, uv).r;
  color = vec4(col * a, a);
}`;

const loadImage = src => new Promise((resolve, reject) => {
  const img = new Image();
  img.onload = () => resolve(img);
  img.onerror = reject;
  img.src = src;
});

/* Builds the renderer, or returns null when the browser cannot run it. */
function createRenderer(canvas, images) {
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: false, depth: false, powerPreference: 'low-power' });
  if (!gl) return null;
  const program = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, src);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const p = gl.getAttribLocation(program, 'p');
  gl.enableVertexAttribArray(p);
  gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0);
  const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
  ['surface', 'mask'].forEach((name, i) => {
    gl.activeTexture(gl.TEXTURE0 + i);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, images[i]);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, name === 'mask' ? gl.CLAMP_TO_EDGE : gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 4);
    gl.uniform1i(gl.getUniformLocation(program, name), i);
  });
  const view = gl.getUniformLocation(program, 'view');
  return {
    draw(lon, lat) {
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform2f(view, lon, lat);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    dispose() { gl.getExtension('WEBGL_lose_context')?.loseContext(); },
  };
}

/* motion: useHeroMotion's value; hitRef: the round button on the globe, which takes the drags and the keys. */
export default function HeroGlobe({ motion, hitRef }) {
  const boxRef = useRef(null);
  const flagRef = useRef(null);
  const motionRef = useRef(motion);
  const wakeRef = useRef(null);
  const reduced = motion === 'reduced';

  useEffect(() => { motionRef.current = motion; wakeRef.current?.(); }, [motion]);

  useEffect(() => {
    const box = boxRef.current, flag = flagRef.current, hit = hitRef.current;
    if (reduced || !box || !hit || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined;

    // a canvas of its own for each run: a context that was given up cannot be used again
    const canvas = document.createElement('canvas');
    box.prepend(canvas);
    const off = new AbortController();
    const on = (el, type, fn, opts) => el.addEventListener(type, fn, { signal: off.signal, ...opts });

    let renderer = null, raf = 0, last = 0, slow = 0, quality = 1;
    let { lon, lat } = HOME;
    let vLon = 0, vLat = 0, drag = null, swallowClick = false;
    let intro = 0, free = Infinity, sway = 0;              // seconds: into the opening turn (null = over), since a push, into the sway

    const resize = () => {
      const px = Math.round(box.clientWidth * Math.min(window.devicePixelRatio || 1, 2) * quality);
      if (px && canvas.width !== px) canvas.width = canvas.height = px;
    };
    const paint = () => {
      renderer.draw(lon, lat);
      // the flag stands on Türkiye and goes round with it; it fades out before the edge
      const d = FLAG.lon - lon, c = Math.cos(FLAG.lat), s = Math.sin(FLAG.lat);
      const x = c * Math.sin(d), y = s * Math.cos(lat) - c * Math.cos(d) * Math.sin(lat), z = s * Math.sin(lat) + c * Math.cos(d) * Math.cos(lat);
      const k = box.clientWidth / ART;
      flag.style.transform = `translate(${((CX + x * R) * k).toFixed(2)}px, ${((CY - y * R) * k).toFixed(2)}px) translate(-7.9%, -97.2%) scale(${(1 + 0.3 * (Math.max(z, 0) - FLAG_Z)).toFixed(3)})`;
      flag.style.opacity = Math.min(1, Math.max(0, (z - 0.22) * 5)).toFixed(2);
      box.dataset.lon = (lon / RAD).toFixed(1);
      box.dataset.lat = (lat / RAD).toFixed(1);
    };
    const frame = now => {
      raf = 0;
      if (!renderer || motionRef.current !== 'on') { last = 0; return; }
      const gap = last ? (now - last) / 1000 : 0, dt = Math.min(gap, 0.05);
      last = now;
      if (intro !== null) {
        intro += dt;
        const k = Math.min(intro / INTRO, 1), eased = k * k * k * (k * (k * 6 - 15) + 10);
        lon = HOME.lon - TURN * eased;                                             // west to east, all the way round
        if (k === 1) { intro = null; lon = HOME.lon; }
      } else if (!drag) {
        // first the push glides and dies away; then a soft spring brings the globe home, the short way round
        free += dt;
        const k = Math.min(1, Math.max(0, (free - 1.6) / 2.4)), home = k * k * (3 - 2 * k);
        sway = home < 1 ? 0 : sway + dt;
        const to = HOME.lon - SWAY.angle * Math.sin(sway / SWAY.period * TURN);
        const off = lon - to - TURN * Math.round((lon - to) / TURN);
        vLon += (-1.1 * (1 - home) * vLon - home * (1.0 * off + 2.0 * vLon)) * dt;
        vLat += (-1.6 * (1 - home) * vLat - home * (1.0 * (lat - HOME.lat) + 2.0 * vLat)) * dt;
        lon += vLon * dt;
        lat = Math.max(-MAX_TILT, Math.min(MAX_TILT, lat + vLat * dt));
      }
      // a device that cannot keep up draws fewer pixels
      slow = gap > 0.04 && gap < 0.5 ? slow + 1 : Math.max(0, slow - 1);
      if (slow > 20 && quality > 0.5) { quality -= 0.25; slow = 0; resize(); }
      paint();
      raf = requestAnimationFrame(frame);
    };
    const wake = () => { if (!raf && renderer) raf = requestAnimationFrame(frame); };
    wakeRef.current = wake;

    on(hit, 'pointerdown', e => {
      swallowClick = false;
      if (!renderer || drag || (e.pointerType === 'mouse' && e.button !== 0)) return;
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp, x0: e.clientX, y0: e.clientY, moved: false };
    });
    on(hit, 'pointermove', e => {
      if (!drag || e.pointerId !== drag.id) return;
      if (!drag.moved) {
        if (Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < 6) return;      // still a click
        drag.moved = true;
        intro = null;
        vLon = vLat = 0;
        hit.setPointerCapture(e.pointerId);
        hit.dataset.dragging = 'true';
      }
      const r = hit.getBoundingClientRect().width / 1209 * R;                      // one radius on screen, so the ground stays under the pointer
      const dLon = -(e.clientX - drag.x) / r, dLat = (e.clientY - drag.y) / r;
      const dt = Math.max((e.timeStamp - drag.t) / 1000, 0.004);
      const cap = v => Math.max(-MAX_SPEED, Math.min(MAX_SPEED, v));
      lon += dLon;
      lat = Math.max(-MAX_TILT, Math.min(MAX_TILT, lat + dLat));
      vLon = cap(vLon * 0.6 + dLon / dt * 0.4);
      vLat = cap(vLat * 0.6 + dLat / dt * 0.4);
      drag.x = e.clientX; drag.y = e.clientY; drag.t = e.timeStamp;
    });
    const release = e => {
      if (!drag || e.pointerId !== drag.id) return;
      if (drag.moved) free = 0;
      if (drag.moved && e.timeStamp - drag.t > 90) vLon = vLat = 0;                // held still before letting go: no push
      swallowClick = drag.moved && e.type === 'pointerup';
      drag = null;
      delete hit.dataset.dragging;
    };
    for (const type of ['pointerup', 'pointercancel']) on(window, type, release);
    // the click that ends a drag must not also enlarge the globe
    on(hit, 'click', e => { if (swallowClick && e.detail) { e.preventDefault(); e.stopPropagation(); } swallowClick = false; }, { capture: true });
    on(hit, 'keydown', e => {
      const push = { ArrowLeft: [1.6, 0], ArrowRight: [-1.6, 0], ArrowUp: [0, 1.2], ArrowDown: [0, -1.2] }[e.key];
      if (!renderer || !push) return;
      e.preventDefault();
      intro = null;
      free = 0;
      if (push[0]) vLon = push[0]; else vLat = push[1];
    });
    on(canvas, 'webglcontextlost', () => { renderer = null; delete box.dataset.ready; delete hit.dataset.globe; });

    // after the page itself: the picture is the first paint, the map must not compete with it
    const start = async () => {
      try {
        const images = await Promise.all(['surface', 'mask'].map(n => loadImage(`/hero-globe-${n}.webp`)));
        if (off.signal.aborted) return;
        resize();
        renderer = createRenderer(canvas, images);
        if (!renderer) return;
        paint();
        box.dataset.ready = 'true';
        hit.dataset.globe = 'true';
        wake();
      } catch { /* a map did not load: the picture stays */ }
    };
    const idle = () => (window.requestIdleCallback ? window.requestIdleCallback(start, { timeout: 1500 }) : setTimeout(start, 200));
    if (document.readyState === 'complete') idle(); else on(window, 'load', idle, { once: true });
    const ro = new ResizeObserver(() => { if (renderer) { resize(); paint(); } });
    ro.observe(box);

    return () => {
      off.abort();
      ro.disconnect();
      cancelAnimationFrame(raf);
      renderer?.dispose();
      renderer = null;
      wakeRef.current = null;
      canvas.remove();
      delete box.dataset.ready; delete hit.dataset.globe; delete hit.dataset.dragging;
    };
  }, [reduced, hitRef]);

  return (
    <div ref={boxRef} aria-hidden="true" data-testid="hero-globe" className="hero-globe">
      <span ref={flagRef} className="hero-globe-flag" />
    </div>
  );
}
