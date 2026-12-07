// ============================================================================
// APEX F1 GP - ULTRA REALISM ENGINE (Three.js + PBR + Procedural Circuit)
// ============================================================================

const TEAMS = [
  { name: 'SCUDERIA ROSSA', short: 'ROS', color: 0xdc0000, secondary: 0x111111, hex: '#dc0000', topSpeed: 1.03, accel: 1.00, grip: 1.00 },
  { name: 'SILVER ARROWS',  short: 'SLV', color: 0xcfd6de, secondary: 0x00d2be, hex: '#00d2be', topSpeed: 1.00, accel: 1.02, grip: 1.03 },
  { name: 'PAPAYA RACING',  short: 'PAP', color: 0xff7300, secondary: 0x12161f, hex: '#ff8000', topSpeed: 1.00, accel: 1.01, grip: 1.05 },
  { name: 'BULL RACING',    short: 'BUL', color: 0x121d42, secondary: 0xe10600, hex: '#1e41ff', topSpeed: 1.02, accel: 1.04, grip: 1.01 }
];

const TIRE_SPECS = {
  soft:   { color: 0xff2a2a, speedMult: 0.99, gripMult: 1.08, driftMult: 1.15 },
  medium: { color: 0xffd000, speedMult: 1.01, gripMult: 1.01, driftMult: 1.02 },
  hard:   { color: 0xf8fafc, speedMult: 1.04, gripMult: 0.95, driftMult: 0.92 }
};

// Estado Global
let selectedTeam = 0;
let selectedTire = 'soft';
let selectedWeather = 'day';
let gameState = 'MENU'; // MENU | COUNTDOWN | RACING | FINISHED
let cameraMode = 0; // 0: T-Cam Onboard, 1: Chase Broadcast, 2: Cockpit Visor
let raceStartTime = 0;
let currentLapStart = 0;
let bestLapTime = Infinity;
const TOTAL_LAPS = 3;

// Three.js Core
let scene, camera, renderer, pmremGenerator;
let sunLight, hemiLight, skyMesh;
let trackCurve, trackPoints = [], trackSamples = 900;
const TRACK_WIDTH = 22;
let cars = [];
let particles = [];
let skidmarks = [];
let helicopterGroup;

// Inputs
const keys = { up: false, down: false, left: false, right: false, drift: false, boost: false };

// Áudio Web Audio API (Motor V6 Turbo Híbrido)
let audioCtx, engineOsc1, engineOsc2, turboGain, masterGain;

function initAudio() {
  if (audioCtx) return;
  const AudioContext = window.AudioContext || window.webkitAudioContext;
  audioCtx = new AudioContext();
  masterGain = audioCtx.createGain();
  masterGain.gain.value = 0.22;
  masterGain.connect(audioCtx.destination);

  engineOsc1 = audioCtx.createOscillator();
  engineOsc2 = audioCtx.createOscillator();
  const filter = audioCtx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 650;

  engineOsc1.type = 'sawtooth';
  engineOsc2.type = 'triangle';
  engineOsc1.frequency.value = 85;
  engineOsc2.frequency.value = 170;

  turboGain = audioCtx.createGain();
  turboGain.gain.value = 0.4;

  engineOsc1.connect(filter);
  engineOsc2.connect(filter);
  filter.connect(turboGain);
  turboGain.connect(masterGain);

  engineOsc1.start();
  engineOsc2.start();
}

function updateEngineSound(speedRatio, isBoosting, isDrifting) {
  if (!audioCtx) return;
  if (gameState !== 'RACING' && gameState !== 'COUNTDOWN') {
    turboGain.gain.setTargetAtTime(0.02, audioCtx.currentTime, 0.1);
    return;
  }
  const gearFreq = ((speedRatio * 7.8) % 1) * 140;
  const baseFreq = 75 + speedRatio * 210 + gearFreq + (isBoosting ? 45 : 0);
  engineOsc1.frequency.setTargetAtTime(baseFreq, audioCtx.currentTime, 0.04);
  engineOsc2.frequency.setTargetAtTime(baseFreq * 2.02, audioCtx.currentTime, 0.04);
  turboGain.gain.setTargetAtTime(0.28 + speedRatio * 0.25 + (isDrifting ? 0.1 : 0), audioCtx.currentTime, 0.05);
}

// ============================================================================
// TEXTURAS PROCEDURAIS DE ALTA RESOLUÇÃO (ASFALTO, ZEBRAS, GRAMA, CARBONO)
// ============================================================================
function createAsphaltTextures() {
  const size = 1024;
  const diffCanvas = document.createElement('canvas');
  diffCanvas.width = diffCanvas.height = size;
  const ctx = diffCanvas.getContext('2d');

  // Base mineral escura
  ctx.fillStyle = '#25282e';
  ctx.fillRect(0, 0, size, size);

  // Granulação realista de brita e asfalto
  const imgData = ctx.getImageData(0, 0, size, size);
  for (let i = 0; i < imgData.data.length; i += 4) {
    const grain = (Math.random() - 0.5) * 28;
    imgData.data[i]     = Math.max(15, Math.min(80, 38 + grain));
    imgData.data[i + 1] = Math.max(15, Math.min(82, 41 + grain));
    imgData.data[i + 2] = Math.max(18, Math.min(90, 47 + grain));
  }
  ctx.putImageData(imgData, 0, 0);

  // Traçado ideal emborrachado (Racing Line) no centro
  const grad = ctx.createLinearGradient(0, 0, size, 0);
  grad.addColorStop(0.0, 'rgba(255,255,255,0.08)');
  grad.addColorStop(0.04, 'rgba(0,0,0,0)');
  grad.addColorStop(0.32, 'rgba(10,11,14,0.34)');
  grad.addColorStop(0.50, 'rgba(8,9,12,0.42)');
  grad.addColorStop(0.68, 'rgba(10,11,14,0.34)');
  grad.addColorStop(0.96, 'rgba(0,0,0,0)');
  grad.addColorStop(1.0, 'rgba(255,255,255,0.08)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Linhas brancas de limite de pista (FIA Track Limits)
  ctx.fillStyle = '#e2e8f0';
  ctx.fillRect(18, 0, 14, size);
  ctx.fillRect(size - 32, 0, 14, size);

  const map = new THREE.CanvasTexture(diffCanvas);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(1, 140);
  map.anisotropy = 16;

  return { map };
}

function createCurbTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#dc2626';
  ctx.fillRect(0, 0, 128, 128);
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 128, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 260);
  return tex;
}

function createGrassTexture() {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#2d4c26';
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 18000; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    ctx.fillStyle = Math.random() > 0.5 ? '#375c2e' : '#233d1d';
    ctx.fillRect(x, y, 3, 3);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(90, 90);
  return tex;
}

