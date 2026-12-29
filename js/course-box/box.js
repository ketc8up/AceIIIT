// box.js - the 3D cardboard box. Needs three.js r128 and a loaded logo Image.
// Wrapped in an IIFE to prevent name collisions
(function () {
  const W = 1.6, H = 1.2, D = 1.2, T = 0.02;
  const CARD_W = 0.9, CARD_D = 0.6, CARD_T = 0.04;
  const CLOSE_TOTAL = 6.2;
  const OPEN_TOTAL = 1.8;
  // A picked card pauses facing the shopper before it drops in (seconds)
  const SHOW_IN = 0.35, SHOW_HOLD = 1.1, SHOW_FLY = 0.5;
  // While closing, the camera rests over the open box between these times
  const PEEK_START = 2.0, PEEK_END = 3.4;
  const GOLD = "#c9962e";

  let renderer, scene, camera, stage, tape, logo;
  let flaps = [];
  let cards = [];
  let removingCards = [];
  let mode = "open";       // open, closing, closed, opening
  let modeTime = 0;
  let doneCallback = null;
  let openedCallback = null;
  
  let animationId = null;
  let resizeObserver = null;
  let isVisible = true;
  let intersectionObserver = null;

  const homePos = new THREE.Vector3(0, 2.7, 5.0);
  const homeLook = new THREE.Vector3(0, 0.6, 0);
  const endPos = new THREE.Vector3(0, 0.9, 5.6);
  const endLook = new THREE.Vector3(0, 0.65, 0);
  const lookPoint = new THREE.Vector3();
  let posCurve, lookCurve;
  let coveredPx = 0;       // how much of the stage's bottom edge the summary hides
  
  // Track materials and geometries for disposal
  let geometries = [];
  let materials = [];
  let textures = [];

  function registerGeom(g) { geometries.push(g); return g; }
  function registerMat(m) { materials.push(m); return m; }
  function registerTex(t) { textures.push(t); return t; }

  function makeCardboard(r, g, b) {
    const c = document.createElement("canvas");
    c.width = 256; c.height = 256;
    const ctx = c.getContext("2d");
    ctx.fillStyle = "rgb(" + r + "," + g + "," + b + ")";
    ctx.fillRect(0, 0, 256, 256);
    const grad = ctx.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, "rgba(255,235,200,0.10)");
    grad.addColorStop(1, "rgba(90,55,20,0.10)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 2500; i++) {
      if (Math.random() < 0.5) ctx.fillStyle = "rgba(90,55,20," + (Math.random() * 0.05) + ")";
      else ctx.fillStyle = "rgba(255,240,215," + (Math.random() * 0.06) + ")";
      ctx.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.encoding = THREE.sRGBEncoding;
    tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    return registerTex(tex);
  }

  function makeMat(tex) {
    return registerMat(new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85, metalness: 0 }));
  }

  function makeSymbolsTexture() {
    const c = document.createElement("canvas");
    c.width = 512; c.height = 160;
    const ctx = c.getContext("2d");
    ctx.strokeStyle = "#4a3320"; ctx.fillStyle = "#4a3320"; ctx.lineWidth = 9; ctx.lineCap = "round";
    const arrowX = [50, 95];
    for (let i = 0; i < arrowX.length; i++) {
      const x = arrowX[i];
      ctx.beginPath(); ctx.moveTo(x, 135); ctx.lineTo(x, 45); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x - 16, 60); ctx.lineTo(x, 28); ctx.lineTo(x + 16, 60); ctx.closePath(); ctx.fill();
    }
    ctx.beginPath(); ctx.moveTo(30, 145); ctx.lineTo(115, 145); ctx.stroke();
    ctx.beginPath(); ctx.arc(256, 85, 58, Math.PI, 0); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(256, 85); ctx.lineTo(256, 132); ctx.arc(244, 132, 12, 0, Math.PI); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(378, 25); ctx.lineTo(442, 25); ctx.quadraticCurveTo(442, 88, 410, 92);
    ctx.quadraticCurveTo(378, 88, 378, 25); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(410, 92); ctx.lineTo(410, 140); ctx.moveTo(388, 142); ctx.lineTo(432, 142); ctx.stroke();
    const tex = new THREE.CanvasTexture(c);
    tex.encoding = THREE.sRGBEncoding;
    tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    return registerTex(tex);
  }

  function makeLogoPlane(width) {
    const tex = new THREE.Texture(logo);
    tex.needsUpdate = true; tex.encoding = THREE.sRGBEncoding; tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    registerTex(tex);
    const mat = registerMat(new THREE.MeshStandardMaterial({ map: tex, transparent: true, opacity: 0.92, roughness: 0.95, depthWrite: false }));
    return new THREE.Mesh(registerGeom(new THREE.PlaneGeometry(width, width * logo.height / logo.width)), mat);
  }

  function makeTapeTexture() {
    const c = document.createElement("canvas");
    c.width = 1400; c.height = 190;
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#e6cf98"; ctx.fillRect(0, 0, 1400, 190);
    const lh = 110; const lw = lh * logo.width / logo.height;
    for (let x = 60; x < 1400; x += 440) ctx.drawImage(logo, x, (190 - lh) / 2, lw, lh);
    const tex = new THREE.CanvasTexture(c);
    tex.encoding = THREE.sRGBEncoding; tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    return registerTex(tex);
  }

  function makeCardTexture(tag, title, priceText, free) {
    const c = document.createElement("canvas");
    c.width = 1024; c.height = 682;
    const ctx = c.getContext("2d");
    ctx.scale(2, 2); // drawn in 512 x 341 units
    ctx.fillStyle = "#fffdf7"; ctx.fillRect(0, 0, 512, 341);
    ctx.fillStyle = "#f3ece0"; ctx.fillRect(0, 0, 512, 84);
    const lh = 54; ctx.drawImage(logo, 24, 15, lh * logo.width / logo.height, lh);
    ctx.fillStyle = GOLD; ctx.fillRect(0, 84, 512, 6);
    ctx.fillStyle = "#777"; ctx.font = "bold 22px monospace"; ctx.fillText(tag, 24, 122);
    ctx.fillStyle = "#111"; ctx.font = "bold 54px Arial";
    const words = title.split(" "); let line = ""; let y = 178;
    for (let i = 0; i < words.length; i++) {
      const test = line + words[i] + " ";
      if (ctx.measureText(test).width > 460 && line !== "") { ctx.fillText(line, 24, y); line = words[i] + " "; y += 56; }
      else line = test;
    }
    ctx.fillText(line, 24, y);
    if (free) {
      ctx.fillStyle = "#e3f5ea"; ctx.fillRect(24, 272, 110, 42);
      ctx.fillStyle = "#1f7a4d"; ctx.font = "bold 26px Arial"; ctx.fillText("FREE", 46, 302);
    } else {
      ctx.fillStyle = "#111"; ctx.font = "bold 46px Arial"; ctx.fillText(priceText, 24, 314);
      ctx.fillStyle = "#999"; ctx.font = "bold 18px monospace"; ctx.fillText("ONE-TIME", 390, 312);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.encoding = THREE.sRGBEncoding; tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    return registerTex(tex);
  }

  function isFallbackRequired() {
    try {
      const canvas = document.createElement('canvas');
      return !(window.WebGLRenderingContext && (canvas.getContext('webgl') || canvas.getContext('experimental-webgl')));
    } catch (e) {
      return true;
    }
  }

  function buildFallback() {
    stage.innerHTML = '<div style="width:100%;height:100%;display:flex;align-items:center;justify-content:center;background:#f3ece0;border-radius:12px;font-size:48px;">📦</div>';
    if (openedCallback) openedCallback();
  }

  function initBox(stageElement, logoImage, onOpened) {
    stage = stageElement; logo = logoImage; openedCallback = onOpened;
    
    if (isFallbackRequired() || typeof THREE === "undefined") {
      buildFallback();
      return;
    }

    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setClearColor(0x000000, 0);
    stage.appendChild(renderer.domElement);

    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(35, 1, 0.05, 60);

    scene.add(new THREE.HemisphereLight(0xffffff, 0xcdb89a, 0.8));
    const key = new THREE.DirectionalLight(0xfff4e5, 0.8);
    key.position.set(3.5, 6, 4); key.castShadow = true; key.shadow.mapSize.set(2048, 2048);
    key.shadow.camera.left = -4; key.shadow.camera.right = 4; key.shadow.camera.top = 4; key.shadow.camera.bottom = -4;
    key.shadow.camera.near = 1; key.shadow.camera.far = 20; key.shadow.bias = -0.0006;
    scene.add(key);

    const fill = new THREE.DirectionalLight(0xffffff, 0.25);
    fill.position.set(-4, 2, 3);
    scene.add(fill);

    const floorMat = registerMat(new THREE.ShadowMaterial({ opacity: 0.22 }));
    const floor = new THREE.Mesh(registerGeom(new THREE.PlaneGeometry(40, 40)), floorMat);
    floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true;
    scene.add(floor);

    const sc = document.createElement("canvas");
    sc.width = 128; sc.height = 128;
    const sctx = sc.getContext("2d");
    const sg = sctx.createRadialGradient(64, 64, 10, 64, 64, 64);
    sg.addColorStop(0, "rgba(0,0,0,0.5)"); sg.addColorStop(1, "rgba(0,0,0,0)");
    sctx.fillStyle = sg; sctx.fillRect(0, 0, 128, 128);
    const contactTex = registerTex(new THREE.CanvasTexture(sc));
    const contactMat = registerMat(new THREE.MeshBasicMaterial({ map: contactTex, transparent: true, depthWrite: false }));
    const contact = new THREE.Mesh(registerGeom(new THREE.PlaneGeometry(W + 1.4, D + 1.4)), contactMat);
    contact.rotation.x = -Math.PI / 2; contact.position.y = 0.002;
    scene.add(contact);

    const outer = makeMat(makeCardboard(198, 156, 106));
    const inner = makeMat(makeCardboard(208, 168, 118));
    const edge = registerMat(new THREE.MeshStandardMaterial({ color: 0xb08a5a, roughness: 1 }));

    const bottom = new THREE.Mesh(registerGeom(new THREE.BoxGeometry(W - 2 * T, T, D - 2 * T)), [edge, edge, inner, outer, edge, edge]);
    bottom.position.y = T / 2; bottom.receiveShadow = true;
    scene.add(bottom);

    function addWall(width, dist, rotY) {
      const g = new THREE.Group();
      const m = new THREE.Mesh(registerGeom(new THREE.BoxGeometry(width, H, T)), [edge, edge, edge, edge, outer, inner]);
      m.position.set(0, H / 2, dist - T / 2); m.castShadow = true; m.receiveShadow = true;
      g.rotation.y = rotY; g.add(m); scene.add(g);
    }
    addWall(W, D / 2, 0); addWall(W, D / 2, Math.PI); addWall(D - 2 * T, W / 2, -Math.PI / 2); addWall(D - 2 * T, W / 2, Math.PI / 2);

    const frontLogo = makeLogoPlane(0.9); frontLogo.position.set(0, H * 0.55, D / 2 + 0.003); scene.add(frontLogo);
    const leftLogo = makeLogoPlane(0.7); leftLogo.rotation.y = -Math.PI / 2; leftLogo.position.set(-(W / 2 + 0.003), H * 0.5, 0); scene.add(leftLogo);
    const rightLogo = makeLogoPlane(0.7); rightLogo.rotation.y = Math.PI / 2; rightLogo.position.set(W / 2 + 0.003, H * 0.5, 0); scene.add(rightLogo);

    const symbolsTex = makeSymbolsTexture();
    const symbolsMat = registerMat(new THREE.MeshStandardMaterial({ map: symbolsTex, transparent: true, opacity: 0.85, roughness: 0.95, depthWrite: false }));
    const symbols = new THREE.Mesh(registerGeom(new THREE.PlaneGeometry(0.5, 0.156)), symbolsMat);
    symbols.position.set(0.5, 0.17, D / 2 + 0.003); scene.add(symbols);

    function addFlap(px, py, pz, sizeX, sizeZ, offX, offZ, axis, sign, maxAngle, c0, o0) {
      const pivot = new THREE.Group(); pivot.position.set(px, py, pz);
      const m = new THREE.Mesh(registerGeom(new THREE.BoxGeometry(sizeX, T, sizeZ)), [edge, edge, outer, inner, edge, edge]);
      m.position.set(offX, T / 2, offZ); m.castShadow = true; m.receiveShadow = true;
      pivot.add(m); scene.add(pivot);
      flaps.push({ pivot: pivot, axis: axis, sign: sign, maxAngle: maxAngle, c0: c0, o0: o0 });
      return pivot;
    }

    const majorLen = D / 2 - T / 2 - 0.003; const minorLen = D / 2 - 0.02;
    const major = 140 * Math.PI / 180; const minor = 115 * Math.PI / 180;
    const frontFlap = addFlap(0, H + T, D / 2 - T / 2, W - 0.004, majorLen, 0, -majorLen / 2, "x", 1, major, 3.9, 0.15);
    addFlap(0, H + T, -(D / 2 - T / 2), W - 0.004, majorLen, 0, majorLen / 2, "x", -1, major, 3.7, 0.0);
    addFlap(-(W / 2 - T / 2), H, 0, minorLen, D - 2 * T - 0.01, minorLen / 2, 0, "z", 1, minor, 3.3, 0.3);
    addFlap(W / 2 - T / 2, H, 0, minorLen, D - 2 * T - 0.01, -minorLen / 2, 0, "z", -1, minor, 3.35, 0.35);

    const flapLogo = makeLogoPlane(0.7); flapLogo.rotation.x = -Math.PI / 2; flapLogo.position.set(0, T + 0.003, -majorLen / 2); frontFlap.add(flapLogo);

    const tg = registerGeom(new THREE.PlaneGeometry(W, 0.22)); tg.translate(W / 2, 0, 0);
    const tmat = registerMat(new THREE.MeshStandardMaterial({ map: makeTapeTexture(), roughness: 0.25, transparent: true, opacity: 0.93 }));
    tape = new THREE.Mesh(tg, tmat);
    tape.rotation.x = -Math.PI / 2; tape.position.set(-W / 2, H + 2 * T + 0.004, 0); tape.receiveShadow = true; tape.visible = false;
    scene.add(tape);

    const posList = [[0, 2.7, 5.0], [0, 3.3, 2.4], [0, 2.5, 0.5], [0, 2.4, 4.4], [0, 0.9, 5.6]];
    const lookList = [[0, 0.6, 0], [0, 0.3, 0], [0, 0.1, 0], [0, 0.8, 0], [0, 0.65, 0]];
    posCurve = new THREE.CatmullRomCurve3(posList.map(function (p) { return new THREE.Vector3(p[0], p[1], p[2]); }));
    lookCurve = new THREE.CatmullRomCurve3(lookList.map(function (p) { return new THREE.Vector3(p[0], p[1], p[2]); }));

    resizeObserver = new ResizeObserver(() => resize());
    resizeObserver.observe(stage);
    
    intersectionObserver = new IntersectionObserver((entries) => {
      isVisible = entries[0].isIntersecting;
    });
    intersectionObserver.observe(stage);

    resize();
    lastTime = performance.now() / 1000;
    frame();
  }

  function resize() {
    if (!renderer) return;
    const w = stage.clientWidth, h = stage.clientHeight;
    if (w === 0 || h === 0) return;
    renderer.setSize(w, h);
    camera.aspect = w / h;
    camera.fov = (w / h < 1) ? 50 : 35;
    camera.updateProjectionMatrix();
  }

  function prog(t, a, b) { return Math.min(1, Math.max(0, (t - a) / (b - a))); }
  function smooth(x) { return x * x * (3 - 2 * x); }
  function easeOutBack(x) { const c1 = 1.2; const c3 = c1 + 1; return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2); }

  function getBoxMode() { return mode; }

  // Lay the cards side by side on the box floor so none hides another.
  // Picked courses come first, the free study material last.
  function restack() {
    const order = cards.filter(function (c) { return !c.free; }).concat(cards.filter(function (c) { return c.free; }));
    const n = order.length;
    const cols = n > 2 ? 2 : 1;
    const rows = Math.ceil(n / cols);
    const scale = cols === 2 ? 0.82 : (rows === 2 ? 0.92 : 1);
    for (let i = 0; i < n; i++) {
      const c = order[i];
      const row = Math.floor(i / cols);
      const inRow = Math.min(cols, n - row * cols);
      c.slotX = (i % cols - (inRow - 1) / 2) * (CARD_W * scale + 0.03);
      c.slotZ = (row - (rows - 1) / 2) * (CARD_D * scale + 0.02);
      c.scale = scale;
      c.targetY = T + CARD_T / 2;
    }
  }

  // Where a card pauses: centred in front of the open-box camera, facing it
  function showPose() {
    const cam = new THREE.PerspectiveCamera();
    cam.position.copy(homePos); cam.lookAt(homeLook); cam.updateMatrixWorld();
    const view = 2 * Math.tan(camera.fov * Math.PI / 360);
    const dist = Math.max(CARD_W / (0.56 * view * camera.aspect), CARD_D / (0.56 * view));
    const tilt = new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0));
    return {
      pos: new THREE.Vector3(0, 0.02 * dist, -dist).applyMatrix4(cam.matrixWorld),
      quat: cam.quaternion.clone().multiply(tilt)
    };
  }

  function wantsLessMotion() { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; }

  // Cut a card's pause short so it heads into the box now
  function releaseShown() {
    for (let i = 0; i < cards.length; i++) {
      const c = cards[i];
      if (c.show && c.showTime < SHOW_IN + SHOW_HOLD) {
        c.show = { pos: c.mesh.position.clone(), quat: c.mesh.quaternion.clone() };
        c.showTime = SHOW_IN + SHOW_HOLD;
      }
    }
  }

  // show: pause the card in front of the shopper before it drops in
  function addToBox(id, tag, title, priceText, free, wait, show) {
    if (!renderer) return; // Fallback mode
    const white = registerMat(new THREE.MeshStandardMaterial({ color: 0xf4f0e6, roughness: 0.6 }));
    const face = registerMat(new THREE.MeshStandardMaterial({ map: makeCardTexture(tag, title, priceText, free), roughness: 0.6 }));
    const mesh = new THREE.Mesh(registerGeom(new THREE.BoxGeometry(CARD_W, CARD_T, CARD_D)), [white, white, face, white, white, white]);
    mesh.castShadow = true; mesh.receiveShadow = true;
    mesh.position.set((Math.random() - 0.5) * 0.25, 3.6, (Math.random() - 0.5) * 0.25);
    mesh.rotation.y = (Math.random() - 0.5) * 0.7; mesh.rotation.x = (Math.random() - 0.5) * 1.0; mesh.rotation.z = (Math.random() - 0.5) * 0.6;
    scene.add(mesh);
    if (show) releaseShown(); // one card on show at a time
    cards.push({
      id: id, mesh: mesh, free: free, y: 3.6, vy: 0, targetY: 0, settled: false, wait: wait,
      show: show ? showPose() : null, showTime: 0,
      fromPos: mesh.position.clone(), fromQuat: mesh.quaternion.clone()
    });
    restack();
  }

  function removeFromBox(id) {
    if (!renderer) return; // Fallback mode
    for (let i = 0; i < cards.length; i++) {
      if (cards[i].id === id) {
        const c = cards[i];
        c.y = c.mesh.position.y;
        c.vy = 4.0; // Initial upward velocity burst
        c.settled = false;
        c.wait = 0;
        removingCards.push(c);
        cards.splice(i, 1);
        break;
      }
    }
    restack();
  }

  function checkoutBox(onDone) {
    if (mode !== "open") return;
    if (!renderer) {
      if (onDone) onDone();
      return;
    }
    
    // Check for reduced motion
    if (wantsLessMotion()) {
      mode = "closed";
      tape.visible = true;
      tape.scale.x = 1;
      updateFlaps();
      updateCamera();
      renderer.render(scene, camera);
      if (onDone) onDone();
      return;
    }

    // On wide screens the summary overlaps the stage; on phones it slides under it
    const summary = document.getElementById("summary");
    coveredPx = 0;
    if (summary && getComputedStyle(stage.parentElement).position !== "sticky") {
      coveredPx = Math.max(0, stage.getBoundingClientRect().bottom - summary.getBoundingClientRect().top);
      if (coveredPx > stage.clientHeight / 2) coveredPx = 0;
    }

    releaseShown();
    mode = "closing";
    modeTime = 0;
    doneCallback = onDone;
  }

  function reopenBox() {
    if (!renderer) return;
    tape.visible = false;
    mode = "opening";
    modeTime = 0;
  }

  function updateFlaps() {
    if (!renderer) return;
    for (let i = 0; i < flaps.length; i++) {
      const f = flaps[i]; let angle = f.maxAngle;
      if (mode === "closing") angle = f.maxAngle * (1 - smooth(prog(modeTime, f.c0, f.c0 + 1.0)));
      else if (mode === "closed") angle = 0;
      else if (mode === "opening") angle = f.maxAngle * easeOutBack(prog(modeTime, f.o0, f.o0 + 1.1));
      f.pivot.rotation[f.axis] = f.sign * angle;
    }
  }

  function updateCamera() {
    if (!renderer) return;
    if (mode === "closing") {
      const u = 0.5 * smooth(prog(modeTime, 0, PEEK_START)) + 0.5 * smooth(prog(modeTime, PEEK_END, CLOSE_TOTAL));
      posCurve.getPoint(u, camera.position); lookCurve.getPoint(u, lookPoint);
    } else if (mode === "closed") {
      camera.position.copy(endPos); lookPoint.copy(endLook);
    } else if (mode === "opening") {
      const k = smooth(prog(modeTime, 0, 1.5));
      camera.position.lerpVectors(endPos, homePos, k); lookPoint.lerpVectors(endLook, homeLook, k);
    } else {
      camera.position.copy(homePos); lookPoint.copy(homeLook);
    }
    camera.lookAt(lookPoint);

    // Keep the cards clear of the summary while the camera looks into the box
    const lift = mode === "closing" ? smooth(prog(modeTime, 0.8, PEEK_START)) * (1 - smooth(prog(modeTime, PEEK_END, PEEK_END + 1.2))) : 0;
    if (coveredPx && lift > 0) {
      const w = stage.clientWidth, h = stage.clientHeight;
      camera.setViewOffset(w, h, 0, lift * coveredPx / 2, w, h);
    } else if (camera.view && camera.view.enabled) {
      camera.clearViewOffset();
    }
  }

  const flat = new THREE.Quaternion();
  const above = new THREE.Vector3();
  // Returns true while the card is still on show or on its way to the box
  function updateShown(c, dt) {
    c.showTime += dt;
    const out = SHOW_IN + SHOW_HOLD;
    const calm = wantsLessMotion();
    if (c.showTime < out) {
      const k = calm ? 1 : smooth(prog(c.showTime, 0, SHOW_IN));
      c.mesh.position.lerpVectors(c.fromPos, c.show.pos, k);
      c.mesh.quaternion.copy(c.fromQuat).slerp(c.show.quat, k);
      return true;
    }
    if (calm) {
      c.show = null; c.y = c.targetY; c.settled = true;
      c.mesh.position.set(c.slotX, c.y, c.slotZ); c.mesh.quaternion.copy(flat);
      return false;
    }
    const k = smooth(prog(c.showTime, out, out + SHOW_FLY));
    above.set(c.slotX, 1.9, c.slotZ);
    c.mesh.position.lerpVectors(c.show.pos, above, k);
    c.mesh.position.y += 0.35 * Math.sin(Math.PI * k);
    c.mesh.quaternion.copy(c.show.quat).slerp(flat, k);
    if (k < 1) return true;
    c.show = null; c.y = 1.9; c.vy = -1;
    return false;
  }

  function updateCards(dt) {
    if (!renderer) return;
    for (let i = 0; i < cards.length; i++) {
      const c = cards[i];
      if (c.wait > 0) { c.wait -= dt; continue; }
      if (c.show && updateShown(c, dt)) continue;
      // Slide to this card's place on the floor; it moves when others come or go
      const g = Math.min(1, dt * 8);
      c.mesh.position.x += (c.slotX - c.mesh.position.x) * g;
      c.mesh.position.z += (c.slotZ - c.mesh.position.z) * g;
      c.mesh.rotation.y += (0 - c.mesh.rotation.y) * g;
      c.mesh.scale.setScalar(c.mesh.scale.x + (c.scale - c.mesh.scale.x) * g);
      if (c.settled) continue;
      c.vy -= 9 * dt; c.y += c.vy * dt;
      if (c.y <= c.targetY) {
        c.y = c.targetY;
        if (c.vy < -1.2) c.vy = -c.vy * 0.25;
        else { c.vy = 0; c.settled = true; c.mesh.rotation.x = 0; c.mesh.rotation.z = 0; }
      }
      c.mesh.position.y = c.y;
      const k = Math.min(1, dt * 4);
      c.mesh.rotation.x += (0 - c.mesh.rotation.x) * k; c.mesh.rotation.z += (0 - c.mesh.rotation.z) * k;
    }
    
    // Animate cards jumping out of the box
    for (let i = removingCards.length - 1; i >= 0; i--) {
      const c = removingCards[i];
      c.vy += 18 * dt; // Accelerate upwards
      c.y += c.vy * dt;
      c.mesh.position.y = c.y;
      c.mesh.rotation.x += dt * 6; // Spin as they fly out
      c.mesh.rotation.z += dt * 4;
      if (c.y > 6.0) { // Off screen
        scene.remove(c.mesh);
        removingCards.splice(i, 1);
      }
    }
  }

  let lastTime = 0;
  function frame() {
    if (!renderer) return;
    animationId = requestAnimationFrame(frame);
    
    // Pause rendering if tab hidden or section scrolled out of view
    if (document.hidden || !isVisible) return;
    
    const now = performance.now() / 1000;
    const dt = Math.min(now - lastTime, 0.05);
    lastTime = now;
    modeTime += dt;

    if (mode === "closing") {
      tape.visible = modeTime > 4.9;
      tape.scale.x = Math.max(0.001, prog(modeTime, 4.9, 5.5));
      if (modeTime >= CLOSE_TOTAL) {
        mode = "closed"; tape.scale.x = 1;
        if (doneCallback) {
          const cb = doneCallback;
          doneCallback = null;
          cb();
        }
      }
    }
    if (mode === "opening" && modeTime >= OPEN_TOTAL) {
      mode = "open";
      if (openedCallback) {
        const cb = openedCallback;
        openedCallback = null;
        cb();
      }
    }

    updateFlaps();
    updateCamera();
    updateCards(dt);
    renderer.render(scene, camera);
    
    // Show stamp badge only when box is fully open and static (not animating)
    const badgeEl = stage && stage.parentElement && stage.parentElement.querySelector("#badge");
    if (badgeEl) {
      const isStatic = (mode === "open");
      badgeEl.classList.toggle("badge-visible", isStatic);
    }
  }
  
  function destroyBox() {
    if (animationId !== null) cancelAnimationFrame(animationId);
    if (resizeObserver) resizeObserver.disconnect();
    if (intersectionObserver) intersectionObserver.disconnect();
    
    geometries.forEach(g => g.dispose());
    materials.forEach(m => m.dispose());
    textures.forEach(t => t.dispose());
    
    if (renderer && stage && stage.contains(renderer.domElement)) {
      stage.removeChild(renderer.domElement);
    }
    renderer = null;
  }

  // Export functions
  window.BoxDemo = {
    initBox,
    addToBox,
    removeFromBox,
    checkoutBox,
    reopenBox,
    getBoxMode,
    destroyBox
  };
})();
