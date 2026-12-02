/* *********************************************************************
 *  THE PLANE RUN  -  3D chase-camera edition
 *
 *  The world is a big rolling cylinder of ocean (radius R). The camera
 *  sits behind the plane, the sea rolls towards you, and meteors, gems,
 *  islands and clouds rise over the horizon as you fly.
 *
 *  Press C during play to switch to the classic side view.
 *
 *  File layout:
 *    1. Settings, themes and global variables
 *    2. Helpers (maths, colours, glow textures, sound)
 *    3. Scene setup (renderer, camera, lights)
 *    4. World objects (ocean, clouds, islands, stars, speed lines, birds)
 *    5. Game objects (meteors, gems, bullets, particles)
 *    6. Game logic (spawning, collisions, scoring, stages, crash)
 *    7. Camera, HUD and themes
 *    8. Input (mouse, keyboard, touch)
 *    9. Main loop and start-up
 * ******************************************************************* */


/* =====================================================================
 * 1. SETTINGS, THEMES AND GLOBALS
 * =================================================================== */

var R = 600;                    // radius of the ocean "planet"
var SPAWN_ANGLE = 0.95;         // how far ahead (radians around the world) new things appear - just past the horizon
var PLANE_HOME_Y = 100;         // default flying height
var PLANE_RANGE_X = 92;         // how far left/right the plane can go
var PLANE_RANGE_Y = 55;         // how far up/down the plane can go
var MIN_PLANE_Y = 42;           // never fly lower than this (waves!)

/* Each stage has its own time of day. The game fades smoothly between them. */
var THEMES = [
  { name: 'Morning Breeze',
    sky: [0x4f9be0, 0x86c3ee, 0xc6e6f6, 0xf6f1dc, 0xa9e3d8],
    sun: { x: 30, y: 24, w: 9, h: 13, core: 0xfffef6, solid: 30, halo: 0xfff6d0, haloA: .55, haloAt: 60 },
    fog: 0xcfe6ee, sea: [0x22b8b0, 0x34c9bd, 0x1aa39c, 0x4fd6cf, 0x1b8f89], foam: 0xf2fffc, seaSpec: 0x5a6a70,
    hemiSky: 0xffffff, hemiGround: 0x2a5560, hemiI: .95, sunColor: 0xffffff, sunI: .85, amb: 0x8899bb, ambI: .3,
    cloud: 0xffffff, cloudEm: 0x2a3440, stars: 0 },
  { name: 'Sunset Coast',
    sky: [0x6d5bb0, 0xc77aa6, 0xf4a582, 0xffd59a, 0x8fd3c5],
    sun: { x: 64, y: 61, w: 22, h: 16, core: 0xfffad7, solid: 0, halo: 0xffd68c, haloA: .85, haloAt: 22 },
    fog: 0xf9c99a, sea: [0x20b2aa, 0x2ec4b6, 0x1a9e98, 0x48d1cc, 0x17857f], foam: 0xe9fff8, seaSpec: 0x6a5040,
    hemiSky: 0xffe6cc, hemiGround: 0x2a3550, hemiI: .85, sunColor: 0xffd2a0, sunI: 1.0, amb: 0xdc8874, ambI: .3,
    cloud: 0xfff4ea, cloudEm: 0x3a2a2a, stars: 0 },
  { name: 'Moonlit Sea',
    sky: [0x070b2a, 0x1b2160, 0x2c3075, 0x3d3f8f, 0x20335c],
    sun: { x: 70, y: 22, w: 5, h: 7, core: 0xfffbe8, solid: 40, halo: 0xffffe6, haloA: .25, haloAt: 55 },
    fog: 0x2f3478, sea: [0x1f4f7a, 0x24608c, 0x1a4468, 0x2c6f99, 0x1d5580], foam: 0x9fc4e8, seaSpec: 0x334477,
    hemiSky: 0x8890ff, hemiGround: 0x101030, hemiI: .55, sunColor: 0xbfd0ff, sunI: .6, amb: 0x303070, ambI: .4,
    cloud: 0x8a90c8, cloudEm: 0x111133, stars: 1 },
  { name: 'Aurora Dawn',
    sky: [0x241a55, 0x5d3a8c, 0xc979a0, 0xffc3a0, 0x9ad0c8],
    sun: { x: 38, y: 63, w: 16, h: 12, core: 0xfff2e0, solid: 0, halo: 0xffb0a0, haloA: .8, haloAt: 25 },
    fog: 0xe7b3b6, sea: [0x3a9ea5, 0x4bb3b0, 0x2f8c96, 0x5fc2bd, 0x287a85], foam: 0xfff0f5, seaSpec: 0x604050,
    hemiSky: 0xffd6e8, hemiGround: 0x302040, hemiI: .8, sunColor: 0xffc0b0, sunI: .9, amb: 0xc08090, ambI: .3,
    cloud: 0xffe0ec, cloudEm: 0x3a2030, stars: .35 }
];

/* three.js basics */
var scene, camera, renderer, hemiLight, sunLight, ambLight;
var WIDTH = window.innerWidth, HEIGHT = window.innerHeight;

/* world + game objects */
var aircraft, ocean, sky, islands, stars, speedLines;
var meteors = [], meteorPool = [];
var jewels = [], jewelPool = [];
var bullets = [], bulletPool = [];
var birds = [];
var particles = [], particlePools = { basic: [], phong: [], glow: [] };

/* shared geometry/materials/textures, created in setupShared() */
var GEO = {}, MAT = {}, TEX = {};

/* game state (see resetController) */
var controller;
var game = {
  mode: 'run',             // run (Meteor Run) | dogfight
  selectedMode: 'run',
  bestDF: 0,
  state: 'intro',          // intro | playing | paused | crashing | over
  cameraMode: 'chase',     // chase | side
  muted: false,
  best: 0,
  canRestart: false,
  time: 0,
  camLerp: .003            // camera follow speed (slower right after starting so the intro camera swoops in)
};
var clockPrev = 0;

/* input state */
var input = { mx: 0, my: 0, keys: {}, fireHeld: false, touchId: null, touchStart: null };

/* handles to HTML elements */
var hud = {};

/* theme fading */
var themeState = { from: null, to: null, current: null, t: 1 };

/* reusable vectors (avoids creating garbage every frame) */
var tmpV = new THREE.Vector3(), tmpV2 = new THREE.Vector3(), camLook = new THREE.Vector3(0, 95, -220);


/* =====================================================================
 * 2. HELPERS
 * =================================================================== */

function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
function lerp(a, b, t) { return a + (b - a) * t; }
function rand(a, b) { return a + Math.random() * (b - a); }
function smooth(t) { return t * t * (3 - 2 * t); }
/* frame-rate independent smoothing factor */
function damp(rate, dt) { return 1 - Math.exp(-rate * dt); }

function hexToRgb(h) { return [(h >> 16) & 255, (h >> 8) & 255, h & 255]; }
function mixHex(a, b, t) {
  var A = hexToRgb(a), B = hexToRgb(b);
  return (Math.round(lerp(A[0], B[0], t)) << 16) | (Math.round(lerp(A[1], B[1], t)) << 8) | Math.round(lerp(A[2], B[2], t));
}
function cssColor(h, a) { var c = hexToRgb(h); return 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + (a == null ? 1 : a) + ')'; }

/* soft round glow texture drawn on a canvas, used for sprites */
function glowTexture(inner, outer) {
  var c = document.createElement('canvas');
  c.width = c.height = 128;
  var g = c.getContext('2d');
  var gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, inner);
  gr.addColorStop(.35, outer);
  gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 128, 128);
  var t = new THREE.Texture(c);
  t.needsUpdate = true;
  return t;
}
function makeGlow(tex, size) {
  var s = new THREE.Sprite(new THREE.SpriteMaterial({
    map: tex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: true
  }));
  s.scale.set(size, size, 1);
  return s;
}
function flatMat(color, extra) {
  var o = extra || {};
  o.color = color;
  o.shading = THREE.FlatShading;
  return new THREE.MeshPhongMaterial(o);
}

/* world position for something that sits on the rolling world:
   angle = how far ahead around the world (0 = right under the plane),
   x = left/right, alt = height above the sea */
function placeOnWorld(pos, x, angle, alt) {
  var r = R + alt;
  pos.set(x, -R + r * Math.cos(angle), -r * Math.sin(angle));
}

/* the reverse of placeOnWorld: turn a world position into x / angle / alt */
function worldCoords(pos, out) {
  var cy = pos.y + R;
  out.x = pos.x;
  out.angle = Math.atan2(-pos.z, cy);
  out.alt = Math.sqrt(cy * cy + pos.z * pos.z) - R;
  return out;
}

/* distance used for collisions. In side view depth (x) is ignored,
   because you can't see or steer in that direction. */