// ============================================================================
// INICIALIZAÇÃO DA CENA 3D & ILUMINAÇÃO HDRI PROCEDURAL
// ============================================================================
function initScene() {
  const container = document.getElementById('canvas-container');
  scene = new THREE.Scene();

  camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.2, 2600);

  renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.outputEncoding = THREE.sRGBEncoding;
  container.appendChild(renderer.domElement);

  pmremGenerator = new THREE.PMREMGenerator(renderer);

  // Luzes principais
  hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x365314, 0.85);
  scene.add(hemiLight);

  sunLight = new THREE.DirectionalLight(0xfffbeb, 2.1);
  sunLight.position.set(220, 320, 180);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.width = 2048;
  sunLight.shadow.mapSize.height = 2048;
  sunLight.shadow.camera.near = 20;
  sunLight.shadow.camera.far = 1100;
  const d = 380;
  sunLight.shadow.camera.left = -d;
  sunLight.shadow.camera.right = d;
  sunLight.shadow.camera.top = d;
  sunLight.shadow.camera.bottom = -d;
  sunLight.shadow.bias = -0.0005;
  scene.add(sunLight);

  buildSkyAndEnvironment('day');
  buildCircuitAndLandscape();
  spawnCars();

  window.addEventListener('resize', onWindowResize);
}

function buildSkyAndEnvironment(weather) {
  if (skyMesh) scene.remove(skyMesh);

  const configs = {
    day:      { top: '#1d4ed8', mid: '#60a5fa', bot: '#e0f2fe', fog: 0xcbe3fa, sunCol: 0xfffbeb, sunInt: 2.1, sunPos: [220, 320, 180] },
    sunset:   { top: '#1e1b4b', mid: '#ea580c', bot: '#fde68a', fog: 0xfdba74, sunCol: 0xff9e44, sunInt: 2.3, sunPos: [-320, 95, -240] },
    overcast: { top: '#475569', mid: '#94a3b8', bot: '#cbd5e1', fog: 0xb8c4d0, sunCol: 0xe2e8f0, sunInt: 1.35, sunPos: [120, 360, 100] }
  };
  const cfg = configs[weather] || configs.day;

  const skyCanvas = document.createElement('canvas');
  skyCanvas.width = 512;
  skyCanvas.height = 256;
  const ctx = skyCanvas.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0.0, cfg.top);
  grad.addColorStop(0.52, cfg.mid);
  grad.addColorStop(1.0, cfg.bot);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 256);

  // Nuvens volumétricas suaves pintadas no domo celeste
  ctx.fillStyle = 'rgba(255,255,255,0.22)';
  for (let i = 0; i < 45; i++) {
    const cx = Math.random() * 512;
    const cy = 65 + Math.random() * 75;
    ctx.beginPath();
    ctx.ellipse(cx, cy, 24 + Math.random() * 45, 5 + Math.random() * 8, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  const skyTex = new THREE.CanvasTexture(skyCanvas);
  const skyGeo = new THREE.SphereGeometry(1400, 32, 20);
  const skyMat = new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false });
  skyMesh = new THREE.Mesh(skyGeo, skyMat);
  scene.add(skyMesh);

  // Gera Environment Map PBR real para reflexos metálicos e verniz nos carros
  const envRT = pmremGenerator.fromScene(skyMesh);
  scene.environment = envRT.texture;

  scene.fog = new THREE.FogExp2(cfg.fog, 0.00085);
  sunLight.color.setHex(cfg.sunCol);
  sunLight.intensity = cfg.sunInt;
  sunLight.position.set(...cfg.sunPos);
}

// ============================================================================
// CONSTRUÇÃO DO AUTÓDROMO INTERNACIONAL & PAISAGEM
// ============================================================================
function buildCircuitAndLandscape() {
  // Traçado inspirado em Interlagos / Suzuka (Reta longa + S de alta + Miolo técnico)
  const controlPts = [
    new THREE.Vector3(0, 0, -240),
    new THREE.Vector3(0, 0, 180),     // Reta principal longa (DRS)
    new THREE.Vector3(35, 0, 270),    // Entrada do "S"
    new THREE.Vector3(120, 0, 290),   // Curva 2
    new THREE.Vector3(210, 0, 220),   // Reta oposta
    new THREE.Vector3(280, 0, 90),
    new THREE.Vector3(240, 0, -40),   // Cotovelo rápido
    new THREE.Vector3(145, 0, -65),   // Mergulho
    new THREE.Vector3(125, 0, -155),  // Junção
    new THREE.Vector3(65, 0, -255)    // Subida dos boxes
  ];
  trackCurve = new THREE.CatmullRomCurve3(controlPts, true, 'catmullrom', 0.45);
  trackPoints = trackCurve.getSpacedPoints(trackSamples);

  // Terreno de grama realista
  const groundGeo = new THREE.PlaneGeometry(3200, 3200);
  const groundMat = new THREE.MeshStandardMaterial({
    map: createGrassTexture(),
    roughness: 0.92,
    metalness: 0.02
  });
  const ground = new THREE.Mesh(groundGeo, groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.06;
  ground.receiveShadow = true;
  scene.add(ground);

  // Geometria contínua do Asfalto, Zebras e Barreiras Armco
  const { map: asphaltMap } = createAsphaltTextures();
  const curbTex = createCurbTexture();

  const roadPositions = [], roadUVs = [], roadIndices = [];
  const curbPositions = [], curbUVs = [], curbIndices = [];
  const wallPositions = [], wallIndices = [];

  const halfW = TRACK_WIDTH / 2;
  const curbW = 1.65;
  const wallOffset = halfW + 7.5;

  for (let i = 0; i <= trackSamples; i++) {
    const t = (i % trackSamples) / trackSamples;
    const pt = trackCurve.getPointAt(t);
    const tangent = trackCurve.getTangentAt(t).normalize();
    const normal = new THREE.Vector3(-tangent.z, 0, tangent.x);

    // Pista
    const pL = pt.clone().addScaledVector(normal, -halfW);
    const pR = pt.clone().addScaledVector(normal, halfW);
    roadPositions.push(pL.x, 0.02, pL.z, pR.x, 0.02, pR.z);
    roadUVs.push(0, i / 12, 1, i / 12);

    // Zebras laterais 3D
    const cL1 = pt.clone().addScaledVector(normal, -(halfW + curbW));
    const cL2 = pt.clone().addScaledVector(normal, -halfW + 0.15);
    const cR1 = pt.clone().addScaledVector(normal, halfW - 0.15);
    const cR2 = pt.clone().addScaledVector(normal, halfW + curbW);
    curbPositions.push(
      cL1.x, 0.04, cL1.z, cL2.x, 0.07, cL2.z,
      cR1.x, 0.07, cR1.z, cR2.x, 0.04, cR2.z
    );
    curbUVs.push(0, i / 8, 1, i / 8, 0, i / 8, 1, i / 8);

    // Barreiras metálicas FIA (Guard-rail)
    const wL = pt.clone().addScaledVector(normal, -wallOffset);
    const wR = pt.clone().addScaledVector(normal, wallOffset);
    wallPositions.push(
      wL.x, 0, wL.z, wL.x, 1.35, wL.z,
      wR.x, 0, wR.z, wR.x, 1.35, wR.z
    );

    if (i < trackSamples) {
      const idx = i * 2;
      roadIndices.push(idx, idx + 1, idx + 2, idx + 1, idx + 3, idx + 2);

      const cIdx = i * 4;
      curbIndices.push(
        cIdx, cIdx + 1, cIdx + 4, cIdx + 1, cIdx + 5, cIdx + 4,
        cIdx + 2, cIdx + 3, cIdx + 6, cIdx + 3, cIdx + 7, cIdx + 6
      );

      const wIdx = i * 4;
      wallIndices.push(
        wIdx, wIdx + 4, wIdx + 1, wIdx + 1, wIdx + 4, wIdx + 5,
        wIdx + 2, wIdx + 3, wIdx + 6, wIdx + 3, wIdx + 7, wIdx + 6
      );
    }
  }

  const roadGeo = new THREE.BufferGeometry();
  roadGeo.setAttribute('position', new THREE.Float32BufferAttribute(roadPositions, 3));
  roadGeo.setAttribute('uv', new THREE.Float32BufferAttribute(roadUVs, 2));
  roadGeo.setIndex(roadIndices);
  roadGeo.computeVertexNormals();
  const roadMat = new THREE.MeshStandardMaterial({ map: asphaltMap, roughness: 0.78, metalness: 0.08 });
  const roadMesh = new THREE.Mesh(roadGeo, roadMat);
  roadMesh.receiveShadow = true;
  scene.add(roadMesh);

  const curbGeo = new THREE.BufferGeometry();
  curbGeo.setAttribute('position', new THREE.Float32BufferAttribute(curbPositions, 3));
  curbGeo.setAttribute('uv', new THREE.Float32BufferAttribute(curbUVs, 2));
  curbGeo.setIndex(curbIndices);
  curbGeo.computeVertexNormals();
  const curbMesh = new THREE.Mesh(curbGeo, new THREE.MeshStandardMaterial({ map: curbTex, roughness: 0.65 }));
  curbMesh.receiveShadow = true;
  scene.add(curbMesh);

  const wallGeo = new THREE.BufferGeometry();
  wallGeo.setAttribute('position', new THREE.Float32BufferAttribute(wallPositions, 3));
  wallGeo.setIndex(wallIndices);
  wallGeo.computeVertexNormals();
  const wallMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.65, roughness: 0.35, side: THREE.DoubleSide });
  const wallMesh = new THREE.Mesh(wallGeo, wallMat);
  wallMesh.castShadow = true;
  wallMesh.receiveShadow = true;
  scene.add(wallMesh);

  buildTrackStructures();
  buildScenicLandscape();
}

