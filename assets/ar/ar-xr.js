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
    const { renderer, scene, camera, root, turn, reticle } = B;
    const st = { ex: 0, cut: 0, flow: 0 }, goal = { ex: 0, cut: 0, flow: 0 };
    let placed = false, wantPlace = false, anchor = null, hitSource = null, spinA = 0, turnGoal = 0, last = 0;
    let floorY = null, floorReal = false, realNow = false, freshHit = null, havePose = false, yFix = 0;
    const EYE = 1.25;                                   // assumed phone height above the floor until the real floor is seen
    const pos = new T.Vector3(), target = new T.Vector3(), vp = new T.Vector3(), dir = new T.Vector3(), q = new T.Quaternion(), up = new T.Vector3();
    const hm = new T.Matrix4();

    // hit-test is optional: the product shows and can be placed even if the phone never detects the floor
    const session = await navigator.xr.requestSession('immersive-ar', {
      optionalFeatures: ['hit-test', 'dom-overlay', 'anchors', 'light-estimation'],
      domOverlay: { root: ui.overlay }
    });
    renderer.xr.setReferenceSpaceType('local');
    await renderer.xr.setSession(session);
    try { const viewerSpace = await session.requestReferenceSpace('viewer'); hitSource = await session.requestHitTestSource({ space: viewerSpace }); } catch (e) { hitSource = null; }

    function setMode(m) { Object.assign(goal, MODES[m]); ui.setActive(m); }
    function setRoot() { root.matrix.makeTranslation(pos.x, pos.y, pos.z); root.matrixWorldNeedsUpdate = true; reticle.matrix.copy(root.matrix); }
    function faceViewer() { const yaw = Math.atan2(vp.x - pos.x, vp.z - pos.z) + 0.35; if (isFinite(yaw)) { turnGoal = yaw; turn.rotation.y = yaw; } }
    function move() { placed = false; wantPlace = false; yFix = 0; turn.position.y = 0; if (anchor && anchor.delete) { try { anchor.delete(); } catch (e) {} } anchor = null; ui.placed(false); }

    ui.bind({ mode: setMode, rotate: () => { turnGoal += Math.PI / 4; }, move, place: () => { wantPlace = true; }, exit: () => session.end() });
    // a tap on the camera view also places it; taps on the buttons do not count
    session.addEventListener('select', () => { if (!placed) wantPlace = true; });
    ui.overlay.addEventListener('beforexrselect', e => { if (e.target.closest('.xr-bar, .xr-top, .xr-place')) e.preventDefault(); });
    session.addEventListener('end', () => {
      renderer.setAnimationLoop(null);
      if (anchor && anchor.delete) { try { anchor.delete(); } catch (e) {} }
      if (hitSource && hitSource.cancel) { try { hitSource.cancel(); } catch (e) {} }
      root.visible = false; reticle.visible = false; turn.position.y = 0;
      ui.ended();
    });

    setMode('assembled'); ui.placed(false);

    let errShown = false, frames = 0, hitCount = 0;
    renderer.setAnimationLoop((time, frame) => { try {
      frames++;
      const dt = last ? Math.min(0.05, (time - last) / 1000) : 0.016; last = time;
      const ref = renderer.xr.getReferenceSpace();
      if (frame && ref) {
        const vpose = frame.getViewerPose(ref);
        if (vpose) {
          const t = vpose.transform; vp.set(t.position.x, t.position.y, t.position.z);
          q.set(t.orientation.x, t.orientation.y, t.orientation.z, t.orientation.w); dir.set(0, 0, -1).applyQuaternion(q);
          if (floorY === null) floorY = vp.y - EYE;
          // real floor from the phone, when it can see one (upward-facing surface below the phone)
          realNow = false; freshHit = null;
          if (hitSource) {
            const hits = frame.getHitTestResults(hitSource); hitCount = hits.length;
            for (let i = 0; i < hits.length && !realNow; i++) {
              const hp = hits[i].getPose(ref); if (!hp) continue;
              hm.fromArray(hp.transform.matrix); up.set(hm.elements[4], hm.elements[5], hm.elements[6]);
              if (up.y > 0.8 && hp.transform.position.y < vp.y - 0.3) {
                realNow = true; freshHit = hits[i]; floorReal = true; floorY = hp.transform.position.y;
                target.set(hp.transform.position.x, floorY, hp.transform.position.z);
              }
            }
          }
          if (!placed) {
            if (!realNow) {                              // no floor seen: where the phone is pointing, on the assumed floor
              let dist = 1.5;
              if (dir.y < -0.12) dist = Math.max(0.7, Math.min(3, Math.hypot(dir.x, dir.z) * ((floorY - vp.y) / dir.y)));
              const hl = Math.hypot(dir.x, dir.z) || 1;
              target.set(vp.x + dir.x / hl * dist, floorY, vp.z + dir.z / hl * dist);
            }
            if (!havePose) { pos.copy(target); havePose = true; } else pos.lerp(target, 0.3);
            setRoot(); faceViewer(); root.visible = true; reticle.visible = true;
            ui.found(realNow);
            if (wantPlace) {
              wantPlace = false; placed = true; reticle.visible = false; yFix = 0;
              const done = a => { anchor = a; };
              try {
                if (freshHit && freshHit.createAnchor) freshHit.createAnchor().then(done).catch(() => {});
                else if (frame.createAnchor && global.XRRigidTransform) frame.createAnchor(new XRRigidTransform({ x: pos.x, y: pos.y, z: pos.z }), ref).then(done).catch(() => {});
              } catch (e) {}
              ui.placed(true, floorReal);
            }
          } else {
            if (anchor && frame.trackedAnchors && frame.trackedAnchors.has(anchor)) {
              const ap = frame.getPose(anchor.anchorSpace, ref);
              if (ap) { root.matrix.makeTranslation(ap.transform.position.x, ap.transform.position.y, ap.transform.position.z); root.matrixWorldNeedsUpdate = true; }
            }
            // placed on the assumed floor and the real floor shows up later: settle onto it
            if (realNow) { const ry = root.matrix.elements[13]; const want = floorY - ry; if (Math.abs(want) < 1.2) yFix = want; }
            turn.position.y += (yFix - turn.position.y) * Math.min(1, dt * 4);
          }
        } else if (!placed) { ui.tracking && ui.tracking(false); }
      }
      if (ui.debug && frames % 20 === 0) ui.debug('f' + frames + ' hits ' + hitCount + ' floor ' + (floorReal ? 'real' : 'est') + ' placed ' + placed + ' anchor ' + !!anchor);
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