function hitDistance(a, b) {
  var dx = game.cameraMode === 'side' ? 0 : a.x - b.x;
  var dy = a.y - b.y, dz = a.z - b.z;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

/* how fast the sea surface moves towards the camera (units per ms) */
function worldZSpeed() { return controller.speed * R; }

/* ---------- sound: each file is loaded once and cloned to play ---------- */
var SOUNDS = {};
function loadSounds() {
  var files = { fire: 'sounds/bulletFire.wav', rock: 'sounds/rockBreaking.wav', jewel: 'sounds/jewel.mp3',
                gameOver: 'sounds/gameOver.mp3', levelUp: 'sounds/levelUp.mp3' };
  for (var k in files) {
    var a = new Audio(files[k]);
    a.preload = 'auto';
    SOUNDS[k] = a;
  }
}
function playSound(name, volume) {
  if (game.muted || !SOUNDS[name]) return;
  var a = SOUNDS[name].cloneNode();
  a.volume = volume == null ? 1 : volume;
  var p = a.play();
  if (p && p.catch) p.catch(function () {});
}
function music(play) {
  var bg = document.getElementById('backAudio');
  bg.volume = .45;
  bg.muted = game.muted;
  if (play) { var p = bg.play(); if (p && p.catch) p.catch(function () {}); }
  else bg.pause();
}

/* best score is kept in the browser (wrapped in try/catch because some browsers block storage) */
function loadBest() { try { game.best = parseInt(localStorage.getItem('planeRunBest') || '0', 10) || 0; game.muted = localStorage.getItem('planeRunMuted') === '1'; } catch (e) {} }
function saveBest() { try { localStorage.setItem('planeRunBest', String(game.best)); } catch (e) {} }
function saveMuted() { try { localStorage.setItem('planeRunMuted', game.muted ? '1' : '0'); } catch (e) {} }


/* =====================================================================
 * 3. SCENE SETUP
 * =================================================================== */

function setupScene() {
  scene = new THREE.Scene();
  scene.fog = new THREE.Fog(THEMES[0].fog, 260, 1150);

  camera = new THREE.PerspectiveCamera(60, WIDTH / HEIGHT, 1, 3200);
  camera.position.set(0, 124, 112);
  scene.add(camera);   // camera is in the scene so speed lines can be attached to it

  renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(WIDTH, HEIGHT);
  renderer.shadowMap.enabled = true;
  document.getElementById('mainScene').appendChild(renderer.domElement);
}

function setupLights() {
  hemiLight = new THREE.HemisphereLight(0xffffff, 0x2a5560, .9);
  ambLight = new THREE.AmbientLight(0x8899bb, .3);
  sunLight = new THREE.DirectionalLight(0xffffff, .9);
  sunLight.position.set(150, 300, -350);
  sunLight.castShadow = true;
  sunLight.shadow.camera.left = -300;
  sunLight.shadow.camera.right = 300;
  sunLight.shadow.camera.top = 300;
  sunLight.shadow.camera.bottom = -300;
  sunLight.shadow.camera.near = 1;
  sunLight.shadow.camera.far = 1200;
  sunLight.shadow.mapSize.width = sunLight.shadow.mapSize.height = 2048;
  var backLight = new THREE.DirectionalLight(0xffffff, .35);   // lights the plane from behind (the side we see)
  backLight.position.set(-100, 120, 300);
  scene.add(hemiLight, ambLight, sunLight, backLight);
}

function setupShared() {
  TEX.fire = glowTexture('rgba(255,240,180,1)', 'rgba(255,110,40,.55)');
  TEX.green = glowTexture('rgba(200,255,200,1)', 'rgba(40,230,120,.45)');
  TEX.gold = glowTexture('rgba(255,255,220,1)', 'rgba(255,200,60,.6)');
  TEX.white = glowTexture('rgba(255,255,255,1)', 'rgba(200,230,255,.5)');

  GEO.rock = new THREE.TetrahedronGeometry(8, 2);
  GEO.gem = new THREE.OctahedronGeometry(5, 0);
  GEO.bullet = new THREE.BoxGeometry(1.4, 1.4, 14);
  GEO.particle = new THREE.TetrahedronGeometry(1, 0);
  GEO.puff = new THREE.IcosahedronGeometry(14, 1);

  MAT.rock = flatMat(0x4a2a6a, { emissive: 0x5a1030, shininess: 5 });
  MAT.gem = flatMat(0x1ce678, { emissive: 0x0c7a3a, shininess: 90, specular: 0xffffff });
  MAT.bullet = new THREE.MeshBasicMaterial({ color: 0xfff6b0 });
  MAT.cloud = flatMat(0xffffff, { transparent: true, opacity: .95, emissive: 0x2a3440 });
  MAT.bird = flatMat(0xffffff);
}


/* =====================================================================
 * 4. WORLD OBJECTS
 * =================================================================== */

/* ---------- 4.1 Ocean: a cylinder lying sideways that rolls towards the camera ---------- */
var Ocean = function () {
  var geo = new THREE.CylinderGeometry(R, R, 1800, 72, 26, true);
  geo.applyMatrix(new THREE.Matrix4().makeRotationZ(Math.PI / 2));   // axis along X (left-right)
  geo.mergeVertices();

  // every vertex bobs in and out around its starting point
  this.waves = [];
  for (var i = 0; i < geo.vertices.length; i++) {
    var v = geo.vertices[i];
    var len = Math.sqrt(v.y * v.y + v.z * v.z) || 1;
    this.waves.push({
      x: v.x, y: v.y, z: v.z, dy: v.y / len, dz: v.z / len,
      ang: Math.random() * Math.PI * 2,
      amp: rand(4, 15),
      speed: rand(.001, .003),
      lift: 0
    });
  }
  // each triangle picks one of 5 shades; crests turn into white foam
  this.faceShade = [];
  for (var f = 0; f < geo.faces.length; f++) {
    geo.faces[f].color = new THREE.Color();
    this.faceShade.push(Math.floor(Math.random() * 5));
  }
  this.palette = [];
  for (var p = 0; p < 5; p++) this.palette.push(new THREE.Color());
  this.foam = new THREE.Color();

  this.material = flatMat(0xffffff, { vertexColors: THREE.FaceColors, transparent: true, opacity: .92, shininess: 30, specular: 0x6a5040 });
  this.mesh = new THREE.Mesh(geo, this.material);
  this.mesh.receiveShadow = true;
  this.mesh.position.y = -R;
  this.frame = 0;
};

Ocean.prototype.setColours = function (seaList, foam) {
  for (var i = 0; i < 5; i++) this.palette[i].setHex(seaList[i]);
  this.foam.setHex(foam);
};

Ocean.prototype.update = function (dt) {
  this.mesh.rotation.x += controller.speed * dt;
  if (this.mesh.rotation.x > Math.PI * 2) this.mesh.rotation.x -= Math.PI * 2;

  var geo = this.mesh.geometry, verts = geo.vertices, waves = this.waves;
  for (var i = 0; i < verts.length; i++) {
    var w = waves[i];
    w.ang += w.speed * dt;
    w.lift = Math.sin(w.ang) * w.amp;
    verts[i].x = w.x + Math.cos(w.ang) * w.amp * .3;
    verts[i].y = w.y + w.dy * w.lift;
    verts[i].z = w.z + w.dz * w.lift;
  }
  geo.verticesNeedUpdate = true;

  // recolour every other frame (foam follows the wave crests)
  if ((this.frame++ & 1) === 0) {
    var faces = geo.faces;
    for (var f = 0; f < faces.length; f++) {
      var fc = faces[f];
      var crest = (waves[fc.a].lift + waves[fc.b].lift + waves[fc.c].lift) / 3;
      fc.color.copy(crest > 10.5 ? this.foam : this.palette[this.faceShade[f]]);
    }
    geo.colorsNeedUpdate = true;
  }
};

/* ---------- 4.2 Clouds: puffy groups on a sky cylinder that turns a bit slower than the sea ---------- */
function makeCloud() {
  var cloud = new THREE.Object3D();
  var n = 4 + Math.floor(Math.random() * 4);
  for (var p = 0; p < n; p++) {
    var m = new THREE.Mesh(GEO.puff, MAT.cloud);
    var s = rand(.6, 1.4);
    m.scale.set(s * 1.2, s, s);
    m.position.set(p * 14 - n * 7, Math.random() * 8, Math.random() * 12);
    cloud.add(m);
  }
  return cloud;
}

var Sky = function () {
  this.mesh = new THREE.Object3D();
  this.mesh.position.y = -R;
  this.clouds = [];
  var count = 30;
  for (var i = 0; i < count; i++) {
    var cloud = makeCloud();
    var a = (i / count) * Math.PI * 2 + rand(0, .15);
    var high = i % 4 === 0;    // a few clouds pass high overhead, the rest float off to the sides
    var x = high ? rand(-160, 160) : (i % 2 ? 1 : -1) * rand(230, 520);
    var r = R + (high ? rand(320, 440) : rand(170, 360));
    cloud.position.set(x, r * Math.cos(a), r * Math.sin(a));
    cloud.rotation.x = a;
    var s = rand(.8, 2.1);
    cloud.scale.set(s, s, s);
    this.clouds.push(cloud);
    this.mesh.add(cloud);
  }
};
Sky.prototype.update = function (dt) {
  this.mesh.rotation.x += controller.speed * dt * .75;
  var side = game.cameraMode === 'side';
  for (var i = 0; i < this.clouds.length; i++) this.clouds[i].visible = !(side && this.clouds[i].position.x > 90);
};

/* ---------- 4.3 Islands with palm trees, stuck to the sea so they roll with it ---------- */
function makeIsland() {
  var g = new THREE.Object3D();
  var sand = new THREE.Mesh(new THREE.CylinderGeometry(18, 34, 16, 7), flatMat(0xe6c98a));
  sand.receiveShadow = true;
  g.add(sand);
  var grass = new THREE.Mesh(new THREE.CylinderGeometry(10, 18, 8, 7), flatMat(0x5fae5a));
  grass.position.y = 12;
  g.add(grass);
  var palms = 1 + Math.floor(Math.random() * 3);
  for (var p = 0; p < palms; p++) {
    var palm = new THREE.Object3D();
    palm.position.set(p * 9 - 6, 14, (p % 2) * 6 - 3);
    var trunk = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 2, 24, 5), flatMat(0x8a5a32));
    trunk.position.y = 12;
    trunk.rotation.z = rand(-.25, .25);
    palm.add(trunk);
    for (var l = 0; l < 5; l++) {
      var leaf = new THREE.Mesh(new THREE.BoxGeometry(16, 1, 4), flatMat(0x2f9e4a));
      leaf.position.set(Math.cos(l * 1.25) * 7, 24, Math.sin(l * 1.25) * 7);
      leaf.rotation.y = -l * 1.25;
      leaf.rotation.z = -.4;
      palm.add(leaf);
    }
    g.add(palm);
  }
  return g;
}