function buildTrackStructures() {
  // Pórtico de Largada F1 + Linha Quadriculada
  const startPt = trackCurve.getPointAt(0);
  const startTan = trackCurve.getTangentAt(0).normalize();
  const startAngle = Math.atan2(startTan.x, startTan.z);

  const gantryGroup = new THREE.Group();
  gantryGroup.position.copy(startPt);
  gantryGroup.rotation.y = startAngle;

  // Linha de chegada quadriculada
  const gridCanvas = document.createElement('canvas');
  gridCanvas.width = 256;
  gridCanvas.height = 64;
  const gctx = gridCanvas.getContext('2d');
  for (let y = 0; y < 4; y++) {
    for (let x = 0; x < 16; x++) {
      gctx.fillStyle = (x + y) % 2 === 0 ? '#ffffff' : '#0f172a';
      gctx.fillRect(x * 16, y * 16, 16, 16);
    }
  }
  const lineMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(TRACK_WIDTH - 1, 3.2),
    new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(gridCanvas) })
  );
  lineMesh.rotation.x = -Math.PI / 2;
  lineMesh.position.y = 0.04;
  gantryGroup.add(lineMesh);

  // Estrutura metálica do pórtico
  const pillarMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.7, roughness: 0.3 });
  const pLeft = new THREE.Mesh(new THREE.BoxGeometry(1.4, 9.5, 1.4), pillarMat);
  pLeft.position.set(-TRACK_WIDTH / 2 - 2.5, 4.75, 0);
  const pRight = pLeft.clone();
  pRight.position.x = TRACK_WIDTH / 2 + 2.5;

  const crossBeam = new THREE.Mesh(new THREE.BoxGeometry(TRACK_WIDTH + 7, 2.2, 1.8), pillarMat);
  crossBeam.position.set(0, 8.8, 0);

  const bannerBanner = new THREE.Mesh(
    new THREE.BoxGeometry(TRACK_WIDTH + 5, 1.6, 1.9),
    new THREE.MeshStandardMaterial({ color: 0xdc0000, roughness: 0.4 })
  );
  bannerBanner.position.set(0, 8.8, 0);

  gantryGroup.add(pLeft, pRight, crossBeam, bannerBanner);
  scene.add(gantryGroup);

  // Pit Lane / Boxes & Arquibancada Principal ao lado da reta
  const pitBuilding = new THREE.Mesh(
    new THREE.BoxGeometry(14, 9, 150),
    new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.4, roughness: 0.5 })
  );
  pitBuilding.position.set(-29, 4.5, -40);
  pitBuilding.castShadow = true;
  pitBuilding.receiveShadow = true;
  scene.add(pitBuilding);

  // Arquibancada Coberta
  const standBase = new THREE.Mesh(
    new THREE.BoxGeometry(18, 12, 165),
    new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.7 })
  );
  standBase.position.set(34, 6, -35);
  standBase.castShadow = true;
  scene.add(standBase);

  const standRoof = new THREE.Mesh(
    new THREE.BoxGeometry(22, 0.8, 168),
    new THREE.MeshStandardMaterial({ color: 0xf8fafc, metalness: 0.3, roughness: 0.4 })
  );
  standRoof.position.set(32, 14.5, -35);
  standRoof.rotation.z = 0.14;
  scene.add(standRoof);

  // Helicóptero de Transmissão TV sobrevoando o autódromo
  helicopterGroup = new THREE.Group();
  const heliBody = new THREE.Mesh(
    new THREE.SphereGeometry(2.4, 16, 12),
    new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.6, roughness: 0.25 })
  );
  heliBody.scale.set(1, 0.85, 2.1);
  const heliTail = new THREE.Mesh(
    new THREE.BoxGeometry(0.45, 0.55, 6),
    new THREE.MeshStandardMaterial({ color: 0xe10600 })
  );
  heliTail.position.set(0, 0.3, -4.5);
  const rotor = new THREE.Mesh(
    new THREE.BoxGeometry(11, 0.08, 0.35),
    new THREE.MeshBasicMaterial({ color: 0x111111 })
  );
  rotor.position.y = 2.1;
  helicopterGroup.userData.rotor = rotor;
  helicopterGroup.add(heliBody, heliTail, rotor);
  helicopterGroup.position.set(120, 68, 40);
  scene.add(helicopterGroup);
}

