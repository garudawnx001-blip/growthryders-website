/* Growthryders AR viewer (WebXR, Chrome on Android with ARCore).
   Floor ring -> tap to place -> anchored pump with one-tap Assembled / Exploded / Cutaway / Flow / Rotate / Move.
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
    built = { canvas, renderer, scene, camera, root, turn, rig, pump, plane, parts, order, localPlane, D, Y0, fg, fm, fpos, seeds, NF, reticle, scr };
    return built;
  }

  // per-frame model update, shared by AR and the off-device preview
  function step(B, st, goal, dt, time, turn, getTurn, setSpin, spinA) {
    const { rig, plane, parts, order, localPlane, D, root } = B; const tmp = new T.Vector3();
      // smooth mode changes
      const k = 1 - Math.exp(-dt * 3.0);
      for (const key in st) { const d = goal[key] - st[key]; st[key] = Math.abs(d) > 1e-3 ? st[key] + d * k : goal[key]; }
      turn.rotation.y += (getTurn() - turn.rotation.y) * k;
      // staggered explode, bottom to top; lift so the casing never goes under the floor
      order.forEach((n, i) => { const p = parts[n], e = ease((st.ex - i * 0.035) / (1 - 0.035 * 7)); p.obj.position.copy(p.home).addScaledVector(p.ex, e); });
      rig.position.y = 1.6 * ease(st.ex);
      // section plane follows the anchored model
      const cut = ease(st.cut);
      localPlane.constant = cut > 0.002 ? lerp(4.2, 0.0, cut) : 999;
      root.updateMatrixWorld(true);
      plane.copy(localPlane).applyMatrix4(rig.matrixWorld);
      // impeller spins when you can see inside
      if (st.cut > 0.01 || st.ex > 0.01) { spinA += dt * 9; setSpin(spinA); parts.impeller.obj.rotation.y = spinA; parts.shaft.obj.rotation.y = spinA; }
      // water flow
      B.fm.opacity = ease(st.flow) * 0.95;
      if (st.flow > 0.01) {
        const t = time / 1000;
        for (let i = 0; i < B.NF; i++) { const u = (B.seeds[i] + t * 0.14) % 1; A.pumpFlowPoint(u, B.seeds[(i * 7) % B.NF], tmp, D); B.fpos[i * 3] = tmp.x; B.fpos[i * 3 + 1] = tmp.y; B.fpos[i * 3 + 2] = tmp.z; }
        B.fg.attributes.position.needsUpdate = true;
      }
      B.scr.draw({ big: '1,620 rpm', rows: [['FLOW', '80 %'], ['POWER', '4.6 kW'], ['MODE', 'SENSORLESS']], bar: 0.8 });
  }
  const MODES = { assembled: { ex: 0, cut: 0, flow: 0 }, exploded: { ex: 1, cut: 0, flow: 0 }, cutaway: { ex: 0, cut: 1, flow: 0 }, flow: { ex: 0, cut: 1, flow: 1 } };

  async function start(ui) {
    const B = build();
    const { renderer, scene, camera, root, turn, rig, plane, parts, order, localPlane, D, reticle } = B;
    const st = { ex: 0, cut: 0, flow: 0 }, goal = { ex: 0, cut: 0, flow: 0 };
    let placed = false, anchor = null, lastHit = null, hitSource = null, spinA = 0, turnGoal = 0, last = 0;
    const tmp = new T.Vector3();

    const session = await navigator.xr.requestSession('immersive-ar', {
      requiredFeatures: ['hit-test'],
      optionalFeatures: ['dom-overlay', 'anchors', 'light-estimation'],
      domOverlay: { root: ui.overlay }
    });
    renderer.xr.setReferenceSpaceType('local');
    await renderer.xr.setSession(session);
    const viewerSpace = await session.requestReferenceSpace('viewer');
    hitSource = await session.requestHitTestSource({ space: viewerSpace });

    function setMode(m) { Object.assign(goal, MODES[m]); ui.setActive(m); }
    function place() {
      if (!lastHit || placed) return;
      try {
        placed = true; reticle.visible = false; root.visible = true;
        root.matrix.copy(reticle.matrix); root.matrixWorldNeedsUpdate = true; root.updateMatrixWorld(true);
        try { // turn the product so its cut side faces the person placing it
          const cam = renderer.xr.getCamera(camera); cam.updateMatrixWorld(true);
          const cp = new T.Vector3().setFromMatrixPosition(cam.matrixWorld);
          const lp = root.worldToLocal(cp.clone()); const yaw = Math.atan2(lp.x, lp.z) + 0.35;
          if (isFinite(yaw)) { turnGoal = yaw; turn.rotation.y = yaw; }
        } catch (e) { ui.error && ui.error('face: ' + e.message); }
        anchor = null;
        if (lastHit.createAnchor) lastHit.createAnchor().then(a => { anchor = a; }).catch(() => {});
        ui.placed(true);
      } catch (e) { ui.error && ui.error('place: ' + e.message); }
    }
    function move() { placed = false; root.visible = false; if (anchor && anchor.delete) anchor.delete(); anchor = null; ui.placed(false); }

    ui.bind({
      mode: setMode,
      rotate: () => { turnGoal += Math.PI / 4; },
      move,
      place,
      exit: () => session.end()
    });
    // taps on the screen place the product; taps on the buttons do not
    session.addEventListener('select', () => { if (!placed && reticle.visible) place(); });
    ui.overlay.addEventListener('beforexrselect', e => { if (e.target.closest('.xr-bar, .xr-top, .xr-place')) e.preventDefault(); });

    session.addEventListener('end', () => {
      renderer.setAnimationLoop(null);
      if (anchor && anchor.delete) anchor.delete();
      hitSource && hitSource.cancel && hitSource.cancel();
      root.visible = false; reticle.visible = false;
      ui.ended();
    });

    setMode('assembled'); ui.placed(false);

    let errShown = false, frames = 0;
    renderer.setAnimationLoop((time, frame) => { try {
      frames++; if (ui.debug && frames % 30 === 0) ui.debug('frames ' + frames + ' | placed ' + placed + ' | ring ' + reticle.visible + ' | anchor ' + !!anchor);
      const dt = last ? Math.min(0.05, (time - last) / 1000) : 0.016; last = time;
      const ref = renderer.xr.getReferenceSpace();
      if (frame) {
        if (!placed) {
          const hits = frame.getHitTestResults(hitSource);
          if (hits.length) {
            const pose = hits[0].getPose(ref);
            if (pose) { reticle.visible = true; reticle.matrix.fromArray(pose.transform.matrix); lastHit = hits[0]; ui.found(true); }
          } else { reticle.visible = false; ui.found(false); }
        } else if (anchor && frame.trackedAnchors && frame.trackedAnchors.has(anchor)) {
          const pose = frame.getPose(anchor.anchorSpace, ref);
          if (pose) { root.matrix.fromArray(pose.transform.matrix); root.matrixWorldNeedsUpdate = true; }
        }
      }
      step(B, st, goal, dt, time, turn, () => turnGoal, (v) => { spinA = v; }, spinA);
      renderer.render(scene, camera);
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