var Islands = function () {
  this.mesh = new THREE.Object3D();
  this.mesh.position.y = -R;
  this.list = [];
  for (var i = 0; i < 7; i++) {
    var is = makeIsland();
    is.userData.angle = (i / 7) * Math.PI * 2 + rand(0, .4);
    this.reset(is);
    this.list.push(is);
    this.mesh.add(is);
  }
};
Islands.prototype.reset = function (is) {
  var a = is.userData.angle, r = R - 3;
  is.position.set((Math.random() < .5 ? -1 : 1) * rand(175, 430), r * Math.cos(a), r * Math.sin(a));
  is.rotation.set(a, Math.random() * 6, 0);
  var s = rand(.8, 1.9);
  is.scale.set(s, s, s);
};
Islands.prototype.update = function () {
  this.mesh.rotation.x = ocean.mesh.rotation.x;     // move exactly with the sea
  var side = game.cameraMode === 'side';
  for (var i = 0; i < this.list.length; i++) {
    var is = this.list[i];
    var wa = (is.userData.angle + this.mesh.rotation.x) % (Math.PI * 2);
    // once an island has gone round under the sea, give it a new spot for its next pass
    if (wa > 1.3 && wa < 2.2) { if (!is.userData.moved) { this.reset(is); is.userData.moved = true; } }
    else is.userData.moved = false;
    is.visible = !(side && is.position.x > 90);
  }
};

/* ---------- 4.4 Stars for the night stages ---------- */
function makeStars() {
  var g = new THREE.Geometry();
  for (var i = 0; i < 700; i++) {
    var th = Math.random() * Math.PI * 2, ph = Math.random() * 1.3, r = 1500;
    g.vertices.push(new THREE.Vector3(r * Math.sin(ph) * Math.cos(th), r * Math.cos(ph) * .8 + 60, r * Math.sin(ph) * Math.sin(th)));
  }
  var m = new THREE.PointsMaterial({ color: 0xffffff, size: 2, sizeAttenuation: false, transparent: true, opacity: 0, fog: false });
  var pts = new THREE.Points(g, m);
  pts.visible = false;
  return pts;
}

/* ---------- 4.5 Speed lines (attached to the camera) ---------- */
var SpeedLines = function () {
  this.group = new THREE.Object3D();
  this.mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: .15, fog: false, depthWrite: false });
  var geo = new THREE.BoxGeometry(.5, .5, 50);
  this.lines = [];
  for (var i = 0; i < 16; i++) {
    var l = new THREE.Mesh(geo, this.mat);
    this.reset(l, true);
    this.lines.push(l);
    this.group.add(l);
  }
};
SpeedLines.prototype.reset = function (l, first) {
  var a = Math.random() * Math.PI * 2, r = rand(60, 120);
  l.position.set(Math.cos(a) * r * 1.8, Math.sin(a) * r * .6 - 8, first ? -rand(0, 320) : -320);
  l.scale.z = rand(.6, 1.4);
};
SpeedLines.prototype.update = function (dt) {
  var show = game.cameraMode === 'chase' && (game.state === 'playing' || game.state === 'crashing');
  this.group.visible = show;
  if (!show) return;
  this.mat.opacity = .08 + clamp((controller.speed - .0004) / .0005, 0, 1) * .14;
  for (var i = 0; i < this.lines.length; i++) {
    var l = this.lines[i];
    l.position.z += controller.speed * R * 3.2 * dt;
    if (l.position.z > 40) this.reset(l, false);
  }
};

/* ---------- 4.6 Seagulls (just for looks) ---------- */
function Bird() {
  this.mesh = new THREE.Object3D();
  var wing = new THREE.BoxGeometry(7, .6, 2);
  this.w1 = new THREE.Mesh(wing, MAT.bird); this.w1.position.x = -3;
  this.w2 = new THREE.Mesh(wing, MAT.bird); this.w2.position.x = 3;
  this.mesh.add(this.w1, this.w2);
  this.phase = Math.random() * 6;
}
function spawnBirds() {
  var n = 3 + Math.floor(Math.random() * 3);
  var x = (Math.random() < .5 ? -1 : 1) * rand(60, 170), alt = rand(160, 210);
  for (var i = 0; i < n; i++) {
    var b = new Bird();
    b.angle = SPAWN_ANGLE + i * .015;
    b.x = x + i * 10;
    b.alt = alt + (i % 2) * 8;
    scene.add(b.mesh);
    birds.push(b);
  }
}
function updateBirds(dt) {
  for (var i = birds.length - 1; i >= 0; i--) {
    var b = birds[i];
    b.angle -= controller.speed * dt * .75;
    placeOnWorld(b.mesh.position, b.x, b.angle, b.alt);
    var flap = Math.sin(game.time * .012 + b.phase) * .5;
    b.w1.rotation.z = .3 + flap;
    b.w2.rotation.z = -.3 - flap;
    if (b.angle < -.3) { scene.remove(b.mesh); birds.splice(i, 1); }
  }
}


/* =====================================================================
 * 5. GAME OBJECTS
 * =================================================================== */

/* ---------- 5.1 Plane ---------- */
function createAircraft() {
  aircraft = new FancyAircraft();          // model lives in planeModel.js
  aircraft.mesh.scale.set(.25, .25, .25);
  aircraft.mesh.rotation.order = 'YZX';     // y = heading, z = pitch, x = roll
  aircraft.mesh.rotation.y = Math.PI / 2;   // nose points into the screen
  aircraft.mesh.position.set(0, PLANE_HOME_Y, 0);
  aircraft.mesh.traverse(function (o) { o.castShadow = true; });
  scene.add(aircraft.mesh);
}

/* ---------- 5.2 Meteors: dark rock, hot glow and a trail of embers ---------- */
function Meteor() {
  this.mesh = new THREE.Object3D();
  this.rock = new THREE.Mesh(GEO.rock, MAT.rock);
  this.rock.castShadow = true;
  this.mesh.add(this.rock);
  this.mesh.add(makeGlow(TEX.fire, 34));
  for (var e = 1; e < 6; e++) {
    var ember = makeGlow(TEX.fire, 16 - e * 2);
    ember.position.set(rand(-2, 2), 2 + e * 1.5, -e * 8);   // trail streams away from the camera
    ember.material.opacity = 1 - e * .15;
    this.mesh.add(ember);
  }
}

/* ---------- 5.3 Gems (health) ---------- */
function Jewel() {
  this.mesh = new THREE.Object3D();
  this.gem = new THREE.Mesh(GEO.gem, MAT.gem);
  this.gem.scale.set(1, 1.5, 1);
  this.gem.castShadow = true;
  this.mesh.add(this.gem);
  this.mesh.add(makeGlow(TEX.green, 26));
}

/* ---------- 5.4 Bullets: glowing tracers ---------- */
function Bullet() {
  this.mesh = new THREE.Mesh(GEO.bullet, MAT.bullet);
  this.mesh.add(makeGlow(TEX.gold, 12));
}

/* ---------- 5.5 Particles (trails, smoke, explosions, splashes) ----------
   kinds: 'basic' = unlit (trails/smoke), 'phong' = lit debris, 'glow' = additive flash sprite */
