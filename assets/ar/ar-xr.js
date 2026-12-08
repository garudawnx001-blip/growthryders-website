/* Growthryders AR viewer (WebXR, Chrome on Android with ARCore).
   Product is visible at once where the phone points (real floor if detected, assumed floor otherwise) -> Place here -> anchored pump with one-tap Assembled / Exploded / Cutaway / Flow / Rotate / Move.
   Uses the same engineered pump and the same explode, section and flow logic as the 3D viewer.
   Requires THREE r128 + machines.js (window.__neutral = true). Exposes window.GRYAR.start(). */
(function (global) {
  const T = global.THREE, A = global.AFT;
  const ease = x => (x = Math.max(0, Math.min(1, x)), x * x * (3 - 2 * x));
  const lerp = (a, b, t) => a + (b - a) * t;
  const SCALE = 0.1;                       // model units are 100 mm -> metres
  let built = null;

  function build() {
    if (built) return built;
    const canvas = document.createElement('canvas');
    canvas.className = 'xr-canvas';
    document.body.appendChild(canvas);
    const S = A.studio(canvas, { exposure: 0.95 });
    const renderer = S.renderer, scene = S.scene;
    renderer.setPixelRatio(Math.min(global.devicePixelRatio || 1, 2));
    renderer.setSize(global.innerWidth, global.innerHeight);
    renderer.xr.enabled = true;
    // phones: keep the key light + soft sky light + reflections, drop the two extra lamps
    const lamps = scene.children.filter(o => o.isDirectionalLight); lamps.slice(1).forEach(o => scene.remove(o));
    scene.children.forEach(o => { if (o.isHemisphereLight) o.intensity = 0.6; });
    renderer.xr.setReferenceSpaceType('local');
    const camera = new T.PerspectiveCamera(60, global.innerWidth / global.innerHeight, 0.01, 50);

    // placement root follows the floor anchor; scaler holds the model in metres
    const root = new T.Group(); root.matrixAutoUpdate = false; root.visible = false; scene.add(root);
    const turn = new T.Group(); root.add(turn);
    const scaler = new T.Group(); scaler.scale.setScalar(SCALE); turn.add(scaler);
    const rig = new T.Group(); scaler.add(rig);

    const Y0 = 2.33;
    const pump = A.buildPump4300(); pump.position.y = Y0; rig.add(pump);
    const PD = pump.userData, D = PD.dims, plane = PD.plane, parts = PD.parts;
    const F = A.mats(plane);
    const galv = F.galv();
    [-1, 1].forEach(s => {
      const len = 2.6, x = s * (D.HALF + len / 2);
      const o = new T.Mesh(new T.CylinderGeometry(D.PIPE_R, D.PIPE_R, len, 40, 1, true), galv); o.rotation.z = Math.PI / 2; o.position.set(x, Y0, 0); rig.add(o);
      const i = new T.Mesh(A.inward(new T.CylinderGeometry(D.PIPE_R - 0.06, D.PIPE_R - 0.06, len, 32, 1, true)), galv); i.rotation.z = Math.PI / 2; i.position.set(x, Y0, 0); rig.add(i);
      const f = A.flange4(galv, galv); f.rotation.z = s > 0 ? -Math.PI / 2 : Math.PI / 2; f.position.set(s * D.HALF, Y0, 0); rig.add(f);
    });
    const shadow = A.contactShadow(8.5, 5.2, 0.38, 0.42); shadow.position.y = 0.01; scaler.add(shadow);
    const scr = A.makeScreen(); PD.screen.material = new T.MeshBasicMaterial({ map: scr.tex, clippingPlanes: [plane] });

    // water flow particles (small, readable on any floor)
    const dot = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'); const g = x.createRadialGradient(32, 32, 0, 32, 32, 30); g.addColorStop(0, '#fff'); g.addColorStop(0.6, '#fff'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.beginPath(); x.arc(32, 32, 30, 0, 7); x.fill(); return new T.CanvasTexture(c); })();
    const NF = 650, fpos = new Float32Array(NF * 3), seeds = Array.from({ length: NF }, (_, i) => (i * 0.618034) % 1);
    const fg = new T.BufferGeometry(); fg.setAttribute('position', new T.BufferAttribute(fpos, 3));
    const fm = new T.PointsMaterial({ color: new T.Color(0x1f6fd0).convertSRGBToLinear(), size: 0.024, map: dot, transparent: true, opacity: 0, depthWrite: false, clippingPlanes: [plane] });
    const flow = new T.Points(fg, fm); flow.position.y = Y0; flow.frustumCulled = false; rig.add(flow);

    // floor ring shown until the product is placed
    const reticle = new T.Group(); reticle.matrixAutoUpdate = false; reticle.visible = false; scene.add(reticle);
    const ring = new T.Mesh(new T.RingGeometry(0.17, 0.2, 48).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ color: 0xf5b321 }));
    const disc = new T.Mesh(new T.CircleGeometry(0.17, 48).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.25 }));
    reticle.add(ring, disc);

    const order = ['casing', 'impeller', 'cover', 'seal', 'shaft', 'stool', 'motor', 'controller'];
    const localPlane = new T.Plane(new T.Vector3(0, 0, -1), 999);
    // the section plane costs the phone's graphics chip on every pixel, so it is only switched on while a cut is showing
    const clipMats = []; rig.traverse(o => { const ms = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : []; ms.forEach(m => { if (m.clippingPlanes && m.clippingPlanes.length && clipMats.indexOf(m) < 0) { m.userData.cp = m.clippingPlanes; clipMats.push(m); } }); });
    scr.draw({ big: '1,620 rpm', rows: [['FLOW', '80 %'], ['POWER', '4.6 kW'], ['MODE', 'SENSORLESS']], bar: 0.8 });
    built = { canvas, renderer, scene, camera, root, turn, rig, pump, plane, parts, order, localPlane, D, Y0, fg, fm, fpos, seeds, NF, reticle, scr, clipMats, clipOn: true, tmp: new T.Vector3() };
    // build every shader now (with and without the cut) so nothing has to be prepared the moment the product appears
    try {
      renderer.setSize(8, 8, false); root.visible = true; root.matrix.identity(); root.matrixWorldNeedsUpdate = true; fm.opacity = 0.5;
      const wc = new T.PerspectiveCamera(45, 1, 0.01, 50); wc.position.set(1.4, 1.1, 2.0); wc.lookAt(0, 0.5, 0);
      setClip(built, true); renderer.render(scene, wc); setClip(built, false); renderer.render(scene, wc);
      fm.opacity = 0; root.visible = false; renderer.setSize(global.innerWidth, global.innerHeight);
    } catch (e) {}
    return built;
  }

  function setClip(B, on) { if (B.clipOn === on) return; B.clipOn = on; for (let i = 0; i < B.clipMats.length; i++) { const m = B.clipMats[i]; m.clippingPlanes = on ? m.userData.cp : null; } }
  // per-frame model update, shared by AR and the off-device preview
  function step(B, st, goal, dt, time, turn, getTurn, setSpin, spinA) {
    const { rig, plane, parts, order, localPlane, D, root } = B; const tmp = B.tmp;
      // smooth mode changes
      const k = 1 - Math.exp(-dt * 3.0);
      for (const key in st) { const d = goal[key] - st[key]; st[key] = Math.abs(d) > 1e-3 ? st[key] + d * k : goal[key]; }
      turn.rotation.y += (getTurn() - turn.rotation.y) * k;
      // staggered explode, bottom to top; lift so the casing never goes under the floor
      for (let i = 0; i < order.length; i++) { const p = parts[order[i]], e = ease((st.ex - i * 0.035) / (1 - 0.035 * 7)); p.obj.position.copy(p.home).addScaledVector(p.ex, e); }
      rig.position.y = 1.6 * ease(st.ex);
      // section plane follows the anchored model
      const cut = ease(st.cut);
      const cutting = cut > 0.002;
      setClip(B, cutting);
      root.updateMatrixWorld(true);
      if (cutting) { localPlane.constant = lerp(4.2, 0.0, cut); plane.copy(localPlane).applyMatrix4(rig.matrixWorld); }
      // impeller spins when you can see inside
      if (st.cut > 0.01 || st.ex > 0.01) { spinA += dt * 9; setSpin(spinA); parts.impeller.obj.rotation.y = spinA; parts.shaft.obj.rotation.y = spinA; }
      // water flow
      B.fm.opacity = ease(st.flow) * 0.95;
      if (st.flow > 0.01) {
        const t = time / 1000;
        for (let i = 0; i < B.NF; i++) { const u = (B.seeds[i] + t * 0.14) % 1; A.pumpFlowPoint(u, B.seeds[(i * 7) % B.NF], tmp, D); B.fpos[i * 3] = tmp.x; B.fpos[i * 3 + 1] = tmp.y; B.fpos[i * 3 + 2] = tmp.z; }
        B.fg.attributes.position.needsUpdate = true;
      }
  }
  const MODES = { assembled: { ex: 0, cut: 0, flow: 0 }, exploded: { ex: 1, cut: 0, flow: 0 }, cutaway: { ex: 0, cut: 1, flow: 0 }, flow: { ex: 0, cut: 1, flow: 1 } };

  async function start(ui) {
    const B = build();
    const { renderer, scene, camera, root, turn, rig, reticle } = B;
    const scaler = rig.parent, gel = ui.gesture;
    const st = { ex: 0, cut: 0, flow: 0 }, goal = { ex: 0, cut: 0, flow: 0 };
    let placed = false, anchor = null, needAnchor = false, hitSource = null, touchSource = null, spinA = 0, turnGoal = 0, last = 0;
    let wantPlace = false, wantBring = false, tapAt = null, userScale = 1;
    let floorY = null, floorReal = false, realNow = false, havePose = false, tracking = true, haveView = false, stable = 0, startT = 0, estPlaced = false;
    let touchHit = null;                                  // last real surface point under a finger: {p, t}
    const EYE = 1.25;                                     // assumed phone height above the floor until the real floor is seen
    const pos = new T.Vector3(), target = new T.Vector3(), vp = new T.Vector3(), dir = new T.Vector3(), q = new T.Quaternion(), up = new T.Vector3();
    const hm = new T.Matrix4(), viewProj = new T.Matrix4(), invProj = new T.Matrix4(), viewWorld = new T.Matrix4(), viewInv = new T.Matrix4();
    const ro = new T.Vector3(), rd = new T.Vector3(), hp3 = new T.Vector3(), sv = new T.Vector3();

    // hit-test is optional: the product shows and can be placed even if the phone never detects the floor
    const session = await navigator.xr.requestSession('immersive-ar', {
      optionalFeatures: ['hit-test', 'dom-overlay', 'anchors'],
      domOverlay: { root: ui.overlay }
    });
    renderer.xr.setReferenceSpaceType('local');
    await renderer.xr.setSession(session);
    try { const viewerSpace = await session.requestReferenceSpace('viewer'); hitSource = await session.requestHitTestSource({ space: viewerSpace }); } catch (e) { hitSource = null; }
    try { touchSource = await session.requestHitTestSourceForTransientInput({ profile: 'generic-touchscreen' }); } catch (e) { touchSource = null; }

    function setMode(m) { Object.assign(goal, MODES[m]); ui.setActive(m); }
    function setRoot() { root.matrix.makeTranslation(pos.x, pos.y, pos.z); root.matrixWorldNeedsUpdate = true; reticle.matrix.copy(root.matrix); }
    function faceViewer() { const yaw = Math.atan2(vp.x - pos.x, vp.z - pos.z) + 0.35; if (isFinite(yaw)) { turnGoal = yaw; turn.rotation.y = yaw; } }
    function dropAnchor() { if (anchor && anchor.delete) { try { anchor.delete(); } catch (e) {} } anchor = null; }
    function setScale(v) { userScale = Math.max(0.2, Math.min(3, v)); scaler.scale.setScalar(SCALE * userScale); B.fm.size = 0.024 * userScale; }
    function isFloor(m, y) { up.set(m.elements[4], m.elements[5], m.elements[6]); return up.y > 0.8 && y < vp.y - 0.3; }

    // screen <-> world, from the phone's own camera matrices
    function rayAt(cx, cy) { const r = gel.getBoundingClientRect(); const nx = ((cx - r.left) / r.width) * 2 - 1, ny = -(((cy - r.top) / r.height) * 2 - 1);
      ro.setFromMatrixPosition(viewWorld); rd.set(nx, ny, 0.5).applyMatrix4(invProj).applyMatrix4(viewWorld).sub(ro).normalize(); }
    function floorPoint(cx, cy, y, out) { if (!haveView) return false; rayAt(cx, cy); if (rd.y > -0.03) return false; const t = (y - ro.y) / rd.y; if (t < 0.25 || t > 8) return false; out.copy(ro).addScaledVector(rd, t); return true; }
    function toScreen(v, out) { const r = gel.getBoundingClientRect(); sv.copy(v).applyMatrix4(viewInv).applyMatrix4(viewProj); out.x = r.left + (sv.x + 1) / 2 * r.width; out.y = r.top + (1 - sv.y) / 2 * r.height; return sv.z < 1; }
    const sa = { x: 0, y: 0 }, sb = { x: 0, y: 0 }, c3 = new T.Vector3();
    function onModel(cx, cy) { if (!haveView) return false; c3.set(pos.x, pos.y + 0.55 * userScale, pos.z); if (!toScreen(c3, sa)) return false; c3.y = pos.y + 1.15 * userScale; toScreen(c3, sb);
      const half = Math.hypot(sa.x - sb.x, sa.y - sb.y), rx = Math.max(55, half * 0.8), ry = Math.max(70, half * 1.2);   // the product's outline on screen, with a finger's margin
      const dx = (cx - sa.x) / rx, dy = (cy - sa.y) / ry; return dx * dx + dy * dy < 1; }

    // touch: drag the product along the floor, pinch to resize, twist to rotate, tap the floor to put it there
    const pts = new Map(); let drag = null, pinch = null;
    const two = () => { const [a, b] = [...pts.values()]; return { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, a: Math.atan2(b.y - a.y, b.x - a.x) }; };
    function down(e) {
      try { gel.setPointerCapture(e.pointerId); } catch (x) {}
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t0: performance.now(), multi: pts.size > 0 });
      if (pts.size === 2) { drag = null; const g = two(); pinch = { d0: g.d, a0: g.a, s0: userScale, yaw0: turnGoal }; pts.forEach(p => { p.multi = true; }); }
      else if (pts.size === 1 && placed && onModel(e.clientX, e.clientY)) {
        // slide on a plane through the middle of the product so it follows the finger; fall back to the floor plane
        let py = pos.y + 0.5 * userScale; if (!floorPoint(e.clientX, e.clientY, py, hp3)) { py = pos.y; if (!floorPoint(e.clientX, e.clientY, py, hp3)) return; }
        drag = { ox: pos.x - hp3.x, oz: pos.z - hp3.z, py, moved: false };
      }
    }
    function moveP(e) {
      const p = pts.get(e.pointerId); if (!p) return; p.x = e.clientX; p.y = e.clientY;
      if (pinch && pts.size === 2) { const g = two(); setScale(pinch.s0 * g.d / pinch.d0); let da = g.a - pinch.a0; da = Math.atan2(Math.sin(da), Math.cos(da)); turnGoal = pinch.yaw0 - da; turn.rotation.y = turnGoal; }
      else if (drag && pts.size === 1 && Math.hypot(p.x - p.x0, p.y - p.y0) > 8 && floorPoint(p.x, p.y, drag.py, hp3)) {
        if (!drag.moved) { drag.moved = true; dropAnchor(); }
        const nx = hp3.x + drag.ox, nz = hp3.z + drag.oz; if (Math.hypot(nx - vp.x, nz - vp.z) < 7) { pos.x = nx; pos.z = nz; setRoot(); }
      }
    }
    function upP(e) {
      const p = pts.get(e.pointerId); if (!p) return; pts.delete(e.pointerId);
      const quick = !p.multi && performance.now() - p.t0 < 450 && Math.hypot(p.x - p.x0, p.y - p.y0) < 14;
      if (drag && drag.moved) needAnchor = true;
      if (quick && !(drag && drag.moved) && e.type !== 'pointercancel') { if (!(placed && onModel(p.x, p.y))) tapAt = { x: p.x, y: p.y, t: performance.now() }; }
      if (pts.size < 2) pinch = null; if (pts.size === 0) drag = null;
    }
    gel.addEventListener('pointerdown', down); gel.addEventListener('pointermove', moveP); gel.addEventListener('pointerup', upP); gel.addEventListener('pointercancel', upP);

    ui.bind({ mode: setMode, rotate: () => { turnGoal += Math.PI / 4; }, place: () => { wantPlace = true; }, bring: () => { wantBring = true; }, size: () => setScale(1), exit: () => session.end() });
    ui.overlay.addEventListener('beforexrselect', e => { if (e.target.closest('.xr-bar, .xr-top, .xr-place')) e.preventDefault(); });
    session.addEventListener('end', () => {
      renderer.setAnimationLoop(null); dropAnchor();
      if (hitSource && hitSource.cancel) { try { hitSource.cancel(); } catch (e) {} }
      if (touchSource && touchSource.cancel) { try { touchSource.cancel(); } catch (e) {} }
      gel.removeEventListener('pointerdown', down); gel.removeEventListener('pointermove', moveP); gel.removeEventListener('pointerup', upP); gel.removeEventListener('pointercancel', upP);
      root.visible = false; reticle.visible = false; setScale(1);
      ui.ended();
    });

    setScale(1); setMode('assembled'); ui.placed(false); ui.starting && ui.starting();
    if (ui.test) ui.test({ toScreen: (x, y, z) => { const o = {}; c3.set(x, y, z); toScreen(c3, o); return o; }, state: () => ({ pos: [pos.x, pos.y, pos.z].map(v => +v.toFixed(3)), scale: +userScale.toFixed(3), yaw: +turnGoal.toFixed(3), placed, anchor: !!anchor, floorReal, estPlaced, floorY: floorY === null ? null : +floorY.toFixed(3), vp: [vp.x, vp.y, vp.z].map(v => +v.toFixed(3)) }) });
    function fix(msgReal) { estPlaced = !msgReal; placed = true; root.visible = true; reticle.visible = false; dropAnchor(); needAnchor = true; setRoot(); ui.placed(true, msgReal); }

    let errShown = false, frames = 0, hitCount = 0, pendingAnchor = null;
    // keeps the picture fluid: if frames start arriving late, draw the product a little softer; sharpen again when there is room
    let vscale = 0.75, ema = 0, best = 0, slowN = 0, fastN = 0, hold = 45, worst = 0, jsMs = 0;
    const getTurn = () => turnGoal, setSpin = (v) => { spinA = v; };
    renderer.setAnimationLoop((time, frame) => { try {
      frames++; const js0 = performance.now();
      const raw = last ? time - last : 0;
      const dt = last ? Math.min(0.05, raw / 1000) : 0.016; last = time;
      if (raw > 0 && raw < 400) {
        ema = ema ? ema * 0.9 + raw * 0.1 : raw; if (raw > worst) worst = raw;
        if (frames > 40 && (!best || ema < best)) best = ema;
        if (hold > 0) hold--; else if (best) {
          if (ema > best * 1.2) { fastN = 0; if (++slowN > 18 && vscale > 0.5) { vscale = Math.max(0.5, vscale - 0.1); slowN = 0; hold = 40; } }
          else if (ema < best * 1.07) { slowN = 0; if (++fastN > 300 && vscale < 0.85) { vscale = Math.min(0.85, vscale + 0.05); fastN = 0; hold = 40; } }
          else { slowN = 0; fastN = 0; }
        }
      }
      const ref = renderer.xr.getReferenceSpace();
      const vpose = frame && ref ? frame.getViewerPose(ref) : null;
      // render at a resolution the phone can hold smoothly
      if (vpose) { for (let i = 0; i < vpose.views.length; i++) { const v = vpose.views[i]; if (v.requestViewportScale) { try { v.requestViewportScale(Math.max(0.5, Math.min(vscale, v.recommendedViewportScale || 1))); } catch (e) {} } } }
      const ok = !!vpose && !vpose.emulatedPosition;
      if (ok !== tracking) { tracking = ok; ui.tracking && ui.tracking(ok, placed); }
      if (vpose) {
        const t = vpose.transform; vp.set(t.position.x, t.position.y, t.position.z);
        q.set(t.orientation.x, t.orientation.y, t.orientation.z, t.orientation.w); dir.set(0, 0, -1).applyQuaternion(q);
        const v0 = vpose.views[0]; if (v0) { viewProj.fromArray(v0.projectionMatrix); invProj.copy(viewProj).invert(); viewWorld.fromArray(v0.transform.matrix); viewInv.copy(viewWorld).invert(); haveView = true; }
        if (floorY === null) floorY = vp.y - EYE;
        // real floor where the phone is pointing, when the phone can see one
        realNow = false;
        if (hitSource && (!placed || estPlaced || wantBring || tapAt)) {   // once it is locked on the real floor there is nothing to look up each frame
          const hits = frame.getHitTestResults(hitSource); hitCount = hits.length;
          for (let i = 0; i < hits.length && !realNow; i++) {
            const hp = hits[i].getPose(ref); if (!hp) continue; hm.fromArray(hp.transform.matrix);
            if (isFloor(hm, hp.transform.position.y)) { realNow = true; floorReal = true; floorY = hp.transform.position.y; target.set(hp.transform.position.x, floorY, hp.transform.position.z); }
          }
        }
        // real surface under a finger, when the phone can see one
        if (touchSource && frame.getHitTestResultsForTransientInput && (pts.size > 0 || tapAt)) {
          const tr = frame.getHitTestResultsForTransientInput(touchSource);
          for (let i = 0; i < tr.length; i++) { const r0 = tr[i].results && tr[i].results[0]; const hp = r0 && r0.getPose(ref); if (!hp) continue; hm.fromArray(hp.transform.matrix);
            if (isFloor(hm, hp.transform.position.y)) touchHit = { p: new T.Vector3(hp.transform.position.x, hp.transform.position.y, hp.transform.position.z), t: performance.now() }; }
        }
        if (!realNow) {                                  // no floor seen: where the phone is pointing, on the floor as best known
          let dist = 1.5; const hl = Math.hypot(dir.x, dir.z) || 1;
          if (dir.y < -0.12) dist = Math.max(0.7, Math.min(3, hl * ((floorY - vp.y) / dir.y)));
          target.set(vp.x + dir.x / hl * dist, floorY, vp.z + dir.z / hl * dist);
        }
        // a tap on the floor puts the product exactly there (first placing and any time after)
        if (tapAt) {
          const tp = tapAt; tapAt = null; let done = false;
          let real = floorReal;
          if (touchHit && Math.abs(touchHit.t - tp.t) < 700) { pos.copy(touchHit.p); floorY = pos.y; floorReal = true; real = true; done = true; }
          else if (floorPoint(tp.x, tp.y, floorY, hp3) && Math.hypot(hp3.x - vp.x, hp3.z - vp.z) < 7) { pos.copy(hp3); done = true; }
          else if (!placed) { pos.copy(target); done = true; }
          if (done) { havePose = true; if (!placed) faceViewer(); fix(real); }
        }
        if (wantBring) { wantBring = false; pos.copy(target); havePose = true; faceViewer(); fix(realNow || floorReal); }
        if (!placed) {
          // wait for tracking to settle, then put it in front of the person, already fixed (it never follows the phone)
          stable = ok ? stable + 1 : 0; if (ok && !startT) startT = time;
          // give the phone a moment to find the real floor (exact depth = rock steady); after 2.5 s place on the assumed floor
          if ((stable >= 8 && realNow) || (stable >= 8 && time - startT > 2500) || wantPlace) { wantPlace = false; pos.copy(target); havePose = true; faceViewer(); fix(realNow); }
          else { root.visible = false; reticle.visible = false; }
        } else {
          wantPlace = false;
          if (needAnchor && !drag && ok) { needAnchor = false;
            try { if (frame.createAnchor && global.XRRigidTransform) { const mine = {}; anchor = null; pendingAnchor = mine;
              frame.createAnchor(new XRRigidTransform({ x: pos.x, y: pos.y, z: pos.z }), ref).then(a => { if (pendingAnchor === mine && placed && !(drag && drag.moved)) anchor = a; else if (a.delete) a.delete(); }).catch(() => {}); } } catch (e) {} }
          // locked: the anchor keeps it on the same real-world spot; nothing else moves it
          // placed at an assumed depth and the phone now sees the real floor under it: move it along the line of sight onto
          // that floor (it stays on the same spot on screen) so it no longer slides when viewed from above or the side
          if (estPlaced && realNow && !drag && pos.y < vp.y - 0.1 && floorY < vp.y - 0.1) {
            const k2 = (floorY - vp.y) / (pos.y - vp.y), nx = vp.x + (pos.x - vp.x) * k2, nz = vp.z + (pos.z - vp.z) * k2;
            if (k2 > 0.4 && k2 < 2.5 && Math.hypot(nx - target.x, nz - target.z) < 0.8) { pos.set(nx, floorY, nz); setRoot(); estPlaced = false; dropAnchor(); needAnchor = true; ui.locked && ui.locked(); }
          }
          if (anchor && !(drag && drag.moved) && frame.trackedAnchors && frame.trackedAnchors.has(anchor)) {
            const ap = frame.getPose(anchor.anchorSpace, ref);
            if (ap && !ap.emulatedPosition) {            // follow the anchor gently and ignore sub-millimetre noise, so it sits still
              hp3.set(ap.transform.position.x, ap.transform.position.y, ap.transform.position.z); const dd = hp3.distanceTo(pos);
              if (dd > 0.5) pos.copy(hp3); else if (dd > 0.0015) pos.lerp(hp3, 0.18);
              setRoot();
            }
          }
        }
      }
      step(B, st, goal, dt, time, turn, getTurn, setSpin, spinA);
      renderer.render(scene, camera);
      jsMs = jsMs * 0.9 + (performance.now() - js0) * 0.1;
      if (ui.debug && frames % 30 === 0) { ui.debug((ema ? Math.round(1000 / ema) : 0) + ' fps · worst ' + Math.round(worst) + ' ms · work ' + jsMs.toFixed(1) + ' ms · res ' + Math.round(vscale * 100) + '% · floor ' + (floorReal ? 'real' : 'est') + (estPlaced ? ' (est)' : '') + ' · anchor ' + (anchor ? 'y' : 'n')); worst = 0; }
    } catch (e) { if (!errShown) { errShown = true; ui.error && ui.error('frame: ' + e.message); } } });
  }

  async function supported() {
    try { return !!(navigator.xr && await navigator.xr.isSessionSupported('immersive-ar')); } catch (e) { return false; }
  }
  // preview: render the placed model with an ordinary camera (testing without a phone)
  function preview(mode, w, h) {
    const B = build(); B.renderer.xr.enabled = false; B.renderer.setSize(w, h, false); B.canvas.style.opacity = 1;
    B.root.visible = true; B.root.matrix.identity(); B.root.matrixWorldNeedsUpdate = true;
    const st = Object.assign({}, MODES[mode]), goal = Object.assign({}, MODES[mode]);
    step(B, st, goal, 0.016, 2000, B.turn, () => 0, () => {}, 0.6);
    const cam = new T.PerspectiveCamera(45, w / h, 0.01, 50); cam.position.set(1.4, 1.1, 2.0); cam.lookAt(0, mode === 'exploded' ? 0.75 : 0.45, 0);
    B.renderer.render(B.scene, cam);
  }
  global.GRYAR = { start, supported, build, preview };
})(window);
