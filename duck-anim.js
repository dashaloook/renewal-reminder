/* Renewal Reminder — living login illustration (WebGL, no libraries).
   Natural idle micro-motion, layered the way product mascots do it (Duolingo, Rive's login teddy):
     · breathing — the duck rises and settles on a slow, uneven cycle
     · small head shifts — random gentle glances, never a repeating loop; the money "hair" follows with a lag
     · typing — the front wing taps the laptop in short irregular bursts
     · form awareness — glances toward the form while you type your email (and types along),
       politely turns away while you type your password
     · ambient — cards drift a few pixels, the bell gives an occasional small ring, sparkles twinkle

   Layers (cut from login-duck.jpg, coordinates in its 960×1440 pixel space):
     duck-plate.jpg  the picture with the front wing painted out
     duck-wing.png   the front wing
     duck-front.png  laptop + desk, drawn on top so they never bend */
(function () {
  const W = 960, H = 1440;
  const WING_RECT = [495, 928, 115, 71];
  const FRONT_RECT = [251, 874, 353, 329];
  const WING_PIVOT = [603, 962];             // where the wing joins the body
  const SEAT_Y = 1075;                       // breathing is anchored on the seat
  const GROUPS = [                           // card groups: cx, cy, half-w, half-h; period (s), amplitude (px), phase
    { r: [230, 338, 170, 130], per: 7.0, amp: 3.5, ph: 0.0 },
    { r: [658, 286, 122, 122], per: 8.5, amp: 3.0, ph: 1.7 },
    { r: [772, 566, 128, 92], per: 6.5, amp: 3.0, ph: 3.1 },
  ];
  const BELL = { r: [757, 527, 45, 48], pivot: [757, 488] };
  const SPARKS = [[48, 178], [607, 115], [597, 648], [884, 635], [259, 1245], [477, 1337]];

  const VS = 'attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}';
  const FS = `
precision highp float;
uniform vec2 uRes;
uniform sampler2D uPlate, uWing, uFront;
uniform vec4 uWingRect, uFrontRect;
uniform vec2 uWingPivot; uniform float uWingAng;
uniform float uBreath;         // vertical scale of the duck around the seat
uniform vec3 uHead, uHat;      // tx, ty, angle (radians) — the hat lags behind the head
uniform vec4 uGroupR[3]; uniform vec2 uGroupM[3];
uniform vec4 uBellR; uniform vec2 uBellPivot; uniform float uBellAng;
uniform vec3 uSpark[6];
mat2 rot(float a){float c=cos(a),s=sin(a);return mat2(c,s,-s,c);}
float boxW(vec2 p, vec4 r, float core, float fade){ vec2 d=max(abs(p-r.xy)-r.zw-core,0.); return 1.-smoothstep(0.,fade,length(d)); }
vec4 tex(sampler2D s, vec2 p, vec4 r){ vec2 uv=(p-r.xy)/r.zw; if(uv.x<0.||uv.y<0.||uv.x>1.||uv.y>1.) return vec4(0.); return texture2D(s,uv); }
vec2 duckWarp(vec2 p){
  // breathing: the whole duck, fading out into the chair and the background
  float nb=length((p-vec2(527.,880.))/vec2(175.,230.));
  float wb=(1.-smoothstep(.8,1.15,nb))*(1.-smoothstep(SEAT,SEAT+25.,p.y));
  vec2 q=p; q.y=mix(p.y, SEAT+(p.y-SEAT)/uBreath, wb);
  // head (and hat with a lag), turning around the neck
  float n=length((p-vec2(527.,790.))/vec2(170.,150.));
  float wh=(1.-smoothstep(.85,1.3,n))*(1.-smoothstep(880.,945.,p.y));
  float wt=1.-smoothstep(770.,835.,p.y);
  vec3 h=mix(uHead,uHat,wt);
  vec2 piv=vec2(527.,935.);
  q+=wh*((piv+rot(-h.z)*(p-h.xy-piv))-p);
  return q;
}
void main(){
  vec2 p=vec2(gl_FragCoord.x, uRes.y-gl_FragCoord.y);
  vec2 d=vec2(0.);
  for(int i=0;i<3;i++){ float w=boxW(p,uGroupR[i],14.,30.); d-=w*uGroupM[i]; }
  d+=boxW(p,uBellR,4.,16.)*((uBellPivot+rot(-uBellAng)*(p-uBellPivot))-p);
  for(int i=0;i<6;i++){ vec2 c=uSpark[i].xy; float w=1.-smoothstep(13.,28.,length(p-c)); d+=w*((c+(p-c)/uSpark[i].z)-p); }
  vec2 q=duckWarp(p)+d;
  vec3 col=texture2D(uPlate,q/uRes).rgb;
  vec4 f=tex(uFront,p,uFrontRect); col=mix(col,f.rgb,f.a);
  vec2 pb=p; pb.y=SEAT+(p.y-SEAT)/uBreath;               // the wing rides the breath
  vec2 qw=uWingPivot+rot(-uWingAng)*(pb-uWingPivot);
  vec4 g=tex(uWing,qw,uWingRect); col=mix(col,g.rgb,g.a);
  gl_FragColor=vec4(col,1.);
}`.replace(/SEAT/g, SEAT_Y.toFixed(1));

  const DEG = Math.PI / 180;
  const rand = (a, b) => a + Math.random() * (b - a);

  // a slightly under-damped spring: natural settle with a hint of overshoot
  function spring(k, c) {
    const s = { x: [0, 0, 0], v: [0, 0, 0], target: [0, 0, 0] };
    s.step = (dt) => { for (let i = 0; i < 3; i++) { const a = k * (s.target[i] - s.x[i]) - c * s.v[i]; s.v[i] += a * dt; s.x[i] += s.v[i] * dt; } };
    return s;
  }

  // breath: quicker inhale, slower exhale, each breath a little different
  function breather() {
    let phase = 0, len = 4, depth = 1;
    return (dt) => {
      phase += dt / len;
      if (phase >= 1) { phase -= 1; len = rand(3.4, 4.8); depth = rand(0.75, 1.1); }
      const v = phase < 0.4 ? Math.sin((phase / 0.4) * Math.PI / 2) : Math.cos(((phase - 0.4) / 0.6) * Math.PI / 2);
      return v * v * depth; // 0…~1
    };
  }

  function loadImg(src) { return new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; }); }

  function mount(canvas, opts = {}) {
    const v = opts.v ? '?v=' + opts.v : '';
    let raf = 0, dead = false;
    const gl = canvas.getContext('webgl', { antialias: false, premultipliedAlpha: false, alpha: false });
    if (!gl) return () => {};
    canvas.width = W; canvas.height = H;
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
    const prog = gl.createProgram();
    try { gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS)); } catch (e) { console.warn('[duck]', e); return () => {}; }
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { console.warn('[duck]', gl.getProgramInfoLog(prog)); return () => {}; }
    gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'a'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const locs = {}; const U = (n) => (n in locs ? locs[n] : (locs[n] = gl.getUniformLocation(prog, n))); // looked up once, then reused

    // ---- behaviour state ----
    const head = spring(26, 7.5);   // head settles with a tiny overshoot
    const hat = spring(16, 4.2);    // money hair follows the head, a bit looser
    const breath = breather();
    let mode = 'idle';              // idle | watch (typing email) | away (typing password)
    let nextGlance = 1.2, taps = [], nextBurst = rand(1.5, 3), bellAt = rand(4, 8), bellT = 99;

    const glance = () => {
      if (mode === 'watch') { head.target = [rand(-3.5, -2.5), rand(1.2, 2), rand(-3, -2) * DEG]; return; }
      if (mode === 'away') { head.target = [rand(3, 4), rand(-1.2, -0.6), rand(3, 4) * DEG]; return; }
      head.target = Math.random() < 0.25
        ? [-2, 1.5, -2 * DEG]                                         // look down at the laptop
        : [rand(-1.6, 1.6), rand(-1, 0.8), rand(-1.6, 1.6) * DEG];      // a small, random shift
    };
    const queueTaps = (n, from) => { let t = from; for (let i = 0; i < n; i++) { taps.push(t); t += rand(0.14, 0.24); } };

    // form awareness (like the login teddy): email → watch the form and type along; password → look away
    const fieldMode = (el) => (el && el.tagName === 'INPUT' ? (el.type === 'password' ? 'away' : ['email', 'text'].includes(el.type) ? 'watch' : 'idle') : 'idle');
    let clock = 0;
    const onFocus = (e) => { mode = fieldMode(e.target); nextGlance = clock; };
    const onBlur = () => { setTimeout(() => { if (!dead) { mode = fieldMode(document.activeElement); nextGlance = clock; } }, 0); };
    const onKey = (e) => { if (fieldMode(e.target) === 'watch' && taps.length < 4) queueTaps(1, Math.max(clock, taps[taps.length - 1] || 0) + 0.02); };
    document.addEventListener('focusin', onFocus); document.addEventListener('focusout', onBlur); document.addEventListener('keydown', onKey);

    const setTex = (unit, img, name) => {
      const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER].forEach((p) => gl.texParameteri(gl.TEXTURE_2D, p, gl.LINEAR));
      [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T].forEach((p) => gl.texParameteri(gl.TEXTURE_2D, p, gl.CLAMP_TO_EDGE));
      gl.uniform1i(U(name), unit);
    };
    let last = 0, visible = false, started = false;
    // Start (and download the layers) only once the canvas is actually on screen — the login panel is
    // hidden on narrow screens, where the duck should cost nothing. Pause whenever it is off screen.
    const start = () => { if (started) return; started = true; load(); };
    const io = 'IntersectionObserver' in window ? new IntersectionObserver((es) => {
      visible = es.some((e) => e.isIntersecting);
      if (visible) { start(); if (started && ready && !raf) { last = performance.now(); raf = requestAnimationFrame(frame); } }
    }) : null;
    let ready = false;
    const load = () => Promise.all(['duck-plate.jpg', 'duck-wing.png', 'duck-front.png'].map((f) => loadImg(f + v))).then(([plate, wing, front]) => {
      if (dead) return;
      setTex(0, plate, 'uPlate'); setTex(1, wing, 'uWing'); setTex(2, front, 'uFront');
      gl.uniform2f(U('uRes'), W, H);
      gl.uniform4f(U('uWingRect'), ...WING_RECT); gl.uniform4f(U('uFrontRect'), ...FRONT_RECT);
      gl.uniform2f(U('uWingPivot'), ...WING_PIVOT);
      gl.uniform4fv(U('uGroupR'), GROUPS.flatMap((g) => g.r));
      gl.uniform4f(U('uBellR'), ...BELL.r); gl.uniform2f(U('uBellPivot'), ...BELL.pivot);
      gl.viewport(0, 0, W, H);
      mode = fieldMode(document.activeElement);
      ready = true; last = performance.now();
      if (visible || !io) raf = requestAnimationFrame(frame);
    }).catch((e) => console.warn('[duck] layers failed to load', e));
    if (io) io.observe(canvas); else start();

    // The browser can drop the graphics context (GPU reset, too many tabs): stop and let the still picture show.
    const onLost = (e) => { e.preventDefault(); dead = true; cancelAnimationFrame(raf); raf = 0; canvas.classList.remove('is-on'); };
    canvas.addEventListener('webglcontextlost', onLost);

    const gm = new Float32Array(6), sp = new Float32Array(18);
    let shown = false;
    function frame(now) {
      if (dead) return;
      if (io && !visible) { raf = 0; return; }   // off screen: stop; the observer restarts it
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      if (document.hidden || dt <= 0) return;
      clock += dt; const t = clock;

      // breathing
      const b = breath(dt);
      gl.uniform1f(U('uBreath'), 1 + 0.0075 * b);

      // head: a new small glance every few seconds; the hat follows the head
      if (t >= nextGlance) { glance(); nextGlance = t + (mode === 'idle' ? rand(2.2, 5.5) : rand(1.4, 2.6)); }
      head.step(dt); hat.target = head.x.slice(); hat.step(dt);
      gl.uniform3f(U('uHead'), head.x[0], head.x[1] - 1.2 * b, head.x[2]);
      gl.uniform3f(U('uHat'), hat.x[0], hat.x[1] - 1.2 * b, hat.x[2]);

      // typing: irregular bursts while idle; along with your keys while you type your email
      if (mode === 'idle' && t >= nextBurst) { queueTaps(Math.round(rand(2, 6)), t); nextBurst = t + rand(2.5, 6); }
      if (mode === 'away') taps = [];
      taps = taps.filter((s) => t - s < 0.16);
      let wing = 0;
      taps.forEach((s) => { const k = (t - s) / 0.16; if (k >= 0 && k <= 1) wing = Math.max(wing, Math.sin(k * Math.PI)); });
      gl.uniform1f(U('uWingAng'), wing * 3.2 * DEG);

      // ambient: slow drift, an occasional small bell ring, soft twinkles
      GROUPS.forEach((g, i) => { gm[i * 2] = 0; gm[i * 2 + 1] = g.amp * Math.sin((t / g.per) * 2 * Math.PI + g.ph); });
      gl.uniform2fv(U('uGroupM'), gm);
      if (t >= bellAt) { bellT = 0; bellAt = t + rand(7, 14); }
      bellT += dt;
      gl.uniform1f(U('uBellAng'), bellT < 1.6 ? 0.11 * Math.exp(-bellT * 2.8) * Math.sin(bellT * 20) : 0);
      SPARKS.forEach((s, i) => {
        const w = Math.sin(t * (0.7 + i * 0.13) + i * 2.1);
        sp[i * 3] = s[0]; sp[i * 3 + 1] = s[1]; sp[i * 3 + 2] = 1 + 0.16 * w * Math.abs(w);
      });
      gl.uniform3fv(U('uSpark'), sp);

      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      if (!shown) { shown = true; canvas.classList.add('is-on'); }
    }

    return () => {
      dead = true; cancelAnimationFrame(raf); if (io) io.disconnect(); canvas.removeEventListener('webglcontextlost', onLost);
      document.removeEventListener('focusin', onFocus); document.removeEventListener('focusout', onBlur); document.removeEventListener('keydown', onKey);
      const ext = gl.getExtension('WEBGL_lose_context'); if (ext) ext.loseContext();
    };
  }

  window.RRDuck = { mount };
})();