function buildScenicLandscape() {
  // Lago Refletivo no interior do circuito
  const lakeGeo = new THREE.CircleGeometry(68, 48);
  const lakeMat = new THREE.MeshStandardMaterial({
    color: 0x0284c7,
    roughness: 0.12,
    metalness: 0.85
  });
  const lake = new THREE.Mesh(lakeGeo, lakeMat);
  lake.rotation.x = -Math.PI / 2;
  lake.position.set(145, 0.03, 95);
  scene.add(lake);

  // Cordilheira de Montanhas no horizonte
  const mountainMat = new THREE.MeshStandardMaterial({ color: 0x3f5244, roughness: 0.92 });
  for (let i = 0; i < 28; i++) {
    const angle = (i / 28) * Math.PI * 2;
    const dist = 680 + Math.random() * 240;
    const radius = 130 + Math.random() * 140;
    const height = 110 + Math.random() * 165;
    const mGeo = new THREE.ConeGeometry(radius, height, 7);
    const mountain = new THREE.Mesh(mGeo, mountainMat);
    mountain.position.set(Math.cos(angle) * dist, height / 2 - 5, Math.sin(angle) * dist);
    mountain.rotation.y = Math.random() * Math.PI;
    scene.add(mountain);
  }

  // Árvores realistas espalhadas fora da área de escape
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4a3525, roughness: 0.9 });
  const leafMat1 = new THREE.MeshStandardMaterial({ color: 0x244c22, roughness: 0.85 });
  const leafMat2 = new THREE.MeshStandardMaterial({ color: 0x32612d, roughness: 0.85 });

  let placed = 0;
  let attempts = 0;
  while (placed < 240 && attempts < 1400) {
    attempts++;
    const x = (Math.random() - 0.5) * 950;
    const z = (Math.random() - 0.5) * 950;

    // Garante distância segura da pista e do lago
    if (Math.hypot(x - 145, z - 95) < 82) continue;
    let tooClose = false;
    for (let i = 0; i < trackPoints.length; i += 8) {
      if (Math.hypot(x - trackPoints[i].x, z - trackPoints[i].z) < 34) {
        tooClose = true;
        break;
      }
    }
    if (tooClose) continue;

    const tree = new THREE.Group();
    const scale = 0.85 + Math.random() * 0.75;
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.55, 4, 6), trunkMat);
    trunk.position.y = 2;
    const crown1 = new THREE.Mesh(new THREE.DodecahedronGeometry(3.2, 1), placed % 2 === 0 ? leafMat1 : leafMat2);
    crown1.position.y = 5.4;
    crown1.castShadow = true;
    tree.add(trunk, crown1);
    tree.position.set(x, 0, z);
    tree.scale.setScalar(scale);
    scene.add(tree);
    placed++;
  }
}

// ============================================================================
// MODELAGEM DETALHADA DO CARRO DE FÓRMULA 1 (HALO, DRS, DISCOS DE FREIO)
// ============================================================================
function createFormula1Car(teamIndex, tireType) {
  const team = TEAMS[teamIndex];
  const tireSpec = TIRE_SPECS[tireType];

  const root = new THREE.Group();
  const chassisGroup = new THREE.Group(); // Inclina nas curvas (Body Roll) e frenagens (Pitch)
  root.add(chassisGroup);

  const paintMat = new THREE.MeshPhysicalMaterial({
    color: team.color,
    metalness: 0.35,
    roughness: 0.22,
    clearcoat: 1.0,
    clearcoatRoughness: 0.1
  });

  const secondaryMat = new THREE.MeshPhysicalMaterial({
    color: team.secondary,
    metalness: 0.4,
    roughness: 0.28,
    clearcoat: 0.8
  });

  const carbonMat = new THREE.MeshStandardMaterial({
    color: 0x16181d,
    metalness: 0.25,
    roughness: 0.55
  });

  // 1. Assoalho aerodinâmico e difusor traseiro
  const floor = new THREE.Mesh(new THREE.BoxGeometry(1.95, 0.08, 4.7), carbonMat);
  floor.position.set(0, 0.14, 0.05);
  floor.castShadow = true;
  chassisGroup.add(floor);

  // 2. Monocoque Central & Bico afunilado
  const nose = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.34, 2.55), paintMat);
  nose.position.set(0, 0.36, 1.35);
  nose.rotation.x = 0.06;
  nose.castShadow = true;
  chassisGroup.add(nose);

  const engineCover = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.62, 2.4), paintMat);
  engineCover.position.set(0, 0.54, -0.75);
  engineCover.castShadow = true;
  chassisGroup.add(engineCover);

  // Airbox superior (Entrada de ar acima do piloto)
  const airbox = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.36, 0.9), secondaryMat);
  airbox.position.set(0, 0.95, -0.35);
  chassisGroup.add(airbox);

  // Sidepods esculpidos (Entradas laterais de radiador)
  const sidepodGeo = new THREE.BoxGeometry(0.56, 0.44, 1.85);
  const spLeft = new THREE.Mesh(sidepodGeo, paintMat);
  spLeft.position.set(-0.68, 0.42, -0.45);
  spLeft.castShadow = true;
  const spRight = spLeft.clone();
  spRight.position.x = 0.68;
  chassisGroup.add(spLeft, spRight);

  // 3. Asa Dianteira Multi-Elemento
  const fwMain = new THREE.Mesh(new THREE.BoxGeometry(2.05, 0.06, 0.52), carbonMat);
  fwMain.position.set(0, 0.16, 2.58);
  const fwFlap = new THREE.Mesh(new THREE.BoxGeometry(2.02, 0.05, 0.25), paintMat);
  fwFlap.position.set(0, 0.23, 2.48);
  fwFlap.rotation.x = -0.22;
  const fwEndL = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.28, 0.56), secondaryMat);
  fwEndL.position.set(-1.02, 0.26, 2.56);
  const fwEndR = fwEndL.clone();
  fwEndR.position.x = 1.02;
  chassisGroup.add(fwMain, fwFlap, fwEndL, fwEndR);

  // 4. Asa Traseira com Flap de DRS Articulado
  const rwPillar = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.65, 0.35), carbonMat);
  rwPillar.position.set(0, 0.68, -2.18);
  const rwMain = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.06, 0.36), secondaryMat);
  rwMain.position.set(0, 0.98, -2.22);

  const drsFlap = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.05, 0.22), paintMat);
  drsFlap.position.set(0, 1.08, -2.26);
  drsFlap.rotation.x = -0.28; // Fechado gera downforce

  const rwEndL = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.55, 0.52), paintMat);
  rwEndL.position.set(-0.72, 0.92, -2.22);
  const rwEndR = rwEndL.clone();
  rwEndR.position.x = 0.72;
  chassisGroup.add(rwPillar, rwMain, drsFlap, rwEndL, rwEndR);

  // Luz traseira de chuva / regeneração ERS
  const rainLight = new THREE.Mesh(
    new THREE.BoxGeometry(0.18, 0.14, 0.08),
    new THREE.MeshBasicMaterial({ color: 0xff1111 })
  );
  rainLight.position.set(0, 0.32, -2.35);
  chassisGroup.add(rainLight);

  // 5. Halo de Titânio & Piloto com Capacete
  const haloRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.36, 0.036, 10, 24, Math.PI),
    carbonMat
  );
  haloRing.rotation.x = Math.PI / 2 + 0.15;
  haloRing.position.set(0, 0.78, 0.25);
  const haloPillar = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.032, 0.32, 8), carbonMat);
  haloPillar.position.set(0, 0.66, 0.58);
  haloPillar.rotation.x = -0.35;
  chassisGroup.add(haloRing, haloPillar);

  const helmet = new THREE.Mesh(
    new THREE.SphereGeometry(0.17, 16, 16),
    new THREE.MeshPhysicalMaterial({ color: 0xffffff, clearcoat: 1.0, roughness: 0.1 })
  );
  helmet.position.set(0, 0.74, 0.12);
  const visor = new THREE.Mesh(
    new THREE.BoxGeometry(0.24, 0.08, 0.14),
    new THREE.MeshStandardMaterial({ color: 0x0ea5e9, metalness: 0.95, roughness: 0.05 })
  );
  visor.position.set(0, 0.75, 0.24);
  chassisGroup.add(helmet, visor);

  // Volante F1 com display
  const steeringWheel = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.15, 0.05), carbonMat);
  steeringWheel.position.set(0, 0.64, 0.44);
  chassisGroup.add(steeringWheel);

  // 6. Rodas Pirelli, Suspensão Push-Rod & Discos de Freio Incandescentes
  const wheels = [];
  const brakeDiscs = [];
  const wheelCoords = [
    { x: -0.96, y: 0.35, z: 1.55, front: true },
    { x:  0.96, y: 0.35, z: 1.55, front: true },
    { x: -0.98, y: 0.37, z: -1.55, front: false },
    { x:  0.98, y: 0.37, z: -1.55, front: false }
  ];

  const tireMat = new THREE.MeshStandardMaterial({ color: 0x15171c, roughness: 0.72, metalness: 0.1 });
  const stripeMat = new THREE.MeshBasicMaterial({ color: tireSpec.color });

  wheelCoords.forEach(pos => {
    const wheelPivot = new THREE.Group();
    wheelPivot.position.set(pos.x, pos.y, pos.z);

    const radius = pos.front ? 0.35 : 0.37;
    const width = pos.front ? 0.34 : 0.42;

    const tire = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, width, 24), tireMat);
    tire.rotation.z = Math.PI / 2;
    tire.castShadow = true;

    // Faixa colorida Pirelli na lateral do pneu
    const stripe = new THREE.Mesh(new THREE.TorusGeometry(radius * 0.76, 0.018, 8, 24), stripeMat);
    stripe.rotation.y = Math.PI / 2;
    stripe.position.x = pos.x < 0 ? -width / 2 - 0.005 : width / 2 + 0.005;

    // Calota aerodinâmica BBS
    const rim = new THREE.Mesh(
      new THREE.CylinderGeometry(radius * 0.56, radius * 0.56, width + 0.015, 16),
      carbonMat
    );
    rim.rotation.z = Math.PI / 2;

    // Disco de freio em carbono que brilha laranja ao frear forte
    const brakeMat = new THREE.MeshBasicMaterial({ color: 0x222222 });
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.48, radius * 0.48, width * 0.4, 16), brakeMat);
    disc.rotation.z = Math.PI / 2;
    brakeDiscs.push(brakeMat);

    // Braço de suspensão
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.035, 0.08), carbonMat);
    arm.position.set(pos.x < 0 ? 0.32 : -0.32, 0.04, 0);

    wheelPivot.add(tire, stripe, rim, disc, arm);
    root.add(wheelPivot);
    wheels.push({ pivot: wheelPivot, tire, front: pos.front });
  });

  scene.add(root);

  return {
    mesh: root,
    chassis: chassisGroup,
    drsFlap,
    steeringWheel,
    rainLight,
    wheels,
    brakeDiscs
  };
}