function getParticle(kind) {
  var p = particlePools[kind].pop();
  if (p) return p;
  p = { kind: kind, vel: new THREE.Vector3() };
  if (kind === 'glow') p.mesh = makeGlow(TEX.fire, 1);
  else if (kind === 'basic') p.mesh = new THREE.Mesh(GEO.particle, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false }));
  else p.mesh = new THREE.Mesh(GEO.particle, flatMat(0xffffff, { transparent: true }));
  return p;
}

/* o: { vx, vy, vz, life, size, grow, gravity, drift, alpha, spin, color, emissive, tex } */
function emit(kind, pos, o) {
  if (particles.length > 500) return;
  var p = getParticle(kind);
  p.mesh.position.copy(pos);
  p.vel.set(o.vx || 0, o.vy || 0, o.vz || 0);
  p.life = p.maxLife = o.life || 600;
  p.size = o.size || 1;
  p.grow = o.grow || 0;
  p.gravity = o.gravity || 0;
  p.drift = o.drift !== false;          // drift = carried along with the moving world
  p.alpha = o.alpha == null ? 1 : o.alpha;
  p.spin = o.spin || 0;
  if (kind === 'glow') p.mesh.material.map = o.tex || TEX.fire;
  else p.mesh.material.color.setHex(o.color == null ? 0xffffff : o.color);
  if (kind === 'phong') p.mesh.material.emissive.setHex(o.emissive || 0);
  p.mesh.material.opacity = p.alpha;
  p.mesh.rotation.set(Math.random() * 6, Math.random() * 6, 0);
  p.mesh.scale.set(p.size, p.size, kind === 'glow' ? 1 : p.size);
  scene.add(p.mesh);
  particles.push(p);
}

function updateParticles(dt) {
  var drift = worldZSpeed();
  for (var i = particles.length - 1; i >= 0; i--) {
    var p = particles[i];
    p.life -= dt;
    if (p.life <= 0) {
      scene.remove(p.mesh);
      particlePools[p.kind].push(p);
      particles.splice(i, 1);
      continue;
    }
    var t = 1 - p.life / p.maxLife;
    p.vel.y -= p.gravity * dt;
    p.mesh.position.x += p.vel.x * dt;
    p.mesh.position.y += p.vel.y * dt;
    p.mesh.position.z += p.vel.z * dt + (p.drift ? drift * dt : 0);
    var s = Math.max(.01, p.size * (1 + p.grow * t));
    p.mesh.scale.set(s, s, p.kind === 'glow' ? 1 : s);
    p.mesh.material.opacity = p.alpha * (1 - t);
    if (p.kind !== 'glow') { p.mesh.rotation.x += p.spin * dt; p.mesh.rotation.y += p.spin * dt; }
  }
}

function explode(pos, colours, count, power) {
  for (var i = 0; i < count; i++) {
    emit('phong', pos, {
      color: colours[i % colours.length], emissive: i % 3 === 0 ? 0x662200 : 0,
      vx: rand(-.5, .5) * power, vy: rand(-.3, .7) * power, vz: rand(-.5, .5) * power,
      gravity: .0003, life: rand(600, 1000), size: rand(1.5, 4), spin: .01
    });
  }
  emit('glow', pos, { tex: TEX.fire, size: 30, grow: 1.8, life: 450 });
}

function splash(pos) {
  for (var i = 0; i < 40; i++) {
    emit('phong', pos, {
      color: i % 2 ? 0xffffff : 0xbff5ee, vx: rand(-.08, .08), vy: rand(.08, .22), vz: rand(-.08, .08),
      gravity: .0005, life: rand(700, 1200), size: rand(1.5, 3.5), spin: .01
    });
  }
  emit('glow', pos, { tex: TEX.white, size: 40, grow: 2, life: 600 });
}

/* trails behind the plane: propeller wash, wingtip contrails, and smoke when damaged */
var trailTimer = 0;
function emitTrails(dt) {
  if (!aircraft.mesh.visible || game.state === 'intro') return;
  trailTimer += dt;
  var playing = game.state === 'playing';
  if (trailTimer > 30) {
    trailTimer = 0;
    aircraft.mesh.localToWorld(tmpV.set(-95, 0, 0));
    if (playing) emit('basic', tmpV, { color: 0xffffff, size: .8, grow: 1.6, life: 380, alpha: .5, vy: .002 });
    // smoke from the engine when health is low or while crashing
    if (game.state === 'crashing' || controller.health < 35) {
      aircraft.rotor.getWorldPosition(tmpV2);
      var dark = game.state === 'crashing';
      emit('basic', tmpV2, { color: dark ? 0x333333 : 0x777777, size: dark ? 3 : 2, grow: 2.5, life: dark ? 1200 : 900,
                             alpha: dark ? .7 : .45, vy: .01, vx: rand(-.01, .01) });
    }
  }
  if (playing && game.cameraMode === 'chase' && aircraft.tipL) {
    aircraft.tipL.getWorldPosition(tmpV);
    emit('basic', tmpV, { color: 0xffffff, size: .45, life: 260, alpha: .5 });
    aircraft.tipR.getWorldPosition(tmpV);
    emit('basic', tmpV, { color: 0xffffff, size: .45, life: 260, alpha: .5 });
  }
}


/* =====================================================================
 * 6. GAME LOGIC
 * =================================================================== */

/* Called at the start of every run. Holds everything that changes during a game. */
function resetController() {
  controller = {
    baseSpeed: .00035,       // world rotation speed (radians per ms) before the multiplier
    targetBaseSpeed: .00035,
    speed: .00018,

    points: 0,
    stage: 1,
    stageLength: 1000,       // points per stage
    nextStageAt: 1000,
    health: 100,
    healthDrain: 3,          // health lost per unit of distance (fuel)
    meteorDamage: 12,
    jewelHealth: 3,

    // spawning uses "next at" thresholds so nothing gets skipped when points jump (old bug)
    nextMeteorAt: 60, meteorGap: 55,
    nextJewelAt: 25, jewelGap: 110,
    nextBirdAt: 150,

    ammo: 6, maxAmmo: 8, ammoRecharge: 2500, ammoTimer: 0, fireCooldown: 0,

    combo: 0, comboTimer: 0,

    pushX: 0, pushY: 0,      // knock-back after a hit
    wobble: 0, shake: 0, flash: 0,
    fallSpeed: 0
  };
}

function clearEntities() {
  var i;
  for (i = 0; i < meteors.length; i++) { scene.remove(meteors[i].mesh); meteorPool.push(meteors[i]); }
  for (i = 0; i < jewels.length; i++) { scene.remove(jewels[i].mesh); jewelPool.push(jewels[i]); }
  for (i = 0; i < bullets.length; i++) { scene.remove(bullets[i].mesh); bulletPool.push(bullets[i]); }
  for (i = 0; i < birds.length; i++) scene.remove(birds[i].mesh);
  meteors.length = 0; jewels.length = 0; bullets.length = 0; birds.length = 0;
}

/* ---------- spawning ---------- */
function spawnMeteorWave() {
  var n = Math.min(1 + controller.stage, 7);
  for (var i = 0; i < n; i++) {
    var m = meteorPool.pop() || new Meteor();
    m.angle = SPAWN_ANGLE + rand(0, .3);
    m.x = rand(-PLANE_RANGE_X - 10, PLANE_RANGE_X + 10);
    m.alt = rand(PLANE_HOME_Y - PLANE_RANGE_Y, PLANE_HOME_Y + PLANE_RANGE_Y);
    m.size = rand(1.1, 2.2);
    m.radius = 7.5 * m.size;
    m.mesh.scale.set(m.size, m.size, m.size);
    // from stage 2, some meteors weave left and right
    m.drift = (controller.stage >= 2 && Math.random() < .4) ? rand(20, 45) : 0;
    m.phase = Math.random() * 6.28;
    m.speedFactor = rand(1.1, 1.35);   // a bit faster than the sea, so they fly at you
    m.passed = false;
    scene.add(m.mesh);
    meteors.push(m);
  }
}

function spawnJewelTrail() {
  var n = 4 + Math.floor(Math.random() * 7);
  var baseX = rand(-75, 75), baseAlt = rand(60, 140), ax = rand(15, 35), ay = rand(8, 20);
  for (var i = 0; i < n; i++) {
    var j = jewelPool.pop() || new Jewel();
    j.angle = SPAWN_ANGLE + i * .04;
    j.x = clamp(baseX + ax * Math.sin(i * .45), -PLANE_RANGE_X, PLANE_RANGE_X);
    j.alt = clamp(baseAlt + ay * Math.cos(i * .5), MIN_PLANE_Y + 5, PLANE_HOME_Y + PLANE_RANGE_Y);
    j.spin = Math.random() * 6;
    scene.add(j.mesh);
    jewels.push(j);
  }
}

