// box.js - the 3D cardboard box. Needs three.js r128 and a loaded logo Image.
// Wrapped in an IIFE to prevent name collisions
(function () {
  const W = 1.6, H = 1.2, D = 1.2, T = 0.02;
  const CARD_W = 0.9, CARD_D = 0.6, CARD_T = 0.012;
  const CLOSE_TOTAL = 6.2;
  const OPEN_TOTAL = 1.8;
  // A picked card swings in, is held up to the shopper, is carried over the box
  // and let go (seconds)
  const SWING = 0.6, HOLD = 0.95, CARRY = 0.62, LET_GO = 0.44;
  const GRAVITY = 11;
  const LIFT_OUT = 0.75;
  const PILE_STEP = 0.028;
  // While closing, the camera lingers over the open box between these times
  const PEEK_START = 1.9, PEEK_END = 3.5;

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
  let keyLight = null;
  let closeUp = false;
  let coveredPx = 0;       // how much of the stage's bottom edge the summary hides
  
  // Track materials and geometries for disposal
  let geometries = [];
  let materials = [];
  let textures = [];

  // Rendering stops while nothing moves; wake() keeps it going a little longer
  let awakeUntil = 0;
  function wake() {
    awakeUntil = performance.now() + 400;
    if (renderer && animationId === null) {
      resumed = true;
      animationId = requestAnimationFrame(frame);
    }
  }
  let resumed = true;
  document.addEventListener("visibilitychange", function () { if (!document.hidden) wake(); });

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

  // ---- Packed cards, drawn like the guide covers: graph paper, ink, tape ----
  const INK = "#1d1a17", PAPER = "#fbf5ea", SHEET = "#efe6d4", YELLOW = "#f0dc9c", PINK = "#f3d3cc", PEN = "#c4282c";

  // A hand-drawn line through the points: straight runs get a small wobble
  function sketchPath(ctx, pts, closed, wobble) {
    const n = closed ? pts.length : pts.length - 1;
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const p = pts[i], q = pts[(i + 1) % pts.length];
      const dx = q[0] - p[0], dy = q[1] - p[1], len = Math.hypot(dx, dy) || 1;
      const steps = Math.max(1, Math.round(len / 16));
      for (let k = i === 0 ? 0 : 1; k <= steps; k++) {
        const t = k / steps, x = p[0] + dx * t, y = p[1] + dy * t;
        // Repeatable noise, faded out at the corners so the ends always meet
        const w = wobble * Math.sin(Math.PI * t) * (Math.sin(x * 0.11 + y * 0.07 + i * 2) + 0.6 * Math.sin(x * 0.23 - y * 0.19 + i));
        const px = x - dy / len * w, py = y + dx / len * w;
        if (i === 0 && k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
    }
    if (closed) ctx.closePath();
  }

  function sketchShape(ctx, pts, fill, width) {
    sketchPath(ctx, pts, true, 1.1);
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    ctx.strokeStyle = INK; ctx.lineWidth = width || 2.6; ctx.stroke();
  }

  function sketchLine(ctx, pts, color, width) {
    sketchPath(ctx, pts, false, 1.1);
    ctx.strokeStyle = color || INK; ctx.lineWidth = width || 2.6; ctx.stroke();
  }

  // A tilted sheet of paper with a flat shadow; draw(ctx) adds what is on it
  function sketchSheet(ctx, cx, cy, w, h, deg, fill, draw) {
    ctx.save();
    ctx.translate(cx, cy); ctx.rotate(deg * Math.PI / 180); ctx.translate(-w / 2, -h / 2);
    ctx.fillStyle = "rgba(29,26,23,0.1)"; ctx.fillRect(5, 6, w, h);
    sketchShape(ctx, [[0, 0], [w, 0], [w, h], [0, h]], fill);
    if (draw) draw();
    ctx.restore();
  }

  function sketchRules(ctx, x, y, widths, gap) {
    for (let i = 0; i < widths.length; i++) sketchLine(ctx, [[x, y + i * gap], [x + widths[i], y + i * gap]], "rgba(29,26,23,0.35)", 2.4);
  }

  // One small picture per course, in a 160 x 180 space
  const cardArt = {
    // Class + Notes: a ringed notebook over a loose sheet
    "class": function (ctx) {
      sketchSheet(ctx, 96, 94, 96, 130, 9, YELLOW);
      sketchSheet(ctx, 70, 92, 100, 136, -4, PAPER, function () {
        for (let y = 16; y < 130; y += 21) sketchLine(ctx, [[-7, y], [9, y]], INK, 2.8);
        ctx.fillStyle = INK; ctx.font = "700 30px Caveat, cursive"; ctx.fillText("notes", 26, 36);
        sketchLine(ctx, [[25, 45], [82, 43]], PEN, 3);
        sketchRules(ctx, 24, 66, [62, 50, 58, 38], 16);
      });
    },
    // Paid Mock Series: an answer sheet with bubbles filled in, and a pencil
    "mock": function (ctx) {
      sketchSheet(ctx, 70, 92, 108, 142, -4, PAPER, function () {
        const picks = [1, 3, 0, 2];
        for (let r = 0; r < 4; r++) {
          for (let k = 0; k < 4; k++) {
            ctx.beginPath(); ctx.arc(30 + k * 20, 28 + r * 25, 7, 0, Math.PI * 2);
            if (picks[r] === k) { ctx.fillStyle = INK; ctx.fill(); }
            ctx.strokeStyle = INK; ctx.lineWidth = 2; ctx.stroke();
          }
        }
        sketchLine(ctx, [[22, 125], [84, 123]], PEN, 3);
      });
      ctx.save();
      ctx.translate(126, 104); ctx.rotate(24 * Math.PI / 180);
      sketchShape(ctx, [[-9, -62], [9, -62], [9, 34], [-9, 34]], YELLOW);
      sketchShape(ctx, [[-9, -76], [9, -76], [9, -62], [-9, -62]], PINK);
      sketchShape(ctx, [[-9, 34], [9, 34], [0, 58]], SHEET);
      ctx.beginPath(); ctx.moveTo(-3, 50); ctx.lineTo(3, 50); ctx.lineTo(0, 58); ctx.closePath(); ctx.fillStyle = INK; ctx.fill();
      ctx.restore();
    },
    // Interview Guidance: a question and an answer
    "interview": function (ctx) {
      sketchShape(ctx, [[10, 18], [112, 14], [115, 82], [54, 85], [32, 106], [34, 86], [12, 87]], YELLOW);
      ctx.fillStyle = INK; ctx.font = "700 58px Caveat, cursive"; ctx.fillText("?", 52, 70);
      sketchShape(ctx, [[48, 100], [150, 97], [152, 160], [134, 161], [137, 179], [112, 162], [50, 164]], PAPER);
      sketchRules(ctx, 64, 118, [70, 56], 16);
      sketchLine(ctx, [[64, 150], [104, 148]], PEN, 3);
    },
    // Study Material: the same three sheets as the card in the course list
    "study": function (ctx) {
      sketchSheet(ctx, 38, 98, 72, 100, -9, SHEET);
      sketchSheet(ctx, 78, 90, 78, 114, 2, PAPER, function () {
        ctx.fillStyle = INK; ctx.font = "700 24px Caveat, cursive"; ctx.fillText("UGEE", 8, 31);
        sketchLine(ctx, [[9, 39], [46, 37]], PEN, 3);
        sketchRules(ctx, 10, 58, [48, 40, 44], 15);
      });
      sketchSheet(ctx, 124, 100, 66, 100, 10, YELLOW);
    }
  };

  function drawCard(ctx, id, tag, title, priceText, free) {
    ctx.setTransform(2, 0, 0, 2, 0, 0); // drawn in 512 x 341 units
    ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.textBaseline = "alphabetic"; ctx.textAlign = "left";

    // Graph paper with an inked edge and a strip of tape
    ctx.fillStyle = PAPER; ctx.fillRect(0, 0, 512, 341);
    // Paper fibres
    for (let i = 0; i < 900; i++) {
      const fx = (i * 137.5) % 512, fy = (i * 71.3 + (i % 7) * 13) % 341;
      ctx.fillStyle = i % 2 ? "rgba(120,95,60,0.07)" : "rgba(255,255,255,0.45)";
      ctx.fillRect(fx, fy, 1 + (i % 3), 0.8);
    }
    ctx.strokeStyle = "rgba(29,26,23,0.07)"; ctx.lineWidth = 1.2; ctx.beginPath();
    for (let x = 20; x < 512; x += 20) { ctx.moveTo(x, 0); ctx.lineTo(x, 341); }
    for (let y = 20; y < 341; y += 20) { ctx.moveTo(0, y); ctx.lineTo(512, y); }
    ctx.stroke();
    sketchShape(ctx, [[15, 15], [497, 15], [497, 326], [15, 326]], null, 2.8);
    ctx.save(); ctx.translate(262, 16); ctx.rotate(-0.03);
    ctx.fillStyle = "rgba(226,207,146,0.92)"; ctx.fillRect(-58, -15, 116, 32);
    ctx.strokeStyle = "rgba(168,132,17,0.35)"; ctx.lineWidth = 1.5; ctx.strokeRect(-58, -15, 116, 32);
    ctx.restore();

    // Logo top right; tag and title top left, where a pile leaves them showing
    const lh = 38, lw = lh * logo.width / logo.height; ctx.drawImage(logo, 480 - lw, 30, lw, lh);
    ctx.fillStyle = "#6f675d"; ctx.font = "700 19px 'Space Mono', monospace"; ctx.fillText(tag, 34, 56);

    // Title, with a red pen stroke under its last line
    ctx.fillStyle = INK; ctx.font = "700 54px Manrope, Arial, sans-serif";
    const words = title.split(" "); let line = words[0]; let y = 112;
    for (let i = 1; i < words.length; i++) {
      if (ctx.measureText(line + " " + words[i]).width > 296) { ctx.fillText(line, 32, y); line = words[i]; y += 56; }
      else line += " " + words[i];
    }
    ctx.fillText(line, 32, y);
    const lineEnd = 32 + ctx.measureText(line).width;
    ctx.beginPath(); ctx.moveTo(34, y + 17); ctx.quadraticCurveTo((34 + lineEnd) / 2, y + 10, lineEnd, y + 14);
    ctx.strokeStyle = PEN; ctx.lineWidth = 4.5; ctx.stroke();

    // Price, or "Free", on a yellow tag
    const label = free ? "Free" : priceText;
    ctx.font = free ? "700 44px Caveat, cursive" : "700 36px Manrope, Arial, sans-serif";
    const tagW = ctx.measureText(label).width + 32;
    ctx.save(); ctx.translate(34, 246); ctx.rotate(-0.025);
    ctx.fillStyle = "rgba(29,26,23,0.1)"; ctx.fillRect(5, 6, tagW, 52);
    sketchShape(ctx, [[0, 0], [tagW, 0], [tagW, 52], [0, 52]], YELLOW);
    ctx.fillStyle = INK; ctx.fillText(label, 16, 39);
    ctx.restore();
    if (!free) {
      ctx.fillStyle = "#6f675d"; ctx.font = "700 16px 'Space Mono', monospace"; ctx.fillText("ONE-TIME", 34 + tagW + 18, 279);
    }

    if (cardArt[id]) {
      ctx.save(); ctx.translate(326, 100); cardArt[id](ctx); ctx.restore();
    }
  }

  let fontsReady = false;
  function cardFonts(text) {
    if (fontsReady || !document.fonts || !document.fonts.load) return Promise.resolve();
    return Promise.all([
      document.fonts.load("700 54px Manrope", text),
      document.fonts.load("700 44px Caveat", "Free UGEE notes ?"),
      document.fonts.load("700 19px 'Space Mono'", text + "ONE-TIME")
    ]).then(function () { fontsReady = true; }).catch(function () {});
  }

  function makeCardTexture(id, tag, title, priceText, free) {
    const c = document.createElement("canvas");
    c.width = 1024; c.height = 682;
    const ctx = c.getContext("2d");
    drawCard(ctx, id, tag, title, priceText, free);
    const tex = new THREE.CanvasTexture(c);
    tex.encoding = THREE.sRGBEncoding; tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    // A canvas does not wait for web fonts: draw again if they were not here yet
    if (!fontsReady) {
      cardFonts(tag + title + priceText).then(function () {
        drawCard(ctx, id, tag, title, priceText, free);
        tex.needsUpdate = true;
        wake();
      });
    }
    return registerTex(tex);
  }

  // Card materials are made once per course and reused, so picking a course
  // never has to draw or upload a texture in the middle of the animation
  const stock = {};
  function cardMaterials(id, tag, title, priceText, free) {
    if (!stock[id]) {
      // Tinted down so the bright scene lights the paper to its true colour,
      // with a little warm light bounced off the cardboard so shade is not grey
      const face = makeCardTexture(id, tag, title, priceText, free);
      const tint = new THREE.Color(0.5, 0.5, 0.5), bounce = new THREE.Color(0.35, 0.32, 0.27);
      stock[id] = [
        registerMat(new THREE.MeshStandardMaterial({ map: face, color: tint, emissiveMap: face, emissive: bounce, roughness: 0.92 })),
        registerMat(new THREE.MeshStandardMaterial({ color: 0xcfc6b4, roughness: 0.95 }))
      ];
    }
    return stock[id];
  }

  // A thin card with rounded corners, cut into strips so it can bend.
  // Group 0 is the printed face, group 1 the back and the edges.
  const CORNER = 0.035;
  function makeCardGeometry() {
    const hw = CARD_W / 2, hd = CARD_D / 2, ROWS = 8;
    const xs = [];
    for (let i = 0; i <= 5; i++) xs.push(-hw + CORNER * (1 - Math.cos(i / 5 * Math.PI / 2)));
    for (let i = 1; i < 14; i++) xs.push(-hw + CORNER + (CARD_W - 2 * CORNER) * i / 14);
    for (let i = 5; i >= 0; i--) xs.push(hw - CORNER * (1 - Math.cos(i / 5 * Math.PI / 2)));
    const halfDepth = function (x) {
      const into = Math.abs(x) - (hw - CORNER);
      return into <= 0 ? hd : hd - CORNER + Math.sqrt(Math.max(0, CORNER * CORNER - into * into));
    };
    const pos = [], uv = [], face = [], rest = [];
    const cols = xs.length, ring = ROWS + 1;
    function sheet(y) {
      const start = pos.length / 3;
      for (let i = 0; i < cols; i++) for (let j = 0; j < ring; j++) {
        const z = halfDepth(xs[i]) * (j / ROWS * 2 - 1);
        pos.push(xs[i], y, z); uv.push(xs[i] / CARD_W + 0.5, 0.5 - z / CARD_D);
      }
      return start;
    }
    const top = sheet(CARD_T / 2), under = sheet(-CARD_T / 2);
    for (let i = 0; i < cols - 1; i++) for (let j = 0; j < ROWS; j++) {
      const a = i * ring + j, b = a + 1, c = a + ring, d = c + 1;
      face.push(top + a, top + b, top + c, top + b, top + d, top + c);
      rest.push(under + a, under + c, under + b, under + b, under + c, under + d);
    }
    // Edge: walk round the outline once
    const outline = [];
    for (let i = 0; i < cols; i++) outline.push(i * ring);
    for (let j = 1; j < ring; j++) outline.push((cols - 1) * ring + j);
    for (let i = cols - 2; i >= 0; i--) outline.push(i * ring + ROWS);
    for (let j = ROWS - 1; j > 0; j--) outline.push(j);
    const rimTop = pos.length / 3, count = outline.length;
    for (let s = 0; s < 2; s++) outline.forEach(function (k) {
      const from = (s ? under : top) + k;
      pos.push(pos[from * 3], pos[from * 3 + 1], pos[from * 3 + 2]); uv.push(0, 0);
    });
    for (let k = 0; k < count; k++) {
      const a = rimTop + k, b = rimTop + (k + 1) % count;
      rest.push(a, b, a + count, b, b + count, a + count);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(face.concat(rest));
    g.addGroup(0, face.length, 0); g.addGroup(face.length, rest.length, 1);
    g.computeVertexNormals();
    g.userData.flat = new Float32Array(pos);
    return g;
  }

  // Curl the short ends up (positive) or down (negative) by `amount`
  function bendCard(c, amount) {
    if (Math.abs(amount - c.bent) < 0.0004) return;
    c.bent = amount;
    const g = c.mesh.geometry, p = g.attributes.position, rest = g.userData.flat, hw = CARD_W / 2, hd = CARD_D / 2;
    for (let i = 0; i < p.count; i++) {
      const x = rest[i * 3] / hw, z = rest[i * 3 + 2] / hd;
      p.array[i * 3 + 1] = rest[i * 3 + 1] + amount * (x * x + 0.25 * x * z - 0.33);
    }
    p.needsUpdate = true;
    g.computeVertexNormals();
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
    keyLight = key;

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
      isVisible = entries[entries.length - 1].isIntersecting; // the latest one
      wake();
    });
    intersectionObserver.observe(stage);

    resize();
    wake();
  }

  function resize() {
    if (!renderer) return;
    const w = stage.clientWidth, h = stage.clientHeight;
    if (w === 0 || h === 0) return;
    renderer.setSize(w, h);
    camera.aspect = w / h;
    // The phone stage is short and wide, so go in closer to fill it
    closeUp = w / h > 1.2 && window.matchMedia("(max-width: 767.98px)").matches;
    // and sit the box a little lower, clear of the caption
    homeLook.y = closeUp ? 0.72 : 0.6;
    lookCurve.points[0].y = homeLook.y; // packing starts from this same view
    camera.fov = (w / h < 1) ? 50 : (closeUp ? 29 : 35);
    camera.updateProjectionMatrix();
    // A card being held up keeps its place in the resized view
    cards.forEach(function (c) { if (c.stage === "show") c.show = showPose(); });
    wake();
  }

  function prog(t, a, b) { return Math.min(1, Math.max(0, (t - a) / (b - a))); }
  function smooth(x) { return x * x * (3 - 2 * x); }
  function easeOutBack(x) { const c1 = 1.2; const c3 = c1 + 1; return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2); }

  function smoother(x) { return x * x * x * (x * (x * 6 - 15) + 10); }
  // Frame-rate independent "move this share of the way there"
  function ease(rate, dt) { return 1 - Math.exp(-rate * dt); }

  function getBoxMode() { return mode; }

  // How a pile of 1 to 4 cards comes to rest: x, z and turn (degrees), bottom
  // card first. Loose and overlapping, but every title stays uncovered.
  const PILES = [
    [[0, 0, -5]],
    [[-0.16, -0.2, 7], [0.13, 0.2, -6]],
    [[-0.24, -0.25, 8], [0.26, -0.06, -7], [-0.1, 0.24, 5]],
    [[-0.3, -0.25, 7], [0.3, -0.12, -8], [-0.27, 0.13, -5], [0.29, 0.25, 6]]
  ];

  const PILE_SCALE = [1, 0.98, 0.88, 0.88]; // fewer cards can lie there larger

  // The free study material lies at the bottom, then the courses as picked
  function restack() {
    const order = cards.filter(function (c) { return c.free; }).concat(cards.filter(function (c) { return !c.free; }));
    const pile = PILES[Math.min(order.length, PILES.length) - 1];
    order.forEach(function (c, i) {
      const spot = pile[Math.min(i, pile.length - 1)];
      c.size = PILE_SCALE[pile.length - 1];
      c.slot.set(spot[0], T + 0.012 + i * PILE_STEP, spot[1]);
      c.slotQuat.setFromEuler(new THREE.Euler(0, spot[2] * Math.PI / 180, 0));
      c.asleep = false;
    });
    wake();
  }

  // Where a card is held up: in front of the open-box camera, facing it
  function showPose() {
    const cam = new THREE.PerspectiveCamera();
    cam.position.copy(homePos); cam.lookAt(homeLook); cam.updateMatrixWorld();
    const view = 2 * Math.tan(camera.fov * Math.PI / 360);
    const fill = closeUp ? 0.7 : 0.56;
    const dist = Math.max(CARD_W / (fill * view * camera.aspect), CARD_D / (fill * view));
    const width = view * camera.aspect * dist;
    const faceUs = new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0));
    const turned = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.35, -0.9, -0.5));
    return {
      pos: new THREE.Vector3(0, 0.02 * dist, -dist).applyMatrix4(cam.matrixWorld),
      quat: cam.quaternion.clone().multiply(faceUs),
      // It swings in from the course list side, a little further away
      startPos: new THREE.Vector3(0.36 * width, 0.16 * dist, -dist * 1.25).applyMatrix4(cam.matrixWorld),
      startQuat: cam.quaternion.clone().multiply(turned).multiply(faceUs)
    };
  }

  function wantsLessMotion() { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; }

  // From wherever the card is now: carry it over the box, then let it fall
  function carry(c) {
    c.stage = "carry"; c.time = 0;
    c.fromPos.copy(c.mesh.position); c.fromQuat.copy(c.mesh.quaternion); c.fromScale = c.mesh.scale.x;
    setOpacity(c, 1);
  }

  // Cut a held card short so it heads into the box now
  function releaseShown() {
    cards.forEach(function (c) { if (c.stage === "show") carry(c); });
  }

  // Fading needs the card's own materials; at rest it goes back to the shared ones
  function setOpacity(c, value) {
    if (value >= 1) {
      if (c.faded) { c.faded.forEach(function (m) { m.dispose(); }); c.faded = null; c.mesh.material = c.materials; }
      return;
    }
    if (!c.faded) {
      c.faded = c.materials.map(function (m) { const f = m.clone(); f.transparent = true; return f; });
      c.mesh.material = c.faded;
    }
    c.faded.forEach(function (m) { m.opacity = Math.max(0, value); });
  }

  function discard(c) {
    setOpacity(c, 1);
    scene.remove(c.mesh);
    c.mesh.geometry.dispose();
  }

  // show: hold the card up to the shopper before it goes in
  function addToBox(id, tag, title, priceText, free, wait, show) {
    if (!renderer) return; // Fallback mode
    const materials = cardMaterials(id, tag, title, priceText, free);
    const mesh = new THREE.Mesh(makeCardGeometry(), materials);
    mesh.castShadow = true; mesh.receiveShadow = true; mesh.visible = false;
    scene.add(mesh);
    if (show) releaseShown(); // one card is held up at a time
    const c = {
      id: id, mesh: mesh, materials: materials, faded: null, free: free, wait: wait || 0,
      stage: show ? "show" : "drop", time: 0, show: show ? showPose() : null,
      fromPos: new THREE.Vector3(), fromQuat: new THREE.Quaternion(), fromScale: 1,
      slot: new THREE.Vector3(), slotQuat: new THREE.Quaternion(),
      last: new THREE.Vector3(), bent: 0, bend: 0, bendSpeed: 0,
      sway: Math.random() < 0.5 ? -1 : 1, asleep: false
    };
    cards.push(c);
    restack();
    if (!show) {
      mesh.position.set(c.slot.x * 0.6, 3.1, c.slot.z * 0.6);
      mesh.quaternion.copy(c.slotQuat); mesh.scale.setScalar(c.size);
      c.fromPos.copy(mesh.position); c.fromQuat.copy(mesh.quaternion); c.fromScale = c.size;
    }
  }

  function removeFromBox(id) {
    if (!renderer) return; // Fallback mode
    for (let i = 0; i < cards.length; i++) {
      if (cards[i].id === id) {
        const c = cards[i];
        cards.splice(i, 1);
        if (!c.mesh.visible || wantsLessMotion()) { discard(c); break; } // never appeared, or no motion wanted
        c.time = 0;
        c.fromPos.copy(c.mesh.position); c.fromQuat.copy(c.mesh.quaternion);
        removingCards.push(c);
        break;
      }
    }
    if (cards.length) restack();
    wake();
  }

  // Draw every card once up front so the first pick does not stutter: after
  // the fonts have arrived, and one card per quiet moment
  function prepareCards(list) {
    if (!renderer) return;
    const quiet = window.requestIdleCallback ? function (f) { requestIdleCallback(f, { timeout: 500 }); } : function (f) { setTimeout(f, 60); };
    const queue = list.slice();
    function next() {
      const d = queue.shift();
      if (!d || !renderer) return;
      const fresh = !stock[d.id];
      const materials = cardMaterials(d.id, d.tag, d.title, d.priceText, d.free);
      if (fresh) {
        if (renderer.initTexture) renderer.initTexture(materials[0].map);
        const m = new THREE.Mesh(makeCardGeometry(), materials);
        m.castShadow = true; m.receiveShadow = true;
        scene.add(m);
        renderer.compile(scene, camera);
        scene.remove(m); m.geometry.dispose();
      }
      quiet(next);
    }
    cardFonts(list.map(function (d) { return d.title + d.priceText + d.tag; }).join("")).then(function () { quiet(next); });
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
    kickAge = 9; // flaps must be still before they fold in
    mode = "closing";
    modeTime = 0;
    wake();
    doneCallback = onDone;
  }

  function reopenBox() {
    if (!renderer) return;
    tape.visible = false;
    wake();
    mode = "opening";
    modeTime = 0;
  }

  let kickAge = 9;
  function updateFlaps() {
    if (!renderer) return;
    for (let i = 0; i < flaps.length; i++) {
      const f = flaps[i]; let angle = f.maxAngle;
      if (mode === "closing") angle = f.maxAngle * (1 - smooth(prog(modeTime, f.c0, f.c0 + 1.0)));
      else if (mode === "closed") angle = 0;
      else if (mode === "opening") angle = f.maxAngle * easeOutBack(prog(modeTime, f.o0, f.o0 + 1.1));
      // A landing card gives the open flaps a small knock
      else if (mode === "open" && kickAge < 1.2) angle += 0.055 * Math.exp(-4.5 * kickAge) * Math.sin(19 * kickAge + i * 0.7) * Math.min(1, kickAge * 12);
      f.pivot.rotation[f.axis] = f.sign * angle;
    }
  }

  // Camera progress while closing: glide in, drift slowly over the open box,
  // glide out. Speed is continuous throughout, so it never stops or jerks.
  function closingPath(t) {
    const near = 0.485, far = 0.515, drift = (far - near) / (PEEK_END - PEEK_START);
    function glide(a, b, va, vb, len, k) {
      const k2 = k * k, k3 = k2 * k;
      return (2 * k3 - 3 * k2 + 1) * a + (k3 - 2 * k2 + k) * va * len + (3 * k2 - 2 * k3) * b + (k3 - k2) * vb * len;
    }
    if (t < PEEK_START) return glide(0, near, 0, drift, PEEK_START, t / PEEK_START);
    if (t < PEEK_END) return near + drift * (t - PEEK_START);
    return Math.min(1, glide(far, 1, drift, 0, CLOSE_TOTAL - PEEK_END, prog(t, PEEK_END, CLOSE_TOTAL)));
  }

  function updateCamera() {
    if (!renderer) return;
    if (mode === "closing") {
      const u = closingPath(modeTime);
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

  const tmpQuat = new THREE.Quaternion(), tmpEuler = new THREE.Euler();
  function tilt(mesh, x, y, z) { mesh.quaternion.multiply(tmpQuat.setFromEuler(tmpEuler.set(x, y, z))); }

  // Bend like card stock: pushed by how fast it moves, then springs back
  function flex(c, dt, held) {
    const speed = dt > 0 ? (c.mesh.position.y - c.last.y) / dt : 0;
    c.last.copy(c.mesh.position);
    const want = held + Math.max(-0.05, Math.min(0.05, -speed * 0.014));
    c.bendSpeed += ((want - c.bend) * 260 - c.bendSpeed * 15) * Math.min(dt, 0.034);
    c.bend = Math.max(-0.09, Math.min(0.09, c.bend + c.bendSpeed * Math.min(dt, 0.034)));
    bendCard(c, c.bend);
  }

  // One step of a card's trip: show, carry, drop, land, rest
  function updateCard(c, dt) {
    const m = c.mesh;
    c.time += dt;

    if (wantsLessMotion()) {
      if (c.stage === "show" && c.time < SWING + HOLD) {
        m.position.copy(c.show.pos); m.quaternion.copy(c.show.quat);
      } else {
        c.stage = "rest"; c.asleep = true;
        m.position.copy(c.slot); m.quaternion.copy(c.slotQuat); m.scale.setScalar(c.size);
      }
      return;
    }

    if (c.stage === "show") {
      const k = prog(c.time, 0, SWING), out = 1 - Math.pow(1 - k, 3);
      m.position.lerpVectors(c.show.startPos, c.show.pos, out);
      m.position.y += 0.1 * Math.sin(Math.PI * k) * (1 - k);
      m.quaternion.copy(c.show.startQuat).slerp(c.show.quat, out);
      // It overshoots, then sways to a stop as if held between two fingers
      const swing = Math.exp(-3.2 * c.time) * Math.sin(8.5 * c.time);
      const breathe = Math.sin(c.time * 2.1) * out;
      tilt(m, 0.05 * swing + 0.012 * breathe, 0.16 * swing + 0.01 * breathe, 0.22 * swing + 0.02 * breathe);
      m.position.y += 0.008 * breathe;
      setOpacity(c, k < 1 ? prog(c.time, 0, 0.15) : 1);
      flex(c, dt, 0.022 + 0.05 * swing);
      if (c.time >= SWING + HOLD) carry(c);
      return;
    }

    if (c.stage === "carry") {
      const over = smoother(prog(c.time, 0, CARRY));
      const fall = Math.max(0, c.time - LET_GO);
      const peak = Math.max(2.02, c.fromPos.y + 0.12);
      m.position.x = c.fromPos.x + (c.slot.x * 0.85 - c.fromPos.x) * over;
      m.position.z = c.fromPos.z + (c.slot.z * 0.8 - c.fromPos.z) * over;
      m.position.y = c.fromPos.y + (peak - c.fromPos.y) * smooth(prog(c.time, 0, LET_GO)) - 0.5 * GRAVITY * fall * fall;
      m.quaternion.copy(c.fromQuat).slerp(c.slotQuat, over);
      m.scale.setScalar(c.fromScale + (c.size - c.fromScale) * over);
      // Air rocks a falling card from side to side
      const rock = Math.sin(fall * 13) * Math.min(1, fall * 5);
      tilt(m, 0.05 * rock, 0, 0.13 * rock * c.sway);
      flex(c, dt, 0.02);
      if (m.position.y <= c.slot.y) land(c);
      return;
    }

    if (c.stage === "drop") {
      m.position.y = c.fromPos.y - 0.5 * GRAVITY * c.time * c.time;
      m.quaternion.copy(c.slotQuat);
      const rock = Math.sin(c.time * 11) * Math.min(1, c.time * 5);
      tilt(m, 0.05 * rock, 0, 0.13 * rock * c.sway);
      flex(c, dt, 0.02);
      if (m.position.y <= c.slot.y) land(c);
      return;
    }

    // Landed: slide the last bit, drop flat, and follow the pile if it shifts
    const g = ease(9, dt);
    m.position.x += (c.slot.x - m.position.x) * g;
    m.position.z += (c.slot.z - m.position.z) * g;
    const hop = c.stage === "land" ? 0.05 * Math.exp(-9 * c.time) * Math.abs(Math.sin(15 * c.time)) : 0;
    c.floorY += (c.slot.y - c.floorY) * g;
    m.position.y = c.floorY + hop;
    m.quaternion.slerp(c.slotQuat, ease(14, dt));
    m.scale.setScalar(m.scale.x + (c.size - m.scale.x) * g);
    flex(c, dt, 0.009);
    if (c.stage === "land" && c.time > 0.9) c.stage = "rest";
    if (c.stage === "rest" && m.position.distanceTo(c.slot) < 0.0005 && Math.abs(c.bendSpeed) < 0.002) c.asleep = true;
  }

  function land(c) {
    c.stage = "land"; c.time = 0;
    c.mesh.position.y = c.floorY = c.slot.y;
    c.last.copy(c.mesh.position);
    c.bendSpeed += 0.9; // the ends slap down and spring back
    kickAge = 0;
  }

  function updateCards(dt) {
    if (!renderer) return;
    kickAge += dt;
    for (let i = 0; i < cards.length; i++) {
      const c = cards[i];
      if (c.wait > 0) { c.wait -= dt; continue; }
      if (c.asleep) continue;
      if (!c.mesh.visible) {
        if (c.stage === "show") { c.mesh.position.copy(c.show.startPos); c.mesh.quaternion.copy(c.show.startQuat); }
        c.last.copy(c.mesh.position);
        c.mesh.visible = true;
      }
      updateCard(c, dt);
    }

    // An unpicked card is lifted straight out, then taken back towards the list
    for (let i = removingCards.length - 1; i >= 0; i--) {
      const c = removingCards[i], m = c.mesh;
      c.time += dt;
      const k = prog(c.time, 0, LIFT_OUT);
      const away = smooth(prog(k, 0.45, 1));
      m.position.set(
        c.fromPos.x + 0.9 * away,
        c.fromPos.y + (Math.max(2.1, c.fromPos.y + 0.3) - c.fromPos.y) * smooth(prog(k, 0, 0.75)),
        c.fromPos.z
      );
      m.quaternion.copy(c.fromQuat);
      tilt(m, 0.25 * smooth(k), 0, -0.35 * away);
      flex(c, dt, 0.02);
      setOpacity(c, 1 - prog(k, 0.7, 1));
      if (k >= 1) { discard(c); removingCards.splice(i, 1); }
    }
  }

  // Is anything on screen still moving?
  function isMoving() {
    return mode === "closing" || mode === "opening" || removingCards.length > 0 || kickAge < 1.2 ||
      cards.some(function (c) { return !c.asleep; });
  }

  let lastTime = 0;

  // Full detail everywhere, unless this device is measured to be too slow for
  // it. Then the picture gets a little softer so the motion stays smooth. If
  // that does not help, detail was not the problem and it goes back up.
  const DETAIL = [{ ratio: 2, shadow: 2048 }, { ratio: 1.5, shadow: 1024 }, { ratio: 1.25, shadow: 512 }];
  let detail = 0, detailLocked = false, slowBefore = 0, spent = 0, counted = 0;
  function setDetail(level) {
    detail = level;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, DETAIL[level].ratio));
    keyLight.shadow.mapSize.set(DETAIL[level].shadow, DETAIL[level].shadow);
    if (keyLight.shadow.map) { keyLight.shadow.map.dispose(); keyLight.shadow.map = null; }
  }
  function watchSpeed(gap) {
    if (detailLocked || !isMoving() || gap > 0.5) return; // a long gap is a pause, not a slow frame
    spent += gap; counted++;
    if (counted < 24) return;
    const average = spent / counted;
    spent = 0; counted = 0;
    if (slowBefore) {
      if (average > slowBefore * 0.85) { setDetail(detail - 1); detailLocked = true; return; }
      slowBefore = 0;
    }
    if (average > 0.026 && detail < DETAIL.length - 1) { slowBefore = average; setDetail(detail + 1); }
  }

  function frame(time) {
    animationId = null;
    if (!renderer) return;

    // Stop if the tab is hidden or the box is scrolled out of view, but let
    // packing finish: checkout waits for it. wake() starts the loop again.
    if (document.hidden || (!isVisible && mode !== "closing")) return;
    if (!isMoving() && performance.now() > awakeUntil) return; // nothing to redraw
    animationId = requestAnimationFrame(frame);

    // The frame's own timestamp is steadier than reading the clock here
    const now = (time || performance.now()) / 1000;
    if (resumed) { lastTime = now - 1 / 60; resumed = false; } else watchSpeed(now - lastTime);
    const dt = Math.max(0, Math.min(now - lastTime, 0.05));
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
    cards.concat(removingCards).forEach(discard);
    cards = []; removingCards = [];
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
    prepareCards,
    removeFromBox,
    checkoutBox,
    reopenBox,
    getBoxMode,
    destroyBox
  };
})();