// ============================================================================
// SPAWN DO JOGADOR & RIVAIS (IA)
// ============================================================================
function spawnCars() {
  cars.forEach(c => scene.remove(c.visual.mesh));
  cars = [];

  const gridOrder = [
    { team: (selectedTeam + 1) % 4, isPlayer: false, offsetLat: -3.8, progress: 0.972 },
    { team: (selectedTeam + 2) % 4, isPlayer: false, offsetLat:  3.8, progress: 0.979 },
    { team: (selectedTeam + 3) % 4, isPlayer: false, offsetLat: -3.8, progress: 0.986 },
    { team: selectedTeam,           isPlayer: true,  offsetLat:  3.8, progress: 0.993 }
  ];

  gridOrder.forEach((slot, idx) => {
    const tire = slot.isPlayer ? selectedTire : ['soft', 'medium', 'hard'][idx % 3];
    const visual = createFormula1Car(slot.team, tire);
    const pt = trackCurve.getPointAt(slot.progress);
    const tan = trackCurve.getTangentAt(slot.progress).normalize();
    const norm = new THREE.Vector3(-tan.z, 0, tan.x);

    const startPos = pt.clone().addScaledVector(norm, slot.offsetLat);
    const heading = Math.atan2(tan.x, tan.z);

    visual.mesh.position.copy(startPos);
    visual.mesh.rotation.y = heading;

    cars.push({
      id: idx,
      team: TEAMS[slot.team],
      tireSpec: TIRE_SPECS[tire],
      isPlayer: slot.isPlayer,
      visual,
      pos: startPos,
      heading,
      speed: 0,
      steerAngle: 0,
      driftAngle: 0,
      isDrifting: false,
      ers: 100,
      lap: 1,
      progress: slot.progress,
      lastProgress: slot.progress,
      totalProgress: slot.progress - 1,
      finished: false,
      finishTime: 0,
      aiLaneOffset: slot.offsetLat * 0.65,
      aiSkill: 0.93 + idx * 0.025
    });
  });
}

// ============================================================================
// PARTÍCULAS (FUMAÇA DE PNEU, FAÍSCAS DE TITÂNIO DO ASSOALHO, CHAMA ERS)
// ============================================================================
const smokeGeo = new THREE.SphereGeometry(0.32, 6, 6);
const sparkGeo = new THREE.BoxGeometry(0.08, 0.08, 0.35);

function spawnParticle(pos, vel, color, size, life, isSpark = false) {
  const mat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: isSpark ? 0.95 : 0.42
  });
  const mesh = new THREE.Mesh(isSpark ? sparkGeo : smokeGeo, mat);
  mesh.position.copy(pos);
  mesh.scale.setScalar(size);
  scene.add(mesh);
  particles.push({ mesh, vel, life, maxLife: life, isSpark });
}

function updateParticles(dt) {
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.life -= dt;
    if (p.life <= 0) {
      scene.remove(p.mesh);
      particles.splice(i, 1);
      continue;
    }
    p.mesh.position.addScaledVector(p.vel, dt);
    if (p.isSpark) {
      p.vel.y -= 14 * dt;
    } else {
      p.mesh.scale.addScalar(dt * 1.8);
    }
    p.mesh.material.opacity = (p.life / p.maxLife) * (p.isSpark ? 0.95 : 0.4);
  }
}

// ============================================================================
// FÍSICA DE CONDUÇÃO F1, DRIFT & INTELIGÊNCIA ARTIFICIAL
// ============================================================================
function getClosestTrackProgress(pos, hintProgress) {
  let bestIdx = Math.floor(hintProgress * trackSamples);
  let minDist = Infinity;
  for (let offset = -45; offset <= 45; offset++) {
    const idx = (bestIdx + offset + trackSamples) % trackSamples;
    const d = pos.distanceToSquared(trackPoints[idx]);
    if (d < minDist) {
      minDist = d;
      bestIdx = idx;
    }
  }
  return { progress: bestIdx / trackSamples, distSq: minDist, closestPt: trackPoints[bestIdx] };
}