/* ---------- moving things + collisions ---------- */
function updateMeteors(dt) {
  var planePos = aircraft.mesh.position;
  var playing = game.state === 'playing';
  for (var i = meteors.length - 1; i >= 0; i--) {
    var m = meteors[i];
    m.angle -= controller.speed * m.speedFactor * dt;
    var x = m.x + Math.sin(game.time * .0015 + m.phase) * m.drift;
    placeOnWorld(m.mesh.position, x, m.angle, m.alt);
    m.rock.rotation.x += .002 * dt;
    m.rock.rotation.y += .003 * dt;

    if (playing) {
      var d = hitDistance(planePos, m.mesh.position);
      if (d < m.radius + 9) { planeHit(m); removeMeteor(i); continue; }
      // near miss bonus when a meteor whizzes past
      if (!m.passed && m.mesh.position.z > planePos.z) {
        m.passed = true;
        if (d < m.radius + 30) {
          addPoints(50);
          popup('NEAR MISS +50', m.mesh.position, 'bonus');
        }
      }
    }
    if (m.angle < -.08) removeMeteor(i);   // gone just after passing the plane, before it fills the camera
  }
}
function removeMeteor(i) {
  scene.remove(meteors[i].mesh);
  meteorPool.push(meteors[i]);
  meteors.splice(i, 1);
}

function updateJewels(dt) {
  var planePos = aircraft.mesh.position;
  for (var i = jewels.length - 1; i >= 0; i--) {
    var j = jewels[i];
    j.angle -= controller.speed * dt;
    placeOnWorld(j.mesh.position, j.x, j.angle, j.alt + Math.sin(game.time * .004 + i) * 2);
    j.gem.rotation.y += .004 * dt;
    if (game.state === 'playing' && hitDistance(planePos, j.mesh.position) < 16) {
      collectJewel(j);
      scene.remove(j.mesh); jewelPool.push(j); jewels.splice(i, 1);
      continue;
    }
    if (j.angle < -.05) { scene.remove(j.mesh); jewelPool.push(j); jewels.splice(i, 1); }
  }
}

function updateBullets(dt) {
  // move in small steps so fast bullets can't skip through a meteor on a slow frame
  var steps = Math.ceil(1.2 * dt / 6);
  var stepDt = dt / steps;
  for (var i = bullets.length - 1; i >= 0; i--) {
    var b = bullets[i];
    var hit = false;
    for (var st = 0; st < steps && !hit; st++) {
      b.angle += 1.2 * stepDt / (R + b.alt);   // speed is per millisecond, so it's the same on every screen
      placeOnWorld(b.mesh.position, b.x, b.angle, b.alt);
      for (var k = meteors.length - 1; k >= 0; k--) {
        var m = meteors[k];
        if (hitDistance(b.mesh.position, m.mesh.position) < m.radius + 6) {
          tmpV.copy(m.mesh.position);
          explode(tmpV, [0x6a3a8a, 0xffa040, 0x4a2a6a], 16, .12);
          addPoints(100);
          popup('+100', tmpV, '');
          playSound('rock', .8);
          controller.shake = Math.max(controller.shake, .25);
          removeMeteor(k);
          hit = true;
          break;
        }
      }
    }
    b.mesh.rotation.x = -b.angle;
    b.life -= dt;
    if (hit || b.life <= 0 || b.angle > 1.2) {
      scene.remove(b.mesh);
      bulletPool.push(b);
      bullets.splice(i, 1);
    }
  }
}

/* ---------- actions ---------- */
function fire() {
  if (controller.ammo <= 0) {
    // little shake on the ammo panel so you know you're empty
    hud.ammoPanel.classList.remove('empty');
    void hud.ammoPanel.offsetWidth;
    hud.ammoPanel.classList.add('empty');
    clearTimeout(hud.ammoTimer);
    hud.ammoTimer = setTimeout(function () { hud.ammoPanel.classList.remove('empty'); }, 350);
    controller.fireCooldown = 300;
    return;
  }
  controller.ammo--;
  controller.fireCooldown = 180;
  var b = bulletPool.pop() || new Bullet();
  aircraft.rotor.getWorldPosition(b.mesh.position);
  // bullets fly at a constant height above the sea, following the curve of the world,
  // the same way meteors travel - so what lines up in the crosshair actually hits
  worldCoords(b.mesh.position, b);
  b.life = 1300;
  scene.add(b.mesh);
  bullets.push(b);
  emit('glow', b.mesh.position, { tex: TEX.gold, size: 10, grow: 1, life: 120, drift: false });
  playSound('fire', .5);
}

function addPoints(n) { controller.points += n; }

function collectJewel(j) {
  controller.combo++;
  controller.comboTimer = 1600;
  var mult = Math.min(controller.combo, 5);
  controller.health = Math.min(100, controller.health + controller.jewelHealth);
  addPoints(10 * mult);
  emit('glow', j.mesh.position, { tex: TEX.green, size: 18, grow: 1.5, life: 350 });
  for (var i = 0; i < 5; i++) {
    emit('phong', j.mesh.position, { color: 0x1ce678, emissive: 0x0c7a3a, vx: rand(-.06, .06), vy: rand(-.03, .08), vz: rand(-.06, .06), life: 450, size: 1.2, spin: .02 });
  }
  popup('+' + (10 * mult) + '  +3 ♥', j.mesh.position, 'gem');
  if (mult >= 2) {
    hud.combo.textContent = 'COMBO x' + mult;
    hud.combo.classList.add('show');
    hud.combo.classList.remove('bump');
    void hud.combo.offsetWidth;
    hud.combo.classList.add('bump');
  }
  playSound('jewel', .5);
}

function planeHit(m) {
  var p = aircraft.mesh.position;
  explode(m.mesh.position, [0x6a3a8a, 0xffa040, 0x4a2a6a], 16, .12);
  controller.health -= controller.meteorDamage;
  // knock the plane away from the meteor
  var dx = p.x - m.mesh.position.x, dy = p.y - m.mesh.position.y;
  var len = Math.sqrt(dx * dx + dy * dy) || 1;
  controller.pushX = dx / len * 35;
  controller.pushY = dy / len * 25;
  controller.wobble = 1;
  controller.shake = 1;
  controller.flash = 1;
  controller.combo = 0;
  hud.combo.classList.remove('show');
  popup('-' + controller.meteorDamage, p, 'hurt');
  playSound('rock', 1);
  if (controller.health <= 0) crash();
}

function stageUp() {
  controller.stage++;
  controller.nextStageAt += controller.stageLength;
  controller.targetBaseSpeed = Math.min(.00035 + .00003 * (controller.stage - 1), .0007);
  controller.ammo = controller.maxAmmo;
  var theme = THEMES[(controller.stage - 1) % THEMES.length];
  startThemeFade(theme);
  hud.stageNum.textContent = controller.stage;
  hud.stageName.textContent = theme.name;
  showBanner('Stage ' + controller.stage, theme.name);
  playSound('levelUp', .8);
}

function crash() {
  controller.health = 0;
  game.state = 'crashing';
  controller.fallSpeed = .01;
  hud.combo.classList.remove('show');
  hud.crosshair.classList.add('hidden');
  hud.fireBtn.classList.remove('active');
  playSound('gameOver', .9);
}

/* the main per-frame game rules while playing */
function updateGameplay(dt) {
  var c = controller;
  c.points += c.speed * dt * 50;               // distance points
  c.health -= c.speed * dt * c.healthDrain;    // fuel slowly runs out

  // after spawning, never let a "next at" fall behind the score (so a points jump can't spawn a pile at once)
  if (c.points >= c.nextMeteorAt) { spawnMeteorWave(); c.nextMeteorAt = Math.max(c.nextMeteorAt + c.meteorGap, c.points + c.meteorGap * .5); }
  if (c.points >= c.nextJewelAt) { spawnJewelTrail(); c.nextJewelAt = Math.max(c.nextJewelAt, c.points) + c.jewelGap * rand(.7, 1.3); }
  if (c.points >= c.nextBirdAt) { spawnBirds(); c.nextBirdAt = c.points + rand(300, 600); }
  while (c.points >= c.nextStageAt) stageUp();

  if (c.ammo < c.maxAmmo) {
    c.ammoTimer += dt;
    if (c.ammoTimer >= c.ammoRecharge) { c.ammo++; c.ammoTimer = 0; }
  } else c.ammoTimer = 0;

  if (c.combo > 0) {
    c.comboTimer -= dt;
    if (c.comboTimer <= 0) { c.combo = 0; hud.combo.classList.remove('show'); }
  }

  c.fireCooldown -= dt;
  if (input.fireHeld && c.fireCooldown <= 0) fire();

  if (c.health <= 0) crash();
}