function updateCarPhysics(car, dt, now) {
  const maxSpeedBase = 92 * car.team.topSpeed * car.tireSpec.speedMult; // ~335 km/h

  if (car.isPlayer) {
    // Controles do Jogador
    const throttle = keys.up ? 1 : 0;
    const brake = keys.down ? 1 : 0;
    const steerInput = (keys.left ? 1 : 0) - (keys.right ? 1 : 0);

    // ERS Boost + DRS
    const canBoost = keys.boost && car.ers > 2 && throttle > 0;
    if (canBoost) {
      car.ers = Math.max(0, car.ers - 32 * dt);
    } else {
      car.ers = Math.min(100, car.ers + (car.isDrifting ? 24 : 3.5) * dt);
    }

    const topSpeed = canBoost ? maxSpeedBase * 1.15 : maxSpeedBase;
    const accelForce = 44 * car.team.accel * (canBoost ? 1.38 : 1.0);

    if (throttle > 0) {
      car.speed += accelForce * dt;
    } else if (brake > 0) {
      car.speed -= 68 * dt;
    } else {
      car.speed *= Math.pow(0.55, dt); // Arrasto aerodinâmico F1
    }
    car.speed = Math.max(-18, Math.min(topSpeed, car.speed));

    // Esterçamento e Drift controlado
    const speedFactor = Math.min(1, Math.abs(car.speed) / 22);
    const targetSteer = steerInput * 0.62 * (1.15 - speedFactor * 0.42);
    car.steerAngle += (targetSteer - car.steerAngle) * Math.min(1, dt * 11);

    car.isDrifting = keys.drift && Math.abs(car.speed) > 28 && Math.abs(steerInput) > 0;
    const targetDrift = car.isDrifting ? steerInput * 0.34 * car.tireSpec.driftMult : 0;
    car.driftAngle += (targetDrift - car.driftAngle) * Math.min(1, dt * 8);

    const turnRate = (car.steerAngle * 2.35 + car.driftAngle * 1.35) * speedFactor * (car.speed >= 0 ? 1 : -1);
    car.heading += turnRate * dt;

    // Movimento vetorial com ângulo de derrapagem
    const moveAngle = car.heading - car.driftAngle * 0.55;
    car.pos.x += Math.sin(moveAngle) * car.speed * dt;
    car.pos.z += Math.cos(moveAngle) * car.speed * dt;

    // Animação do DRS Flap & Brilho dos Discos de Freio
    const drsOpen = canBoost || (car.speed > maxSpeedBase * 0.88 && Math.abs(steerInput) < 0.15);
    car.visual.drsFlap.rotation.x = THREE.MathUtils.lerp(car.visual.drsFlap.rotation.x, drsOpen ? 0.05 : -0.28, dt * 12);
    document.getElementById('drs-indicator').classList.toggle('active', drsOpen);

    const brakeGlow = brake > 0 && car.speed > 20 ? 0xff4500 : 0x222222;
    car.visual.brakeDiscs.forEach(mat => mat.color.setHex(brakeGlow));

    // Faíscas de titânio raspando no asfalto em alta velocidade
    if (car.speed > maxSpeedBase * 0.86 && Math.random() < 0.35) {
      const sparkPos = car.pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 1.2, 0.12, 0));
      const sparkVel = new THREE.Vector3(-Math.sin(car.heading) * 12 + (Math.random() - 0.5) * 4, 2 + Math.random() * 3, -Math.cos(car.heading) * 12);
      spawnParticle(sparkPos, sparkVel, 0xffaa00, 1, 0.25, true);
    }

    // Fumaça nos pneus traseiros durante drift
    if (car.isDrifting && Math.random() < 0.65) {
      const backOffset = new THREE.Vector3(-Math.sin(car.heading) * 1.6, 0.2, -Math.cos(car.heading) * 1.6);
      const smokePos = car.pos.clone().add(backOffset);
      spawnParticle(smokePos, new THREE.Vector3((Math.random() - 0.5) * 2, 1.2, (Math.random() - 0.5) * 2), 0xe2e8f0, 0.9, 0.45, false);
    }

  } else {
    // Inteligência Artificial dos Rivais F1
    const lookAhead = (car.progress + 0.024) % 1;
    const targetPt = trackCurve.getPointAt(lookAhead);
    const tan = trackCurve.getTangentAt(lookAhead).normalize();
    const norm = new THREE.Vector3(-tan.z, 0, tan.x);
    targetPt.addScaledVector(norm, car.aiLaneOffset);

    const desiredAngle = Math.atan2(targetPt.x - car.pos.x, targetPt.z - car.pos.z);
    let angleDiff = desiredAngle - car.heading;
    while (angleDiff > Math.PI) angleDiff -= Math.PI * 2;
    while (angleDiff < -Math.PI) angleDiff += Math.PI * 2;

    car.steerAngle = THREE.MathUtils.clamp(angleDiff * 1.8, -0.55, 0.55);
    car.heading += car.steerAngle * 2.4 * dt;

    // Reduz velocidade antes de curvas fechadas
    const cornerPenalty = Math.min(0.28, Math.abs(angleDiff) * 0.45);
    const aiTargetSpeed = maxSpeedBase * car.aiSkill * (1 - cornerPenalty);
    car.speed += (aiTargetSpeed - car.speed) * Math.min(1, dt * 2.6);

    car.pos.x += Math.sin(car.heading) * car.speed * dt;
    car.pos.z += Math.cos(car.heading) * car.speed * dt;
  }

  // Limites da Pista (Barreiras Armco) & Progresso de Volta
  const trackInfo = getClosestTrackProgress(car.pos, car.progress);
  const distFromCenter = Math.sqrt(trackInfo.distSq);
  const maxAllowed = TRACK_WIDTH / 2 + 5.8;

  if (distFromCenter > maxAllowed) {
    const pushDir = trackInfo.closestPt.clone().sub(car.pos).normalize();
    car.pos.addScaledVector(pushDir, distFromCenter - maxAllowed);
    car.speed *= 0.86;
  }

  // Detecção de Volta Completa
  if (car.lastProgress > 0.85 && trackInfo.progress < 0.15) {
    car.lap++;
    if (car.isPlayer) {
      const lapDuration = now - currentLapStart;
      if (lapDuration < bestLapTime) bestLapTime = lapDuration;
      currentLapStart = now;

      if (car.lap === TOTAL_LAPS) {
        showRaceBanner('VOLTA FINAL!');
      } else if (car.lap > TOTAL_LAPS && !car.finished) {
        car.finished = true;
        car.finishTime = now - raceStartTime;
        endRace();
      }
    } else if (car.lap > TOTAL_LAPS && !car.finished) {
      car.finished = true;
      car.finishTime = now - raceStartTime;
    }
  } else if (car.lastProgress < 0.15 && trackInfo.progress > 0.85) {
    car.lap--;
  }

  car.lastProgress = trackInfo.progress;
  car.progress = trackInfo.progress;
  car.totalProgress = (car.lap - 1) + car.progress;

  // Atualiza Transformações Visuais 3D (Rolagem de Carroceria, Rodas, Volante)
  car.visual.mesh.position.copy(car.pos);
  car.visual.mesh.rotation.y = car.heading + car.driftAngle * 0.45;

  const targetRoll = -car.steerAngle * (car.speed / maxSpeedBase) * 0.085;
  car.visual.chassis.rotation.z += (targetRoll - car.visual.chassis.rotation.z) * Math.min(1, dt * 10);
  car.visual.steeringWheel.rotation.z = -car.steerAngle * 2.2;

  car.visual.wheels.forEach(w => {
    w.tire.rotation.x += car.speed * dt * 2.6;
    if (w.front) w.pivot.rotation.y = car.steerAngle * 0.75;
  });
}

// ============================================================================
// CÂMERAS (T-CAM ONBOARD, CHASE BROADCAST, COCKPIT VISOR)
// ============================================================================
function updateCamera(dt, time) {
  if (gameState === 'MENU') {
    const playerCar = cars.find(c => c.isPlayer) || cars[0];
    const angle = time * 0.35;
    camera.position.set(
      playerCar.pos.x + Math.cos(angle) * 6.2,
      playerCar.pos.y + 2.1,
      playerCar.pos.z + Math.sin(angle) * 6.2
    );
    camera.lookAt(playerCar.pos.x, playerCar.pos.y + 0.75, playerCar.pos.z);
    return;
  }

  const player = cars.find(c => c.isPlayer);
  if (!player) return;

  const speedRatio = Math.max(0, player.speed / 95);
  const forward = new THREE.Vector3(Math.sin(player.heading), 0, Math.cos(player.heading));

  let desiredPos, lookTarget, targetFov;

  if (cameraMode === 0) {
    // T-Cam Oficial F1 (Acima do Airbox / Santo Antônio)
    desiredPos = player.pos.clone()
      .addScaledVector(forward, -0.55)
      .add(new THREE.Vector3(0, 1.48, 0));
    lookTarget = player.pos.clone()
      .addScaledVector(forward, 18)
      .add(new THREE.Vector3(0, 0.75, 0));
    targetFov = 68 + speedRatio * 18;
  } else if (cameraMode === 1) {
    // Chase Broadcast Externa
    desiredPos = player.pos.clone()
      .addScaledVector(forward, -6.4)
      .add(new THREE.Vector3(0, 2.35, 0));
    lookTarget = player.pos.clone()
      .addScaledVector(forward, 10)
      .add(new THREE.Vector3(0, 0.85, 0));
    targetFov = 60 + speedRatio * 16;
  } else {
    // Cockpit Visor (Piloto)
    desiredPos = player.pos.clone()
      .addScaledVector(forward, 0.18)
      .add(new THREE.Vector3(0, 0.88, 0));
    lookTarget = player.pos.clone()
      .addScaledVector(forward, 22)
      .add(new THREE.Vector3(0, 0.78, 0));
    targetFov = 72 + speedRatio * 15;
  }

  // Vibração sutil em altíssima velocidade
  if (speedRatio > 0.75) {
    const shake = (speedRatio - 0.75) * 0.04;
    desiredPos.x += (Math.random() - 0.5) * shake;
    desiredPos.y += (Math.random() - 0.5) * shake;
  }

  camera.position.lerp(desiredPos, cameraMode === 1 ? Math.min(1, dt * 14) : 0.85);
  camera.lookAt(lookTarget);
  camera.fov = THREE.MathUtils.lerp(camera.fov, targetFov, dt * 6);
  camera.updateProjectionMatrix();

  document.getElementById('speed-vignette').style.opacity = 0.25 + speedRatio * 0.55;
}