/* ---------- plane movement ---------- */
function updatePlane(dt) {
  var p = aircraft.mesh.position, r = aircraft.mesh.rotation, c = controller;
  var side = game.cameraMode === 'side';

  if (game.state === 'intro') {
    p.set(0, PLANE_HOME_Y + Math.sin(game.time * .002) * 3, 0);
    r.x = Math.sin(game.time * .0012) * .15;
    r.z = Math.sin(game.time * .0017) * .05;
  } else if (game.state === 'playing') {
    var tx = side ? 0 : input.mx * PLANE_RANGE_X;
    var ty = PLANE_HOME_Y + input.my * PLANE_RANGE_Y;
    var tz = side ? -input.mx * 55 : 0;        // in side view left/right moves you forward/back
    tx += c.pushX; ty += c.pushY;
    c.pushX *= Math.pow(.92, dt / 16);
    c.pushY *= Math.pow(.92, dt / 16);

    var k = damp(.006, dt);
    p.x += (tx - p.x) * k;
    p.y += (ty - p.y) * k;
    p.z += (tz - p.z) * k;
    p.y = Math.max(p.y, MIN_PLANE_Y);

    // bank into turns, pitch when climbing, wobble after a hit
    c.wobble = Math.max(0, c.wobble - dt * .0015);
    var wob = Math.sin(game.time * .04) * c.wobble * .5;
    var roll = side ? 0 : clamp((tx - p.x) * .025, -1, 1);
    var pitch = clamp((ty - p.y) * .02, -.5, .5);
    var kr = damp(.01, dt);
    r.x += (roll + wob - r.x) * kr;
    r.z += (pitch - r.z) * kr;
  } else if (game.state === 'crashing') {
    c.fallSpeed += .00008 * dt;
    p.y -= c.fallSpeed * dt;
    r.x += .004 * dt;                          // spiral down
    r.z += (-.9 - r.z) * damp(.002, dt);       // nose down
    if (p.y < 6) {
      splash(tmpV.set(p.x, 4, p.z));
      aircraft.mesh.visible = false;
      game.state = 'over';
      controller.shake = .6;
      setTimeout(showGameOver, 900);
    }
  }
  aircraft.animate(game.time);
}


/* =====================================================================
 * 7. CAMERA, HUD AND THEMES
 * =================================================================== */

var camTarget = new THREE.Vector3(), lookTarget = new THREE.Vector3();
function updateCamera(dt) {
  var p = aircraft.mesh.position, fov;
  if (game.state === 'intro') {
    // slow orbit around the plane on the start screen
    var a = game.time * .00022;
    camTarget.set(Math.sin(a) * 75, 110 + Math.sin(a * 2) * 6, Math.cos(a) * 75);
    lookTarget.copy(p);
    fov = 50;
  } else if ((game.state === 'crashing' || game.state === 'over') && game.cameraMode === 'chase') {
    // pull back and watch the plane spiral into the sea
    camTarget.set(p.x * .4, 125, 150);
    lookTarget.set(p.x * .8, Math.max(p.y, 5), -60);
    fov = 60;
  } else if (game.cameraMode === 'side') {
    camTarget.set(340, 95 + Math.max(p.y, 20) * .25, -30);
    lookTarget.set(0, 85 + Math.max(p.y, 20) * .15, -30);
    fov = 50;
  } else {
    var py = Math.max(p.y, 25);
    camTarget.set(p.x * .55, py + 24, p.z + 112);
    lookTarget.set(p.x * .85, py - 6, p.z - 220);
    fov = 60;
  }
  game.camLerp = Math.min(.008, game.camLerp + dt * .000004);
  var k = damp(game.camLerp, dt);
  camera.position.lerp(camTarget, k);
  camLook.lerp(lookTarget, k);

  // camera shake after hits/explosions
  controller.shake = Math.max(0, controller.shake - dt * .002);
  var s = controller.shake * controller.shake * 4;
  camera.position.x += rand(-s, s);
  camera.position.y += rand(-s, s);

  camera.lookAt(camLook);
  if (game.cameraMode === 'chase' && game.state === 'playing') camera.rotateZ(-clamp(aircraft.mesh.rotation.x, -1, 1) * .15);

  if (Math.abs(camera.fov - fov) > .05) {
    camera.fov += (fov - camera.fov) * k;
    camera.updateProjectionMatrix();
  }
}

/* project a 3D point to screen pixels */
function toScreen(v) {
  tmpV2.copy(v).project(camera);
  return { x: (tmpV2.x + 1) / 2 * WIDTH, y: (1 - tmpV2.y) / 2 * HEIGHT, behind: tmpV2.z > 1 };
}

/* floating "+100" style text */
function popup(text, worldPos, cls) {
  var s = toScreen(worldPos);
  if (s.behind || s.x < 0 || s.x > WIDTH || s.y < 0 || s.y > HEIGHT) return;
  var d = document.createElement('div');
  d.className = 'pop ' + (cls || '');
  d.textContent = text;
  d.style.left = s.x + 'px';
  d.style.top = s.y + 'px';
  hud.popups.appendChild(d);
  setTimeout(function () { if (d.parentNode) d.parentNode.removeChild(d); }, 1000);
}

var bannerTimer = null;
function showBanner(title, sub) {
  hud.bannerTitle.textContent = title;
  hud.bannerSub.textContent = sub;
  hud.banner.classList.add('show');
  clearTimeout(bannerTimer);
  bannerTimer = setTimeout(function () { hud.banner.classList.remove('show'); }, 2400);
}

function buildAmmoPips() {
  hud.ammoPips.innerHTML = '';
  hud.pips = [];
  for (var i = 0; i < controller.maxAmmo; i++) {
    var b = document.createElement('b');
    hud.ammoPips.appendChild(b);
    hud.pips.push(b);
  }
  hud.lastAmmo = -1;
}

function updateHUD(dt) {
  var c = controller;
  var h = clamp(c.health, 0, 100);
  if (Math.abs(h - hud.lastHealth) > .1) {
    hud.healthFill.style.width = h + '%';
    hud.healthFill.className = h < 30 ? 'low' : (h < 55 ? 'mid' : '');
    hud.lastHealth = h;
  }
  var pts = Math.floor(c.points);
  if (pts !== hud.lastPoints) {
    hud.score.textContent = pts.toLocaleString();
    hud.lastPoints = pts;
    hud.best.textContent = Math.max(game.best, pts).toLocaleString();
  }
  if (c.ammo !== hud.lastAmmo) {
    for (var i = 0; i < hud.pips.length; i++) hud.pips[i].className = i < c.ammo ? '' : 'e';
    hud.lastAmmo = c.ammo;
  }
  var progress = clamp((c.points - (c.nextStageAt - c.stageLength)) / c.stageLength, 0, 1);
  hud.stageRing.style.strokeDashoffset = (119.4 * (1 - progress)).toFixed(1);

  // red flash when hit
  c.flash = Math.max(0, c.flash - .0025 * dt);
  hud.damage.style.opacity = c.flash.toFixed(2);

  // aiming circle sits 240 units in front of the plane
  if (game.state === 'playing' && game.cameraMode === 'chase') {
    var wc = worldCoords(aircraft.mesh.position, hud.aimCoords);
    placeOnWorld(tmpV, wc.x, wc.angle + 240 / (R + wc.alt), wc.alt);
    var s = toScreen(tmpV);
    hud.crosshair.style.left = s.x + 'px';
    hud.crosshair.style.top = s.y + 'px';
    hud.crosshair.classList.remove('hidden');
  } else hud.crosshair.classList.add('hidden');
}

/* ---------- themes (time of day) ---------- */
function mixTheme(A, B, t) {
  var T = { name: t < .5 ? A.name : B.name, sky: [], sea: [], sun: {} };
  var colourKeys = ['fog', 'foam', 'seaSpec', 'hemiSky', 'hemiGround', 'sunColor', 'amb', 'cloud', 'cloudEm'];
  var numberKeys = ['hemiI', 'sunI', 'ambI', 'stars'];
  var i, k;
  for (i = 0; i < colourKeys.length; i++) { k = colourKeys[i]; T[k] = mixHex(A[k], B[k], t); }
  for (i = 0; i < numberKeys.length; i++) { k = numberKeys[i]; T[k] = lerp(A[k], B[k], t); }
  for (i = 0; i < 5; i++) { T.sky.push(mixHex(A.sky[i], B.sky[i], t)); T.sea.push(mixHex(A.sea[i], B.sea[i], t)); }
  var sk = ['x', 'y', 'w', 'h', 'solid', 'haloA', 'haloAt'];
  for (i = 0; i < sk.length; i++) T.sun[sk[i]] = lerp(A.sun[sk[i]], B.sun[sk[i]], t);
  T.sun.core = mixHex(A.sun.core, B.sun.core, t);
  T.sun.halo = mixHex(A.sun.halo, B.sun.halo, t);
  return T;
}

function applyTheme(T) {
  var s = T.sun;
  document.body.style.background =
    'radial-gradient(ellipse ' + s.w.toFixed(1) + '% ' + s.h.toFixed(1) + '% at ' + s.x.toFixed(1) + '% ' + s.y.toFixed(1) + '%, ' +
      cssColor(s.core) + ' 0, ' + cssColor(s.core) + ' ' + s.solid.toFixed(1) + '%, ' +
      cssColor(s.halo, s.haloA.toFixed(2)) + ' ' + s.haloAt.toFixed(1) + '%, rgba(0,0,0,0) 100%), ' +
    'linear-gradient(' + cssColor(T.sky[0]) + ' 0%, ' + cssColor(T.sky[1]) + ' 28%, ' + cssColor(T.sky[2]) + ' 48%, ' +
      cssColor(T.sky[3]) + ' 62%, ' + cssColor(T.sky[4]) + ' 100%)';
  scene.fog.color.setHex(T.fog);
  hemiLight.color.setHex(T.hemiSky);
  hemiLight.groundColor.setHex(T.hemiGround);
  hemiLight.intensity = T.hemiI;
  sunLight.color.setHex(T.sunColor);
  sunLight.intensity = T.sunI;
  ambLight.color.setHex(T.amb);
  ambLight.intensity = T.ambI;
  ocean.setColours(T.sea, T.foam);
  ocean.material.specular.setHex(T.seaSpec);
  MAT.cloud.color.setHex(T.cloud);
  MAT.cloud.emissive.setHex(T.cloudEm);
  stars.material.opacity = T.stars;
  stars.visible = T.stars > .02;
}

function startThemeFade(to) {
  themeState.from = themeState.current;
  themeState.to = to;
  themeState.t = 0;
}
function updateTheme(dt) {
  if (themeState.t >= 1) return;
  themeState.t = Math.min(1, themeState.t + dt / 4000);   // 4 second fade
  themeState.current = mixTheme(themeState.from, themeState.to, smooth(themeState.t));
  applyTheme(themeState.current);
}


/* =====================================================================
 * 8. GAME FLOW + INPUT
 * =================================================================== */

function hideRunHud() {
  hud.hud.classList.add('hidden');
  hud.hints.classList.add('hidden');
  hud.fireBtn.classList.remove('active');
  hud.combo.classList.remove('show');
  hud.crosshair.classList.add('hidden');
}

/* start whichever mode was picked on the start screen */
function startMode(mode) {
  game.selectedMode = mode;
  try { localStorage.setItem('planeRunMode', mode); } catch (e) {}
  if (mode === 'dogfight') startDogfight(); else startGame();
}

function startDogfight() {
  hud.start.classList.add('hidden');
  hud.over.classList.add('hidden');
  hud.pause.classList.add('hidden');
  hideRunHud();
  game.mode = 'dogfight';
  game.state = 'playing';
  DF.start();
  clockPrev = performance.now();
  music(true);
}

function startGame() {
  if (game.mode === 'dogfight') DF.stop();
  game.mode = 'run';
  resetController();
  clearEntities();
  aircraft.mesh.visible = true;
  aircraft.mesh.position.set(0, PLANE_HOME_Y, 0);
  aircraft.mesh.rotation.set(0, Math.PI / 2, 0);
  input.mx = 0; input.my = 0;
  if (themeState.to !== THEMES[0]) startThemeFade(THEMES[0]);
  hud.stageNum.textContent = '1';
  hud.stageName.textContent = THEMES[0].name;
  hud.lastHealth = -1; hud.lastPoints = -1;
  buildAmmoPips();
  hud.combo.classList.remove('show');
  hud.start.classList.add('hidden');
  hud.over.classList.add('hidden');
  hud.pause.classList.add('hidden');
  hud.hud.classList.remove('hidden');
  hud.hints.classList.remove('hidden');
  hud.fireBtn.classList.add('active');
  if (game.state === 'intro') game.camLerp = .0015;   // slow swoop from the orbit view into the chase view
  game.state = 'playing';
  music(true);
}

/* back to the start screen (mode picker) */
function goToMenu() {
  if (game.mode === 'dogfight') DF.stop();
  game.mode = 'run';
  game.state = 'intro';
  game.cameraMode = 'chase';
  resetController();
  clearEntities();
  aircraft.mesh.visible = true;
  aircraft.mesh.position.set(0, PLANE_HOME_Y, 0);
  aircraft.mesh.rotation.set(0, Math.PI / 2, 0);
  if (themeState.to !== THEMES[0]) startThemeFade(THEMES[0]);
  hud.over.classList.add('hidden');
  hud.pause.classList.add('hidden');
  hideRunHud();
  refreshStartScreen();
  hud.start.classList.remove('hidden');
  clockPrev = performance.now();
}

function refreshStartScreen() {
  hud.startBest.textContent = game.best.toLocaleString();
  hud.startBestDF.textContent = (game.bestDF || 0).toLocaleString();
  hud.modeRun.classList.toggle('sel', game.selectedMode !== 'dogfight');
  hud.modeDF.classList.toggle('sel', game.selectedMode === 'dogfight');
}

/* shared game-over screen: title, "new best" badge and a list of [label, value] stats */
function showOverScreen(title, isBest, stats) {
  hud.overTitle.textContent = title;
  hud.newBest.classList.toggle('hidden', !isBest);
  var html = '';
  for (var i = 0; i < stats.length; i++) html += '<div><span class="lbl">' + stats[i][0] + '</span><b>' + stats[i][1] + '</b></div>';
  hud.overStats.innerHTML = html;
  hud.over.classList.remove('hidden');
  game.canRestart = false;
  setTimeout(function () { game.canRestart = true; }, 600);   // stops an accidental instant restart
}

function showGameOver() {
  var score = Math.floor(controller.points);
  var isBest = score > game.best;
  if (isBest) { game.best = score; saveBest(); }
  showOverScreen('Splashdown!', isBest, [['Score', score.toLocaleString()], ['Stage', controller.stage], ['Best', game.best.toLocaleString()]]);
}

function togglePause() {
  if (game.state === 'playing') {
    game.state = 'paused';
    hud.pause.classList.remove('hidden');
    if (game.mode === 'dogfight') DF.pause();
    music(false);
  } else if (game.state === 'paused') {
    game.state = 'playing';
    hud.pause.classList.add('hidden');
    clockPrev = performance.now();
    if (game.mode === 'dogfight') DF.resume();
    music(true);
  }
}

function toggleMute() {
  game.muted = !game.muted;
  saveMuted();
  document.getElementById('backAudio').muted = game.muted;
  hud.soundState.textContent = game.muted ? 'sound off' : 'sound on';
}

function toggleCamera() {
  game.cameraMode = game.cameraMode === 'chase' ? 'side' : 'chase';
}

/* the one "action" for click / Space / tap: start, restart or unpause */
function primaryAction() {
  if (game.state === 'intro') startMode(game.selectedMode || 'run');
  else if (game.state === 'over') { if (game.canRestart) startMode(game.mode); }
  else if (game.state === 'paused') togglePause();
}

/* clicks on real buttons / mode cards are handled by their own click handlers */
function isUiTarget(e) {
  return e.target && e.target.closest && e.target.closest('button, .modeCard, .dfStick');
}

/* ---------- mouse ---------- */
function onMouseMove(e) {
  if (game.mode === 'dogfight') { DF.onMouseMove(e); return; }
  input.mx = clamp((e.clientX / WIDTH) * 2 - 1, -1, 1);
  input.my = clamp(-(e.clientY / HEIGHT) * 2 + 1.1, -1, 1);
}
function onMouseDown(e) {
  if (isUiTarget(e)) return;
  if (game.mode === 'dogfight' && game.state === 'playing') { DF.onMouseDown(e); return; }
  if (e.button !== 0) return;
  if (game.state === 'playing') { input.fireHeld = true; if (controller.fireCooldown <= 0) fire(); }
  else primaryAction();
}
function onMouseUp(e) {
  input.fireHeld = false;
  if (game.mode === 'dogfight') DF.onMouseUp(e);
}

/* ---------- keyboard ---------- */
var STEER_KEYS = { ArrowLeft: 1, ArrowRight: 1, ArrowUp: 1, ArrowDown: 1, a: 1, d: 1, w: 1, s: 1, A: 1, D: 1, W: 1, S: 1 };
function onKeyDown(e) {
  var k = e.key;
  if (k === ' ' || STEER_KEYS[k]) e.preventDefault();   // stop the page scrolling
  if (k === 'p' || k === 'P' || k === 'Escape') {
    // pressing Esc also releases the mouse in Dogfight, which already paused the game
    if (k === 'Escape' && performance.now() - (game.lockLostAt || 0) < 400) return;
    if (k === 'Escape' && game.state === 'over') { goToMenu(); return; }
    togglePause();
    return;
  }
  if (k === 'm' || k === 'M') { toggleMute(); return; }
  if (game.state === 'intro') {
    if (k === '1') startMode('run');
    else if (k === '2') startMode('dogfight');
    else if (k === 'ArrowLeft' || k === 'ArrowRight') { game.selectedMode = game.selectedMode === 'dogfight' ? 'run' : 'dogfight'; refreshStartScreen(); }
    else if ((k === ' ' || k === 'Enter') && !e.repeat) primaryAction();
    return;
  }
  if (game.mode === 'dogfight') {
    if ((k === ' ' || k === 'Enter') && game.state !== 'playing') { if (!e.repeat) primaryAction(); return; }
    DF.onKeyDown(e);
    return;
  }
  input.keys[k] = true;
  if ((k === 'c' || k === 'C') && game.state !== 'intro') { toggleCamera(); return; }
  if (k === ' ' || k === 'x' || k === 'X' || k === 'Enter') {
    if (game.state === 'playing') { if (k !== 'Enter') input.fireHeld = true; }
    else if (!e.repeat) primaryAction();
  }
}
function onKeyUp(e) {
  input.keys[e.key] = false;
  if (game.mode === 'dogfight') DF.onKeyUp(e);
  if (e.key === ' ' || e.key === 'x' || e.key === 'X') input.fireHeld = false;
}
function keyboardSteer(dt) {
  var K = input.keys, rate = .0025 * dt;
  if (K.ArrowLeft || K.a || K.A) input.mx -= rate;
  if (K.ArrowRight || K.d || K.D) input.mx += rate;
  if (K.ArrowUp || K.w || K.W) input.my += rate;
  if (K.ArrowDown || K.s || K.S) input.my -= rate;
  input.mx = clamp(input.mx, -1, 1);
  input.my = clamp(input.my, -1, 1);
}