// ============================================================================
// TELEMETRIA HUD & MINIMAPA VETORIAL
// ============================================================================
function formatTime(ms) {
  if (!isFinite(ms) || ms <= 0) return '--:--.---';
  const mins = Math.floor(ms / 60000);
  const secs = Math.floor((ms % 60000) / 1000);
  const millis = Math.floor(ms % 1000);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(millis).padStart(3, '0')}`;
}

function updateHUD(now) {
  const player = cars.find(c => c.isPlayer);
  if (!player) return;

  const kmh = Math.max(0, Math.round(player.speed * 3.65));
  document.getElementById('hud-speed').textContent = kmh;

  // Marchas 1 a 8
  const gear = kmh < 5 ? 'N' : Math.min(8, Math.max(1, Math.ceil(kmh / 42)));
  document.getElementById('hud-gear').textContent = gear;

  // Barra de LEDs de RPM
  const gearMin = gear === 'N' ? 0 : (gear - 1) * 42;
  const rpmRatio = Math.min(1, Math.max(0, (kmh - gearMin) / 42));
  const leds = document.querySelectorAll('#rpm-leds span');
  const activeCount = Math.round(rpmRatio * leds.length);
  leds.forEach((led, idx) => {
    if (idx < activeCount) {
      led.style.background = idx < 5 ? '#22c55e' : idx < 10 ? '#ef4444' : '#3b82f6';
    } else {
      led.style.background = 'rgba(255,255,255,0.12)';
    }
  });

  // ERS & Drift
  document.getElementById('ers-bar').style.width = `${player.ers}%`;
  document.getElementById('ers-pct').textContent = `${Math.round(player.ers)}%`;
  const driftTag = document.getElementById('drift-status');
  driftTag.textContent = player.isDrifting ? '⚡ RECARREGANDO ERS...' : 'DRIFT = RECARGA ERS';
  driftTag.classList.toggle('charging', player.isDrifting);

  // Tempos e Voltas
  document.getElementById('hud-lap').textContent = Math.min(TOTAL_LAPS, Math.max(1, player.lap));
  if (gameState === 'RACING') {
    document.getElementById('hud-time').textContent = formatTime(now - currentLapStart);
    document.getElementById('hud-best').textContent = formatTime(bestLapTime);
  }

  // Torre de Classificação
  const sorted = [...cars].sort((a, b) => b.totalProgress - a.totalProgress);
  const towerHTML = sorted.map((c, idx) => `
    <div class="tower-row ${c.isPlayer ? 'is-player' : ''}">
      <div class="d-flex align-items-center">
        <span class="me-2 text-secondary">${idx + 1}</span>
        <span class="tower-color" style="background:${c.team.hex}"></span>
        <span>${c.team.short}</span>
      </div>
      <span class="mono small text-light-emphasis">${idx === 0 ? 'LEADER' : '+' + ((sorted[0].totalProgress - c.totalProgress) * 42).toFixed(1) + 's'}</span>
    </div>
  `).join('');
  document.getElementById('leaderboard-list').innerHTML = towerHTML;

  drawMinimap(sorted);
}

function drawMinimap(sortedCars) {
  const canvas = document.getElementById('minimap-canvas');
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  const scale = 0.21;
  const offsetX = 52;
  const offsetY = 72;

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.32)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  trackPoints.forEach((pt, i) => {
    const mx = pt.x * scale + offsetX;
    const my = pt.z * scale + offsetY;
    if (i === 0) ctx.moveTo(mx, my);
    else ctx.lineTo(mx, my);
  });
  ctx.closePath();
  ctx.stroke();

  sortedCars.forEach(c => {
    const mx = c.pos.x * scale + offsetX;
    const my = c.pos.z * scale + offsetY;
    ctx.fillStyle = c.isPlayer ? '#ffffff' : c.team.hex;
    ctx.beginPath();
    ctx.arc(mx, my, c.isPlayer ? 5 : 3.8, 0, Math.PI * 2);
    ctx.fill();
  });
}

function showRaceBanner(text) {
  const banner = document.getElementById('race-banner');
  banner.textContent = text;
  banner.classList.remove('d-none');
  setTimeout(() => banner.classList.add('d-none'), 2200);
}

// ============================================================================
// FLUXO DE CORRIDA (LARGADA COM SEMÁFORO FIA & PÓDIO)
// ============================================================================
function startRaceSequence() {
  initAudio();
  if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();

  document.getElementById('menu-screen').classList.add('d-none');
  document.getElementById('finish-screen').classList.add('d-none');
  document.getElementById('hud-screen').classList.remove('d-none');

  spawnCars();
  bestLapTime = Infinity;
  gameState = 'COUNTDOWN';

  const lightsBox = document.getElementById('start-lights-container');
  const pods = lightsBox.querySelectorAll('.light-pod');
  pods.forEach(p => p.classList.remove('on'));
  lightsBox.classList.remove('d-none');

  // Acende as 5 luzes vermelhas sequencialmente
  pods.forEach((pod, idx) => {
    setTimeout(() => pod.classList.add('on'), (idx + 1) * 550);
  });

  // Apaga todas as luzes -> LARGADA!
  setTimeout(() => {
    pods.forEach(p => p.classList.remove('on'));
    gameState = 'RACING';
    raceStartTime = performance.now();
    currentLapStart = raceStartTime;
    setTimeout(() => lightsBox.classList.add('d-none'), 700);
  }, 3400);
}

function endRace() {
  gameState = 'FINISHED';
  const sorted = [...cars].sort((a, b) => b.totalProgress - a.totalProgress);
  const playerPos = sorted.findIndex(c => c.isPlayer) + 1;

  document.getElementById('finish-title').textContent = `${playerPos}º LUGAR!`;
  document.getElementById('finish-subtitle').textContent =
    playerPos === 1 ? 'Vitória espetacular no Grande Prêmio!' : 'Bandeira quadriculada recebida!';

  const resultsHTML = sorted.map((c, idx) => `
    <div class="d-flex justify-content-between align-items-center p-2 mb-2 rounded ${c.isPlayer ? 'bg-danger bg-opacity-25 border border-danger' : 'bg-white bg-opacity-10'}">
      <div><strong>${idx + 1}º</strong> — ${c.team.name} ${c.isPlayer ? '(VOCÊ)' : ''}</div>
      <div class="mono small">${idx === 0 ? formatTime(performance.now() - raceStartTime) : '+' + ((sorted[0].totalProgress - c.totalProgress) * 42).toFixed(2) + 's'}</div>
    </div>
  `).join('');

  document.getElementById('podium-results').innerHTML = resultsHTML;
  document.getElementById('finish-screen').classList.remove('d-none');
}

// ============================================================================
// LOOP PRINCIPAL & EVENTOS DE INTERFACE
// ============================================================================
let lastFrameTime = performance.now();

function animate(now) {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, (now - lastFrameTime) / 1000);
  lastFrameTime = now;

  if (helicopterGroup) {
    helicopterGroup.userData.rotor.rotation.y += dt * 28;
    helicopterGroup.position.x = 120 + Math.cos(now * 0.00025) * 90;
    helicopterGroup.position.z = 40 + Math.sin(now * 0.00025) * 90;
  }

  if (gameState === 'RACING' || gameState === 'FINISHED') {
    cars.forEach(car => updateCarPhysics(car, dt, now));
    updateParticles(dt);
  }

  const player = cars.find(c => c.isPlayer);
  if (player) {
    updateEngineSound(Math.max(0, player.speed / 95), keys.boost && player.ers > 2, player.isDrifting);
  }

  updateCamera(dt, now * 0.001);
  if (gameState !== 'MENU') updateHUD(now);

  renderer.render(scene, camera);
}

function onWindowResize() {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
}

// Listeners de Teclado
window.addEventListener('keydown', e => {
  if (e.code === 'KeyW' || e.code === 'ArrowUp') keys.up = true;
  if (e.code === 'KeyS' || e.code === 'ArrowDown') keys.down = true;
  if (e.code === 'KeyA' || e.code === 'ArrowLeft') keys.left = true;
  if (e.code === 'KeyD' || e.code === 'ArrowRight') keys.right = true;
  if (e.code === 'Space') keys.drift = true;
  if (e.code === 'ShiftLeft' || e.code === 'ShiftRight' || e.code === 'KeyE') keys.boost = true;
  if (e.code === 'KeyC') cycleCamera();
});

window.addEventListener('keyup', e => {
  if (e.code === 'KeyW' || e.code === 'ArrowUp') keys.up = false;
  if (e.code === 'KeyS' || e.code === 'ArrowDown') keys.down = false;
  if (e.code === 'KeyA' || e.code === 'ArrowLeft') keys.left = false;
  if (e.code === 'KeyD' || e.code === 'ArrowRight') keys.right = false;
  if (e.code === 'Space') keys.drift = false;
  if (e.code === 'ShiftLeft' || e.code === 'ShiftRight' || e.code === 'KeyE') keys.boost = false;
});

function cycleCamera() {
  cameraMode = (cameraMode + 1) % 3;
  const labels = ['T-CAM', 'CHASE', 'VISOR'];
  document.getElementById('cam-label').textContent = labels[cameraMode];
}

// Listeners de Menu & Touch
document.querySelectorAll('#team-selector .team-card').forEach(card => {
  card.addEventListener('click', () => {
    document.querySelectorAll('#team-selector .team-card').forEach(c => c.classList.remove('active'));
    card.classList.add('active');
    selectedTeam = parseInt(card.dataset.team);
    spawnCars();
  });
});

document.querySelectorAll('#tire-selector .tire-option').forEach(opt => {
  opt.addEventListener('click', () => {
    document.querySelectorAll('#tire-selector .tire-option').forEach(o => o.classList.remove('active'));
    opt.classList.add('active');
    selectedTire = opt.dataset.tire;
    spawnCars();
  });
});

document.querySelectorAll('input[name="weather"]').forEach(radio => {
  radio.addEventListener('change', e => {
    selectedWeather = e.target.value;
    buildSkyAndEnvironment(selectedWeather);
  });
});

document.getElementById('btn-start-race').addEventListener('click', startRaceSequence);
document.getElementById('btn-restart').addEventListener('click', startRaceSequence);
document.getElementById('btn-menu').addEventListener('click', () => {
  gameState = 'MENU';
  document.getElementById('finish-screen').classList.add('d-none');
  document.getElementById('hud-screen').classList.add('d-none');
  document.getElementById('menu-screen').classList.remove('d-none');
  spawnCars();
});
document.getElementById('btn-camera').addEventListener('click', cycleCamera);

function bindTouch(id, keyName) {
  const btn = document.getElementById(id);
  if (!btn) return;
  btn.addEventListener('touchstart', e => { e.preventDefault(); keys[keyName] = true; });
  btn.addEventListener('touchend', e => { e.preventDefault(); keys[keyName] = false; });
}
bindTouch('touch-left', 'left');
bindTouch('touch-right', 'right');
bindTouch('touch-gas', 'up');
bindTouch('touch-brake', 'down');
bindTouch('touch-drift', 'drift');
bindTouch('touch-boost', 'boost');

// Inicializa o Jogo
initScene();
requestAnimationFrame(animate);