/* ---------- touch: drag anywhere to steer, FIRE button to shoot ---------- */
function onTouchStart(e) {
  document.body.classList.add('touch');
  if (e.target === hud.fireBtn || isUiTarget(e)) return;
  e.preventDefault();
  if (game.state !== 'playing') { primaryAction(); return; }
  if (game.mode === 'dogfight') return;      // dogfight uses its own stick and buttons
  var t = e.changedTouches[0];
  input.touchId = t.identifier;
  input.touchStart = { x: t.clientX, y: t.clientY, mx: input.mx, my: input.my };
}
function onTouchMove(e) {
  e.preventDefault();
  for (var i = 0; i < e.changedTouches.length; i++) {
    var t = e.changedTouches[i];
    if (t.identifier !== input.touchId || !input.touchStart) continue;
    input.mx = clamp(input.touchStart.mx + (t.clientX - input.touchStart.x) / WIDTH * 2.4, -1, 1);
    input.my = clamp(input.touchStart.my - (t.clientY - input.touchStart.y) / HEIGHT * 2.4, -1, 1);
  }
}
function onTouchEnd(e) {
  for (var i = 0; i < e.changedTouches.length; i++) {
    if (e.changedTouches[i].identifier === input.touchId) { input.touchId = null; input.touchStart = null; }
  }
}

/* ---------- window ---------- */
function onResize() {
  // the old version never updated WIDTH/HEIGHT, so resizing stretched the game
  WIDTH = window.innerWidth;
  HEIGHT = window.innerHeight;
  renderer.setSize(WIDTH, HEIGHT);
  camera.aspect = WIDTH / HEIGHT;
  camera.updateProjectionMatrix();
  DF.resize();
}

function setupInput() {
  document.addEventListener('mousemove', onMouseMove, false);
  document.addEventListener('mousedown', onMouseDown, false);
  document.addEventListener('mouseup', onMouseUp, false);
  document.addEventListener('keydown', onKeyDown, false);
  document.addEventListener('keyup', onKeyUp, false);
  document.addEventListener('touchstart', onTouchStart, { passive: false });
  document.addEventListener('touchmove', onTouchMove, { passive: false });
  document.addEventListener('touchend', onTouchEnd, false);
  document.addEventListener('touchcancel', onTouchEnd, false);
  hud.fireBtn.addEventListener('touchstart', function (e) {
    e.preventDefault();
    if (game.state === 'playing') { input.fireHeld = true; if (controller.fireCooldown <= 0) fire(); }
  }, { passive: false });
  hud.fireBtn.addEventListener('touchend', function () { input.fireHeld = false; }, false);
  window.addEventListener('resize', onResize, false);
  // pause automatically if you switch tabs
  document.addEventListener('visibilitychange', function () { if (document.hidden && game.state === 'playing') togglePause(); });
  window.addEventListener('contextmenu', function (e) { if (game.state === 'playing' || game.mode === 'dogfight') e.preventDefault(); });
  document.addEventListener('wheel', function (e) { if (game.mode === 'dogfight') DF.onWheel(e); }, { passive: true });
  // Dogfight captures the mouse; if the browser releases it (Esc), pause the game
  document.addEventListener('pointerlockchange', function () {
    var locked = DF.isLocked();
    if (!locked && game.hadLock) {
      game.lockLostAt = performance.now();
      if (game.mode === 'dogfight' && game.state === 'playing') togglePause();
    }
    game.hadLock = locked;
  });
  // buttons and mode cards
  hud.modeRun.addEventListener('click', function () { startMode('run'); });
  hud.modeDF.addEventListener('click', function () { startMode('dogfight'); });
  document.getElementById('btnAgain').addEventListener('click', function () { game.canRestart = true; primaryAction(); });
  document.getElementById('btnMenu').addEventListener('click', goToMenu);
  document.getElementById('btnResume').addEventListener('click', function () { if (game.state === 'paused') togglePause(); });
  document.getElementById('btnPauseMenu').addEventListener('click', goToMenu);
}

function grabHud() {
  var $ = function (id) { return document.getElementById(id); };
  hud = {
    hud: $('hud'), healthFill: $('healthFill'), ammoPanel: $('ammoPanel'), ammoPips: $('ammoPips'),
    score: $('scoreValue'), best: $('bestValue'), stageRing: $('stageRing'), stageNum: $('stageNum'), stageName: $('stageName'),
    combo: $('combo'), popups: $('popups'), crosshair: $('crosshair'), damage: $('damageFlash'),
    banner: $('banner'), bannerTitle: $('bannerTitle'), bannerSub: $('bannerSub'),
    hints: $('hints'), soundState: $('soundState'), fireBtn: $('fireBtn'),
    start: $('startScreen'), startBest: $('startBest'), startBestDF: $('startBestDF'), modeRun: $('modeRun'), modeDF: $('modeDF'),
    over: $('gameOverScreen'), pause: $('pauseScreen'), overTitle: $('overTitle'), overStats: $('overStats'), newBest: $('newBest'),
    lastHealth: -1, lastPoints: -1, lastAmmo: -1, pips: [], aimCoords: {}
  };
}


/* =====================================================================
 * 9. MAIN LOOP AND START-UP
 * =================================================================== */

function update(dt) {
  game.time += dt;
  var c = controller;

  // world speed
  if (game.state === 'playing') {
    c.baseSpeed += (c.targetBaseSpeed - c.baseSpeed) * damp(.002, dt);
    c.speed += (c.baseSpeed * 1.4 - c.speed) * damp(.003, dt);
  } else if (game.state === 'intro') {
    c.speed = .00018;
  } else {
    c.speed *= Math.pow(.99, dt / 16);     // slow down after a crash
  }

  if (game.state === 'playing') { keyboardSteer(dt); updateGameplay(dt); }

  updatePlane(dt);
  ocean.update(dt);
  sky.update(dt);
  islands.update();
  updateBirds(dt);
  updateMeteors(dt);
  updateJewels(dt);
  updateBullets(dt);
  emitTrails(dt);
  updateParticles(dt);
  updateCamera(dt);
  speedLines.update(dt);
  updateTheme(dt);
  updateHUD(dt);
}

function loop(now) {
  requestAnimationFrame(loop);
  var dt = Math.min(50, Math.max(0, now - clockPrev));   // cap dt so a slow frame doesn't teleport things
  clockPrev = now;
  if (game.mode === 'dogfight') {
    if (game.state !== 'paused') DF.update(dt);
    DF.render();
    return;
  }
  if (game.state !== 'paused') update(dt);
  renderer.render(scene, camera);
}

function init() {
  // phones/tablets: show the FIRE button and "tap" prompts straight away
  if (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) document.body.classList.add('touch');
  grabHud();
  loadBest();
  loadSounds();
  resetController();
  setupShared();
  setupScene();
  setupLights();

  createAircraft();
  ocean = new Ocean();
  scene.add(ocean.mesh);
  sky = new Sky();
  scene.add(sky.mesh);
  islands = new Islands();
  scene.add(islands.mesh);
  stars = makeStars();
  scene.add(stars);
  speedLines = new SpeedLines();
  camera.add(speedLines.group);

  themeState.current = themeState.to = THEMES[0];
  applyTheme(THEMES[0]);

  buildAmmoPips();
  try {
    game.bestDF = parseInt(localStorage.getItem('planeRunBestDF') || '0', 10) || 0;
    game.selectedMode = localStorage.getItem('planeRunMode') === 'dogfight' ? 'dogfight' : 'run';
  } catch (e) {}
  refreshStartScreen();
  hud.best.textContent = game.best.toLocaleString();
  hud.soundState.textContent = game.muted ? 'sound off' : 'sound on';
  setupInput();

  camera.position.set(75, 110, 75);
  camLook.copy(aircraft.mesh.position);
  clockPrev = performance.now();
  requestAnimationFrame(loop);
}

window.addEventListener('load', init, false);
