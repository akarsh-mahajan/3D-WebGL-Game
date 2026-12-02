/* *********************************************************************
 *  THE PLANE RUN  -  DOGFIGHT MODE
 *
 *  Free flight over an endless ocean. Enemy planes attack in waves from
 *  every direction. Uses "mouse aim": the mouse moves the aim circle
 *  (where you WANT to fly) and the plane steers itself towards it.
 *
 *  Uses helpers from game.js (clamp, lerp, rand, flatMat, glowTexture,
 *  makeGlow, makeIsland, makeStars, THEMES, mixTheme, playSound, hud ...).
 *
 *  Sections:
 *    1. Settings
 *    2. Small helpers (maths, synth sounds)
 *    3. World (sky dome, ocean, clouds, islands)
 *    4. Planes + flight model (shared by player and enemies)
 *    5. Player
 *    6. Enemies + AI
 *    7. Weapons (guns, missiles, lock-on) and pickups
 *    8. Particles
 *    9. Waves, scoring, crash
 *   10. HUD (radar, markers, panels)
 *   11. Input
 *   12. Start / update / render
 * ******************************************************************* */

var DF = (function () {

  /* =====================================================================
   * 1. SETTINGS
   * =================================================================== */
  var S = {
    mouseSens: .0024,         // radians of aim per pixel of mouse movement
    playerMinSpeed: 70, playerMaxSpeed: 150, playerStartSpeed: 105,
    playerRates: { pitch: 1.9, yaw: .7, roll: 3.4 },
    gunRate: 12,              // bullets per second
    gunSpeed: 720,            // units per second (added to plane speed)
    gunDamage: 6,
    gunHeatPerShot: .034,     // about 2.5 s of continuous fire to overheat
    gunCoolPerSec: .4,
    missileMax: 4, missileDamage: 120, missileSpeed: 430, missileTurn: 2.8,
    lockTime: .7, lockRange: 1100, lockAngle: .16,
    ceiling: 1300, worldRadius: 1800,
    enemyTypes: {
      scout:   { name: 'SCOUT',   hp: 30,  speed: 118, rates: { pitch: 1.6, yaw: .6, roll: 3.0 }, radius: 16, scale: .25, points: 150,
                 gun: { dmg: 2, cd: .09, burst: 5, rest: 1.6, spread: .045, range: 520 },
                 colours: { body: 0x3a3f4a, bodyDark: 0x23262e, cream: 0xe0b040, red: 0x2b2b2b, glass: 0xffd27a, prop: 0x222222 } },
      fighter: { name: 'FIGHTER', hp: 60,  speed: 108, rates: { pitch: 1.4, yaw: .55, roll: 2.6 }, radius: 16, scale: .25, points: 250,
                 gun: { dmg: 3, cd: .08, burst: 7, rest: 1.3, spread: .035, range: 600 },
                 colours: { body: 0x2d2d34, bodyDark: 0x1a1a1f, cream: 0xa3201c, red: 0xffc93c, glass: 0xff9a7a, prop: 0x222222 } },
      bomber:  { name: 'BOMBER',  hp: 180, speed: 72,  rates: { pitch: .6, yaw: .3, roll: 1.2 }, radius: 27, scale: .42, points: 400,
                 gun: { dmg: 3, cd: .16, burst: 4, rest: 1.0, spread: .06, range: 380, turret: true },
                 colours: { body: 0x4b5a3a, bodyDark: 0x2e3824, cream: 0x6b7a4a, red: 0xd9d9c0, glass: 0xbfe0a0, prop: 0x222222 } },
      ace:     { name: 'ACE',     hp: 150, speed: 128, rates: { pitch: 1.9, yaw: .7, roll: 3.6 }, radius: 17, scale: .27, points: 1000,
                 gun: { dmg: 4, cd: .07, burst: 8, rest: 1.0, spread: .025, range: 650 }, missiles: true,
                 colours: { body: 0x111114, bodyDark: 0x050506, cream: 0x1c1c1f, red: 0xffb020, glass: 0xffb020, prop: 0x111111 } }
    }
  };

  /* sun / moon position for each theme in THEMES (same order) */
  var SUNS = [
    { az: .7, el: .55, size: 600 },
    { az: -.45, el: .07, size: 1300 },
    { az: .9, el: .6, size: 300 },
    { az: -1.2, el: .05, size: 1000 }
  ];

  var D = {};          // everything for the current dogfight lives in here
  var built = false;
  var V = THREE.Vector3;
  var t1 = new V(), t2 = new V(), t3 = new V(), t4 = new V();
  var UP = new V(0, 1, 0);

  /* =====================================================================
   * 2. SMALL HELPERS
   * =================================================================== */
  function forwardOf(q, out) { return (out || new V()).set(0, 0, -1).applyQuaternion(q); }
  function rightOf(q, out) { return (out || new V()).set(1, 0, 0).applyQuaternion(q); }
  function upOf(q, out) { return (out || new V()).set(0, 1, 0).applyQuaternion(q); }
  function dirFromAngles(yaw, pitch, out) {
    return (out || new V()).set(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
  }
  /* distance from point c to the line segment a-b (for fast bullets) */
  function segDist(a, b, c) {
    t1.subVectors(b, a); t2.subVectors(c, a);
    var len2 = t1.lengthSq();
    var t = len2 > 0 ? clamp(t2.dot(t1) / len2, 0, 1) : 0;
    t3.copy(a).addScaledVector(t1, t);
    return t3.distanceTo(c);
  }
  function hash2(x, z) { var h = Math.sin(x * 127.1 + z * 311.7) * 43758.5453; return h - Math.floor(h); }

  /* tiny synth so we don't need new sound files (lock beep, missile, warning) */
  var AC = null;
  function audio() {
    if (!AC) { try { AC = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { AC = false; } }
    if (AC && AC.state === 'suspended') AC.resume();
    return AC;
  }
  function beep(freq, dur, vol, type) {
    if (game.muted) return;
    var a = audio(); if (!a) return;
    var o = a.createOscillator(), g = a.createGain();
    o.type = type || 'square'; o.frequency.value = freq;
    g.gain.setValueAtTime(vol, a.currentTime);
    g.gain.exponentialRampToValueAtTime(.0001, a.currentTime + dur);
    o.connect(g); g.connect(a.destination);
    o.start(); o.stop(a.currentTime + dur + .02);
  }
  function whoosh(dur, vol) {
    if (game.muted) return;
    var a = audio(); if (!a) return;
    var n = Math.floor(a.sampleRate * dur), buf = a.createBuffer(1, n, a.sampleRate), d = buf.getChannelData(0);
    for (var i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
    var src = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
    src.buffer = buf; f.type = 'bandpass'; f.frequency.setValueAtTime(300, a.currentTime);
    f.frequency.exponentialRampToValueAtTime(2500, a.currentTime + dur);
    g.gain.value = vol;
    src.connect(f); f.connect(g); g.connect(a.destination); src.start();
  }

  /* =====================================================================
   * 3. WORLD
   * =================================================================== */
  function buildWorld() {
    D.scene = new THREE.Scene();
    D.scene.fog = new THREE.Fog(0xf9c99a, 450, 2700);
    D.camera = new THREE.PerspectiveCamera(65, WIDTH / HEIGHT, 1, 6000);
    D.scene.add(D.camera);

    D.hemi = new THREE.HemisphereLight(0xffffff, 0x2a5560, .9);
    D.amb = new THREE.AmbientLight(0x8899bb, .3);
    D.sun = new THREE.DirectionalLight(0xffffff, .9);
    var back = new THREE.DirectionalLight(0xffffff, .3); back.position.set(-.3, .5, 1);
    D.scene.add(D.hemi, D.amb, D.sun, back);

    // sky dome (we can look up and down now, so the sky is part of the 3D scene)
    var g = new THREE.SphereGeometry(4000, 32, 18);
    for (var i = 0; i < g.faces.length; i++) {
      var f = g.faces[i];
      f.vertexColors = [new THREE.Color(), new THREE.Color(), new THREE.Color()];
    }
    D.dome = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: THREE.VertexColors, side: THREE.BackSide, fog: false, depthWrite: false }));
    D.scene.add(D.dome);
    D.sunSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture('rgba(255,255,240,1)', 'rgba(255,220,160,.6)'), transparent: true, fog: false, depthWrite: false }));
    D.scene.add(D.sunSprite);
    D.stars = makeStars();
    D.scene.add(D.stars);

    // ocean: a big grid that follows the player; wave heights come from world position so it looks endless
    D.oceanCell = 75;
    var og = new THREE.PlaneGeometry(6000, 6000, 80, 80);
    og.applyMatrix(new THREE.Matrix4().makeRotationX(-Math.PI / 2));
    for (var fi = 0; fi < og.faces.length; fi++) og.faces[fi].color = new THREE.Color();
    D.oceanBase = og.vertices.map(function (v) { return { x: v.x, z: v.z }; });
    D.oceanMat = flatMat(0xffffff, { vertexColors: THREE.FaceColors, shininess: 30, specular: 0x6a5040 });
    D.ocean = new THREE.Mesh(og, D.oceanMat);
    D.scene.add(D.ocean);
    D.seaPalette = [0, 1, 2, 3, 4].map(function () { return new THREE.Color(); });
    D.foam = new THREE.Color();
    D.oceanFrame = 0;

    // clouds at many heights, wrapped around the player
    D.cloudMat = flatMat(0xffffff, { transparent: true, opacity: .93, emissive: 0x2a3440 });
    var puff = new THREE.IcosahedronGeometry(14, 1);
    D.clouds = [];
    for (var c = 0; c < 44; c++) {
      var cl = new THREE.Object3D(), n = 4 + Math.floor(Math.random() * 4);
      for (var p = 0; p < n; p++) {
        var m = new THREE.Mesh(puff, D.cloudMat);
        var s = rand(.7, 1.4);
        m.scale.set(s * 1.3, s, s);
        m.position.set(p * 15 - n * 7.5, rand(0, 9), rand(-8, 8));
        cl.add(m);
      }
      var sc = rand(2.5, 6.5);
      cl.scale.set(sc, sc * rand(.7, 1), sc);
      cl.userData.r = n * 8 * sc;   // rough size, used to detect flying through it
      cl.position.set(rand(-1800, 1800), rand(140, 1000), rand(-1800, 1800));
      cl.rotation.y = rand(0, 6);
      D.clouds.push(cl);
      D.scene.add(cl);
    }

    // islands
    D.islands = [];
    for (var k = 0; k < 16; k++) {
      var is = makeIsland();
      var isc = rand(2.5, 6);
      is.scale.set(isc, isc, isc);
      is.position.set(rand(-3000, 3000), 4, rand(-3000, 3000));
      D.islands.push(is);
      D.scene.add(is);
    }

    D.themeState = { from: THEMES[0], to: THEMES[0], t: 1, current: THEMES[0], fromSun: SUNS[0], toSun: SUNS[0] };
  }

  function updateOcean(dt) {
    var px = D.player.pos.x, pz = D.player.pos.z, cell = D.oceanCell;
    var ox = Math.round(px / cell) * cell, oz = Math.round(pz / cell) * cell;
    D.ocean.position.set(ox, 0, oz);
    var geo = D.ocean.geometry, verts = geo.vertices, base = D.oceanBase, t = D.time;
    for (var i = 0; i < verts.length; i++) {
      var wx = base[i].x + ox, wz = base[i].z + oz;
      verts[i].y = Math.sin(wx * .013 + t * .9) * 5 + Math.sin(wz * .017 + t * 1.1) * 4 +
                   Math.sin((wx + wz) * .031 + t * 1.7) * 2.5 + hash2(wx / cell, wz / cell) * 7;
    }
    geo.verticesNeedUpdate = true;
    if ((D.oceanFrame++ % 3) === 0) {
      var faces = geo.faces;
      for (var f = 0; f < faces.length; f++) {
        var fc = faces[f];
        var h = (verts[fc.a].y + verts[fc.b].y + verts[fc.c].y) / 3;
        if (h > 14) fc.color.copy(D.foam);
        else {
          var vx = base[fc.a].x + ox, vz = base[fc.a].z + oz;
          fc.color.copy(D.seaPalette[Math.floor(hash2(vx / cell + f % 2 * 7.3, vz / cell) * 5)]);
        }
      }
      geo.colorsNeedUpdate = true;
    }
  }

  /* keep clouds and islands around the player so the world never ends */
  function wrapAround(obj, range) {
    var p = D.player.pos, o = obj.position;
    if (o.x - p.x > range) o.x -= range * 2; else if (p.x - o.x > range) o.x += range * 2;
    if (o.z - p.z > range) o.z -= range * 2; else if (p.z - o.z > range) o.z += range * 2;
  }
  function updateScenery() {
    for (var i = 0; i < D.clouds.length; i++) wrapAround(D.clouds[i], 1800);
    for (var k = 0; k < D.islands.length; k++) wrapAround(D.islands[k], 3000);
    D.dome.position.copy(D.camera.position);
    D.stars.position.copy(D.camera.position);
    var s = D.sunNow;
    D.sunSprite.position.copy(D.camera.position).add(dirFromAngles(s.az, s.el, t1).multiplyScalar(3500));
  }

  /* ---------- themes: same 4 times of day as Meteor Run, one per wave ---------- */
  function domeColours(T) {
    var g = D.dome.geometry, stops = [
      { y: .75, c: new THREE.Color(T.sky[0]) }, { y: .35, c: new THREE.Color(T.sky[1]) },
      { y: .14, c: new THREE.Color(T.sky[2]) }, { y: .03, c: new THREE.Color(T.sky[3]) },
      { y: -.05, c: new THREE.Color(T.fog) }, { y: -1, c: new THREE.Color(T.fog) }];
    var tmp = new THREE.Color();
    for (var i = 0; i < g.faces.length; i++) {
      var f = g.faces[i], ids = [f.a, f.b, f.c];
      for (var j = 0; j < 3; j++) {
        var y = g.vertices[ids[j]].y / 4000;
        for (var s = 0; s < stops.length - 1; s++) {
          if (y >= stops[s + 1].y) {
            var k = clamp((y - stops[s + 1].y) / (stops[s].y - stops[s + 1].y), 0, 1);
            tmp.copy(stops[s + 1].c).lerp(stops[s].c, k);
            break;
          }
        }
        f.vertexColors[j].copy(tmp);
      }
    }
    g.colorsNeedUpdate = true;
  }
  function applyDFTheme(T, sun) {
    domeColours(T);
    D.scene.fog.color.setHex(T.fog);
    D.hemi.color.setHex(T.hemiSky); D.hemi.groundColor.setHex(T.hemiGround); D.hemi.intensity = T.hemiI;
    D.sun.color.setHex(T.sunColor); D.sun.intensity = T.sunI;
    D.sun.position.copy(dirFromAngles(sun.az, Math.max(sun.el, .15), t1));
    D.amb.color.setHex(T.amb); D.amb.intensity = T.ambI;
    for (var i = 0; i < 5; i++) D.seaPalette[i].setHex(T.sea[i]);
    D.foam.setHex(T.foam);
    D.oceanMat.specular.setHex(T.seaSpec);
    D.cloudMat.color.setHex(T.cloud); D.cloudMat.emissive.setHex(T.cloudEm);
    D.stars.material.opacity = T.stars; D.stars.visible = T.stars > .02;
    D.sunSprite.material.color.setHex(T.sun.halo);
    D.sunSprite.scale.set(sun.size, sun.size, 1);
    D.sunNow = sun;
  }
  function fadeToTheme(i) {
    var ts = D.themeState;
    ts.from = ts.current; ts.fromSun = D.sunNow || SUNS[0];
    ts.to = THEMES[i % THEMES.length]; ts.toSun = SUNS[i % SUNS.length]; ts.t = 0;
  }
  function updateDFTheme(dt) {
    var ts = D.themeState;
    if (ts.t >= 1) return;
    ts.t = Math.min(1, ts.t + dt / 4);
    var k = smooth(ts.t);
    ts.current = mixTheme(ts.from, ts.to, k);
    var a = ts.fromSun, b = ts.toSun;
    applyDFTheme(ts.current, { az: lerp(a.az, b.az, k), el: lerp(a.el, b.el, k), size: lerp(a.size, b.size, k) });
  }

  /* =====================================================================
   * 4. PLANES + FLIGHT MODEL
   * =================================================================== */
  function makePlaneMesh(colours, scale) {
    var save = {}, k;
    if (colours) { for (k in PlaneColours) save[k] = PlaneColours[k]; for (k in colours) PlaneColours[k] = colours[k]; }
    var model = new FancyAircraft();
    if (colours) for (k in save) PlaneColours[k] = save[k];
    model.mesh.scale.set(scale, scale, scale);
    model.mesh.rotation.y = Math.PI / 2;      // model's nose is +X; our planes fly towards -Z
    var holder = new THREE.Object3D();
    holder.add(model.mesh);
    return { holder: holder, model: model };
  }

  /* Turn a plane towards a direction. Same idea for the player and the AI:
     roll so the target is "above" you, then pull up towards it. */
  function steer(pl, dir, dt, rates, extraRoll) {
    var qi = pl.q.clone().inverse();
    var local = t1.copy(dir).applyQuaternion(qi);
    if (local.z > 0) {   // target is behind us: turn as hard as we can
      var len = Math.sqrt(local.x * local.x + local.y * local.y);
      if (len < .05) { local.x = 0; local.y = 1; } else { local.x /= len; local.y /= len; }
    }
    var angleOff = Math.acos(clamp(-local.z, -1, 1));
    var eff = clamp(pl.speed / 100, .55, 1.15);
    var pitchIn = clamp(local.y * 2.2, -1, 1);
    var yawIn = clamp(local.x * 2.2, -1, 1);
    var right = rightOf(pl.q, t2), up = upOf(pl.q, t4);
    var bank = Math.atan2(right.y, up.y);                 // 0 = wings level, +/-PI = upside down
    var levelRoll = clamp(bank * 1.3, -1, 1);            // >0: right wing is up, roll right to level
    var aggressive = clamp(local.x * 3, -1, 1);
    var rollIn = lerp(levelRoll, aggressive, clamp(angleOff / .25, 0, 1)) + (extraRoll || 0);
    rollIn = clamp(rollIn, -1.3, 1.3);
    var qx = new THREE.Quaternion().setFromAxisAngle(new V(1, 0, 0), pitchIn * rates.pitch * eff * dt);
    var qy = new THREE.Quaternion().setFromAxisAngle(UP, -yawIn * rates.yaw * eff * dt);
    var qz = new THREE.Quaternion().setFromAxisAngle(new V(0, 0, 1), -rollIn * rates.roll * dt);
    pl.q.multiply(qx).multiply(qy).multiply(qz).normalize();
    return angleOff;
  }

  /* speed: throttle, plus diving speeds you up and climbing slows you down */
  function flyForward(pl, dt, target, min, max) {
    var fwd = forwardOf(pl.q, t2);
    pl.speed += (target - pl.speed) * Math.min(1, dt * .7) - fwd.y * 45 * dt;
    pl.speed = clamp(pl.speed, min, max);
    pl.vel.copy(fwd).multiplyScalar(pl.speed);
    pl.pos.addScaledVector(pl.vel, dt);
  }

  /* =====================================================================
   * 5. PLAYER
   * =================================================================== */
  function makePlayer() {
    var m = makePlaneMesh(null, .25);
    D.scene.add(m.holder);
    D.player = {
      holder: m.holder, model: m.model,
      pos: new V(0, 380, 0), vel: new V(), q: new THREE.Quaternion(), speed: S.playerStartSpeed,
      throttle: .6, health: 100, alive: true, radius: 12,
      roll: 0, rollDir: 0, rollCooldown: 0
    };
  }
  function resetPlayer() {
    var p = D.player;
    p.pos.set(0, 380, 0); p.q.set(0, 0, 0, 1); p.speed = S.playerStartSpeed; p.throttle = .6;
    p.health = 100; p.alive = true; p.roll = 0; p.rollCooldown = 0; p.fallSpeed = 0;
    p.holder.visible = true;
    D.aimYaw = 0; D.aimPitch = 0; D.lookYaw = 0; D.lookPitch = 0;
  }

  function updatePlayer(dt) {
    var p = D.player, keys = D.keys;
    if (!p.alive) return updatePlayerFalling(dt);

    // throttle (W/S)
    if (keys.w) p.throttle = Math.min(1, p.throttle + dt * .6);
    if (keys.s) p.throttle = Math.max(0, p.throttle - dt * .6);

    // stay under the ceiling
    if (p.pos.y > S.ceiling && D.aimPitch > -.2) D.aimPitch = Math.max(-.2, D.aimPitch - dt * 1.5);

    var aim = dirFromAngles(D.aimYaw, D.aimPitch, t3);
    var extraRoll = (keys.d ? 1 : 0) - (keys.a ? 1 : 0);

    if (p.roll > 0) {
      // barrel roll: a full spin plus a quick sideways hop (dodges bullets and missiles)
      var step = Math.PI * 2 * dt / .55;
      p.q.multiply(new THREE.Quaternion().setFromAxisAngle(new V(0, 0, 1), -p.rollDir * step));
      p.pos.addScaledVector(rightOf(p.q, t2).setY(0).normalize(), p.rollDir * 70 * dt);
      p.roll -= dt;
      if (p.roll <= 0) p.roll = 0;
    } else {
      steer(p, aim, dt, S.playerRates, extraRoll);
    }
    p.rollCooldown -= dt;
    flyForward(p, dt, lerp(S.playerMinSpeed, S.playerMaxSpeed, p.throttle), 55, 185);

    if (p.pos.y < 7) { hitSea(); return; }
  }

  function barrelRoll(dir) {
    var p = D.player;
    if (!p.alive || p.roll > 0 || p.rollCooldown > 0) return;
    p.roll = .55; p.rollDir = dir; p.rollCooldown = 1.3;
    whoosh(.4, .25);
  }

  function updatePlayerFalling(dt) {
    var p = D.player;
    if (!p.holder.visible) return;
    p.fallSpeed += 60 * dt;
    p.q.multiply(new THREE.Quaternion().setFromAxisAngle(new V(0, 0, 1), 3 * dt));
    p.pos.addScaledVector(forwardOf(p.q, t2), p.speed * .7 * dt);
    p.pos.y -= p.fallSpeed * dt;
    smoke(p.pos, true);
    if (p.pos.y < 6) {
      splashAt(p.pos);
      p.holder.visible = false;
      endGame('Shot down!');
    }
  }

  function hurtPlayer(dmg) {
    var p = D.player;
    if (!p.alive || game.state !== 'playing') return;
    p.health -= dmg;
    D.flash = Math.min(1, D.flash + .35);
    D.shake = Math.min(1, D.shake + .3);
    if (p.health <= 0) {
      p.health = 0; p.alive = false; p.fallSpeed = 10;
      explodeAt(p.pos, [0x22307a, 0xf4ead5, 0xe8453c], 20, 90, false);
      playSound('gameOver', .9);
      game.state = 'crashing';
    }
  }
  function hitSea() {
    var p = D.player;
    splashAt(p.pos);
    p.alive = false; p.holder.visible = false; p.health = 0;
    playSound('gameOver', .9);
    endGame('Splashdown!');
  }

  /* =====================================================================
   * 6. ENEMIES + AI
   * =================================================================== */
  function spawnEnemy(type) {
    var T = S.enemyTypes[type];
    var m = makePlaneMesh(T.colours, T.scale);
    D.scene.add(m.holder);
    var p = D.player.pos;
    var ang = rand(0, Math.PI * 2), dist = rand(900, 1300);
    var e = {
      type: type, T: T, holder: m.holder, model: m.model,
      pos: new V(p.x + Math.cos(ang) * dist, clamp(p.y + rand(-250, 300), 180, 1100), p.z + Math.sin(ang) * dist),
      vel: new V(), q: new THREE.Quaternion(), speed: T.speed,
      hp: T.hp, alive: true, state: 'attack', timer: 0, breakDir: new V(),
      gunTimer: rand(1, 2.5), burstLeft: 0, missileTimer: rand(7, 10),
      wander: new V(rand(-1, 1), 0, rand(-1, 1)).normalize(), smokeT: 0, fall: 0
    };
    // start roughly facing the player
    var look = new THREE.Matrix4().lookAt(e.pos, t1.copy(p).add(new V(rand(-200, 200), 0, rand(-200, 200))), UP);
    e.q.setFromRotationMatrix(look);
    D.enemies.push(e);
    return e;
  }

  function updateEnemies(dt) {
    var p = D.player;
    for (var i = D.enemies.length - 1; i >= 0; i--) {
      var e = D.enemies[i];
      if (!e.alive) { if (updateFalling(e, dt)) { D.scene.remove(e.holder); D.enemies.splice(i, 1); } continue; }

      var toP = new V().subVectors(p.pos, e.pos), dist = toP.length();
      var fwd = forwardOf(e.q, new V());
      var dir = new V();

      if (e.type === 'bomber') {
        // bombers cruise in wide circles near the player and let their gunner do the work
        e.timer -= dt;
        if (e.timer <= 0) { e.timer = rand(4, 7); e.wander.set(rand(-1, 1), rand(-.1, .1), rand(-1, 1)).normalize(); }
        dir.copy(e.wander);
        if (dist > 700) dir.lerp(t1.copy(toP).normalize(), .6).normalize();
      } else if (e.state === 'break') {
        e.timer -= dt;
        dir.copy(e.breakDir);
        if (e.timer <= 0) e.state = 'attack';
      } else {
        // attack: fly at where the player WILL be (lead pursuit)
        var lead = clamp(dist / 500, 0, 1.4);
        dir.copy(p.pos).addScaledVector(p.vel, lead).sub(e.pos).normalize();
        if (dist < 90 || (dist < 220 && fwd.dot(t1.copy(toP).normalize()) < -.2)) {
          // too close or overshot: break away and come round again
          e.state = 'break'; e.timer = rand(1.5, 3);
          e.breakDir.set(rand(-1, 1), rand(-.4, .6), rand(-1, 1)).normalize();
        }
      }
      // keep out of the sea and below the ceiling
      if (e.pos.y < 160) dir.y = Math.max(dir.y, .55);
      if (e.pos.y > 1200) dir.y = Math.min(dir.y, -.3);
      dir.normalize();

      // mid-air collision: both planes get hurt, the enemy goes down
      if (p.alive && dist < e.T.radius + p.radius - 3) {
        hurtPlayer(25);
        killEnemy(e, true, false);
        popup3d('RAMMED!', e.pos, 'hurt');
        continue;
      }

      steer(e, dir, dt, e.T.rates, 0);
      flyForward(e, dt, e.T.speed, e.T.speed * .6, e.T.speed * 1.5);
      if (e.pos.y < 8) { killEnemy(e, false, true); continue; }

      enemyGuns(e, dt, dist, fwd);
      if (e.T.missiles && p.alive) {
        e.missileTimer -= dt;
        if (e.missileTimer <= 0 && dist < 850 && fwd.dot(t1.copy(toP).normalize()) > .85) {
          e.missileTimer = rand(9, 13);
          launchMissile(e, p, false);
        }
      }
      // damage smoke
      if (e.hp < e.T.hp * .5) { e.smokeT -= dt; if (e.smokeT <= 0) { e.smokeT = .05; smoke(e.pos, e.hp < e.T.hp * .25); } }
    }
  }

  function enemyGuns(e, dt, dist, fwd) {
    var p = D.player, G = e.T.gun;
    if (!p.alive || dist > G.range) return;
    e.gunTimer -= dt;
    if (e.gunTimer > 0) return;
    var toP = t1.subVectors(p.pos, e.pos).normalize();
    var canShoot = G.turret ? true : fwd.dot(toP) > .985;   // about 10 degrees
    if (!canShoot) { e.gunTimer = .1; return; }
    if (e.burstLeft <= 0) e.burstLeft = G.burst;
    var spread = G.spread * (D.inCloud ? 4 : 1);
    var lead = dist / 450;
    var aimAt = t2.copy(p.pos).addScaledVector(p.vel, lead * .8);
    var d = t3.subVectors(aimAt, e.pos).normalize();
    d.x += rand(-spread, spread); d.y += rand(-spread, spread); d.z += rand(-spread, spread);
    d.normalize();
    var from = t4.copy(e.pos).addScaledVector(d, e.T.radius + 2);
    fireBullet(from, d, 450 + e.speed, false, G.dmg);
    e.burstLeft--;
    e.gunTimer = e.burstLeft > 0 ? G.cd : G.rest * rand(.8, 1.3);
  }

  function damageEnemy(e, dmg, byMissile) {
    if (!e.alive) return;
    e.hp -= dmg;
    e.hitFlash = .12;
    if (e.hp <= 0) { killEnemy(e, byMissile, false); return; }
    // jink when shot
    if (e.type !== 'bomber' && Math.random() < .35) {
      e.state = 'break'; e.timer = rand(.8, 1.5);
      e.breakDir.set(rand(-1, 1), rand(-.3, .5), rand(-1, 1)).normalize();
    }
  }

  function killEnemy(e, byMissile, intoSea) {
    e.alive = false;
    D.kills++;
    D.streak = D.streakTimer > 0 ? D.streak + 1 : 1;
    D.streakTimer = 6;
    var mult = Math.min(D.streak, 4);
    var pts = e.T.points * mult;
    D.score += pts;
    popup3d('+' + pts + (mult > 1 ? ' x' + mult : '') + '<small>' + e.T.name + ' DOWN' + (D.streak > 1 ? ' · STREAK ' + D.streak : '') + '</small>', e.pos, 'kill');
    playSound('rock', 1);
    if (byMissile || intoSea) {
      explodeAt(e.pos, [e.T.colours.body, e.T.colours.cream, e.T.colours.red], 28, 110, true);
      e.fall = -1;            // gone straight away
    } else {
      explodeAt(e.pos, [e.T.colours.body, e.T.colours.cream], 10, 60, false);
      e.fall = 20;            // spirals down burning
    }
    // drops
    if (e.type === 'bomber' || Math.random() < .25) spawnPickup(e.pos, Math.random() < .55 ? 'missile' : 'repair');
    if (D.lock.target === e) resetLock();
  }

  function updateFalling(e, dt) {
    if (e.fall < 0) return true;
    e.fall += 60 * dt;
    e.q.multiply(new THREE.Quaternion().setFromAxisAngle(new V(0, 0, 1), 3.5 * dt));
    e.pos.addScaledVector(forwardOf(e.q, t2), e.speed * .6 * dt);
    e.pos.y -= e.fall * dt;
    e.smokeT -= dt;
    if (e.smokeT <= 0) { e.smokeT = .03; smoke(e.pos, true); emit('glow', e.pos, { tex: TEXDF.fire, size: 16, grow: 1, life: .25 }); }
    if (e.pos.y < 5) { splashAt(e.pos); return true; }
    return false;
  }

  /* =====================================================================
   * 7. WEAPONS + PICKUPS
   * =================================================================== */
  var bulletGeo, bulletMatP, bulletMatE, TEXDF = {};

  function fireBullet(from, dir, speed, byPlayer, dmg) {
    var b = (byPlayer ? D.bulletPoolP : D.bulletPoolE).pop();
    if (!b) {
      b = { mesh: new THREE.Mesh(bulletGeo, byPlayer ? bulletMatP : bulletMatE), vel: new V(), prev: new V() };
      b.mesh.add(makeGlow(byPlayer ? TEXDF.gold : TEXDF.red, 10));
    }
    b.mesh.position.copy(from);
    b.vel.copy(dir).multiplyScalar(speed);
    b.mesh.lookAt(t1.copy(from).add(dir));
    b.life = byPlayer ? 1.15 : 1.4;
    b.byPlayer = byPlayer; b.dmg = dmg;
    D.scene.add(b.mesh);
    D.bullets.push(b);
  }

  function updateBullets(dt) {
    var p = D.player;
    for (var i = D.bullets.length - 1; i >= 0; i--) {
      var b = D.bullets[i], pos = b.mesh.position;
      b.prev.copy(pos);
      pos.addScaledVector(b.vel, dt);
      b.life -= dt;
      var hit = false;
      if (b.byPlayer) {
        for (var k = 0; k < D.enemies.length; k++) {
          var e = D.enemies[k];
          if (e.alive && segDist(b.prev, pos, e.pos) < e.T.radius) {
            damageEnemy(e, b.dmg, false);
            emit('glow', pos, { tex: TEXDF.gold, size: 14, grow: 1, life: .15 });
            D.hitMarker = .15;
            hit = true; break;
          }
        }
      } else if (p.alive && p.roll <= 0 && segDist(b.prev, pos, p.pos) < p.radius) {
        hurtPlayer(b.dmg);
        hit = true;
      }
      if (hit || b.life <= 0 || pos.y < 0) {
        D.scene.remove(b.mesh);
        (b.byPlayer ? D.bulletPoolP : D.bulletPoolE).push(b);
        D.bullets.splice(i, 1);
      }
    }
  }

  /* machine gun: two wing guns, fires where the NOSE points (the small cross) */
  function updateGun(dt) {
    var p = D.player;
    D.heat = Math.max(0, D.heat - S.gunCoolPerSec * dt * (D.firing ? .25 : 1));
    if (D.overheated && D.heat < .35) D.overheated = false;
    D.gunTimer -= dt;
    var wantGun = D.firing && D.weapon === 1;
    if (!wantGun || !p.alive || D.overheated || D.gunTimer > 0) return;
    D.gunTimer = 1 / S.gunRate;
    var fwd = forwardOf(p.q, t3), right = rightOf(p.q, new V());
    D.gunSide = -D.gunSide || 1;
    var from = new V().copy(p.pos).addScaledVector(right, 6 * D.gunSide).addScaledVector(fwd, 8);
    var d = new V().copy(fwd);
    d.x += rand(-.008, .008); d.y += rand(-.008, .008); d.z += rand(-.008, .008); d.normalize();
    fireBullet(from, d, S.gunSpeed + p.speed, true, S.gunDamage);
    emit('glow', from, { tex: TEXDF.gold, size: 7, grow: .5, life: .05 });
    D.heat += S.gunHeatPerShot;
    if (D.heat >= 1) { D.heat = 1; D.overheated = true; beep(180, .3, .08, 'sawtooth'); }
    if (D.gunSide > 0) playSound('fire', .25);
  }

  /* ---------- missiles ---------- */
  var missileGeo = {};
  function makeMissileMesh(enemy) {
    var g = new THREE.Object3D();
    var body = new THREE.Mesh(missileGeo.body, flatMat(enemy ? 0x333333 : 0xf2f2f2, { shininess: 80 }));
    body.rotation.x = Math.PI / 2; g.add(body);
    var nose = new THREE.Mesh(missileGeo.nose, flatMat(enemy ? 0xffb020 : 0xff4a3d));
    nose.rotation.x = Math.PI / 2; nose.position.z = 7.7; g.add(nose);   // nose on +Z (lookAt points +Z at the target)
    for (var f = 0; f < 4; f++) {
      var fin = new THREE.Mesh(missileGeo.fin, flatMat(enemy ? 0xffb020 : 0xff4a3d));
      fin.rotation.z = f * Math.PI / 2; fin.position.z = -5;
      fin.position.x = Math.cos(f * Math.PI / 2 + Math.PI / 2) * 1.6; fin.position.y = Math.sin(f * Math.PI / 2 + Math.PI / 2) * 1.6;
      g.add(fin);
    }
    var flame = makeGlow(TEXDF.fire, 10); flame.position.z = -8; g.add(flame);
    g.scale.set(1.4, 1.4, 1.4);
    return g;
  }

  function launchMissile(owner, target, byPlayer) {
    var fwd = forwardOf(owner.q, new V());
    var right = rightOf(owner.q, new V());
    D.missileSide = -D.missileSide || 1;
    var m = {
      mesh: makeMissileMesh(!byPlayer),
      pos: new V().copy(owner.pos).addScaledVector(right, byPlayer ? 9 * D.missileSide : 0).add(new V(0, -4, 0)),
      dir: fwd, speed: owner.speed + 70, target: target, byPlayer: byPlayer, life: 7, smokeT: 0, prev: new V()
    };
    D.scene.add(m.mesh);
    D.missiles.push(m);
    whoosh(.7, byPlayer ? .35 : .25);
    if (!byPlayer) D.missileWarnBeep = 0;
  }

  function updateMissiles(dt) {
    for (var i = D.missiles.length - 1; i >= 0; i--) {
      var m = D.missiles[i];
      m.life -= dt;
      var maxSpeed = m.byPlayer ? S.missileSpeed : 300;
      m.speed = Math.min(maxSpeed, m.speed + (m.byPlayer ? 450 : 250) * dt);
      var tg = m.target;
      if (tg && (!tg.alive)) m.target = tg = null;
      // the player's barrel roll or hiding in a cloud shakes off an enemy missile
      if (tg && !m.byPlayer) {
        var dd = tg.pos.distanceTo(m.pos);
        if ((tg.roll > 0 && dd < 280) || (D.inCloud && dd < 400)) {
          m.target = tg = null;
          popup3d('EVADED!', D.player.pos, 'bonus');
          D.score += 100;
        }
      }
      if (tg) {
        var dist = tg.pos.distanceTo(m.pos);
        var want = t1.copy(tg.pos).addScaledVector(tg.vel, dist / m.speed * .8).sub(m.pos).normalize();
        var ang = Math.acos(clamp(m.dir.dot(want), -1, 1));
        if (ang > 1.4) { m.target = null; }      // overshot: it can't turn back
        else {
          var turn = (m.byPlayer ? S.missileTurn : 1.7) * dt;
          if (ang <= turn) m.dir.copy(want);
          else m.dir.lerp(want, turn / ang).normalize();
        }
      }
      var prev = m.prev.copy(m.pos);
      m.pos.addScaledVector(m.dir, m.speed * dt);
      m.mesh.position.copy(m.pos);
      m.mesh.lookAt(t3.copy(m.pos).add(m.dir));
      m.smokeT -= dt;
      if (m.smokeT <= 0) { m.smokeT = .02; emit('basic', m.pos, { color: 0xffffff, size: 1.6, grow: 2.2, life: 1.1, alpha: .6 }); }

      // hits
      var boom = false;
      if (m.byPlayer) {
        for (var k = 0; k < D.enemies.length; k++) {
          var e = D.enemies[k];
          if (e.alive && segDist(prev, m.pos, e.pos) < e.T.radius + 6) { damageEnemy(e, S.missileDamage, true); boom = true; break; }
        }
      } else if (D.player.alive && segDist(prev, m.pos, D.player.pos) < D.player.radius + 6) {
        hurtPlayer(30); boom = true;
      }
      if (boom || m.life <= 0 || m.pos.y < 2) {
        explodeAt(m.pos, [0xffa040, 0x555555], boom ? 12 : 6, 60, true);
        if (boom) playSound('rock', .8);
        D.scene.remove(m.mesh);
        D.missiles.splice(i, 1);
      }
    }
  }

  /* ---------- lock-on: keep an enemy near the aim circle ---------- */
  function resetLock() { D.lock.target = null; D.lock.progress = 0; D.lock.locked = false; }
  function updateLock(dt) {
    var L = D.lock, p = D.player;
    var aim = dirFromAngles(D.aimYaw, D.aimPitch, t3);
    var best = null, bestAng = S.lockAngle;
    for (var i = 0; i < D.enemies.length; i++) {
      var e = D.enemies[i];
      if (!e.alive) continue;
      var to = t1.subVectors(e.pos, p.pos), d = to.length();
      if (d > S.lockRange) continue;
      var a = Math.acos(clamp(aim.dot(to.normalize()), -1, 1));
      var keep = e === L.target ? S.lockAngle * 1.4 : S.lockAngle;   // a bit sticky once you have it
      if (a < keep && a < bestAng + (e === L.target ? .1 : 0)) { best = e; bestAng = a; }
    }
    if (!best || !p.alive) { resetLock(); return; }
    if (best !== L.target) { L.target = best; L.progress = 0; L.locked = false; L.tick = 0; }
    if (!L.locked) {
      L.progress += dt / S.lockTime;
      L.tick -= dt;
      if (L.tick <= 0) { L.tick = .12; beep(880, .04, .05, 'square'); }
      if (L.progress >= 1) { L.locked = true; beep(1320, .25, .07, 'square'); }
    }
  }

  function fireMissile() {
    var p = D.player;
    if (!p.alive || D.missileCD > 0) return;
    if (D.missilesLeft <= 0) { beep(160, .15, .08, 'square'); flashEl(hudDF.mslCard); return; }
    D.missilesLeft--;
    D.missileCD = .5;
    launchMissile(p, D.lock.locked ? D.lock.target : null, true);
  }

  /* ---------- pickups (missile crates and repair kits) ---------- */
  function spawnPickup(pos, kind) {
    var g = new THREE.Object3D();
    var box = new THREE.Mesh(new THREE.BoxGeometry(10, 10, 10), flatMat(kind === 'missile' ? 0xffd54a : 0x1ce678, { emissive: kind === 'missile' ? 0x664400 : 0x0c5a2a }));
    g.add(box);
    var mark = new THREE.Mesh(new THREE.BoxGeometry(11, kind === 'missile' ? 3 : 7, 2), flatMat(kind === 'missile' ? 0xff4a3d : 0xffffff));
    g.add(mark);
    if (kind === 'repair') { var m2 = mark.clone(); m2.rotation.z = Math.PI / 2; g.add(m2); }
    g.add(makeGlow(kind === 'missile' ? TEXDF.gold : TEXDF.green, 40));
    g.position.copy(pos);
    g.scale.set(1.6, 1.6, 1.6);
    D.scene.add(g);
    D.pickups.push({ mesh: g, kind: kind, life: 35, box: box });
  }
  function updatePickups(dt) {
    var p = D.player;
    for (var i = D.pickups.length - 1; i >= 0; i--) {
      var k = D.pickups[i];
      k.life -= dt;
      k.mesh.position.y = Math.max(30, k.mesh.position.y - 10 * dt);
      k.box.rotation.y += dt * 1.5;
      var got = p.alive && k.mesh.position.distanceTo(p.pos) < 40;
      if (got) {
        if (k.kind === 'missile') { D.missilesLeft = Math.min(S.missileMax, D.missilesLeft + 2); popup3d('+2 MISSILES', k.mesh.position, 'gem'); }
        else { p.health = Math.min(100, p.health + 25); popup3d('+25 REPAIR', k.mesh.position, 'gem'); }
        playSound('jewel', .6);
      }
      if (got || k.life <= 0) { D.scene.remove(k.mesh); D.pickups.splice(i, 1); }
    }
  }

  /* =====================================================================
   * 8. PARTICLES
   * =================================================================== */
  var partGeo, pools = { basic: [], phong: [], glow: [] };
  function emit(kind, pos, o) {
    if (D.particles.length > 700) return;
    var p = pools[kind].pop();
    if (!p) {
      p = { kind: kind, vel: new V() };
      if (kind === 'glow') p.mesh = makeGlow(TEXDF.fire, 1);
      else if (kind === 'basic') p.mesh = new THREE.Mesh(partGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false }));
      else p.mesh = new THREE.Mesh(partGeo, flatMat(0xffffff, { transparent: true }));
    }
    p.mesh.position.copy(pos);
    p.vel.set(o.vx || 0, o.vy || 0, o.vz || 0);
    p.life = p.max = o.life || .6;
    p.size = o.size || 1; p.grow = o.grow || 0; p.gravity = o.gravity || 0; p.alpha = o.alpha == null ? 1 : o.alpha; p.spin = o.spin || 0;
    if (kind === 'glow') p.mesh.material.map = o.tex || TEXDF.fire;
    else p.mesh.material.color.setHex(o.color == null ? 0xffffff : o.color);
    if (kind === 'phong') p.mesh.material.emissive.setHex(o.emissive || 0);
    p.mesh.material.opacity = p.alpha;
    p.mesh.scale.set(p.size, p.size, kind === 'glow' ? 1 : p.size);
    D.scene.add(p.mesh);
    D.particles.push(p);
  }
  function updateParticles(dt) {
    for (var i = D.particles.length - 1; i >= 0; i--) {
      var p = D.particles[i];
      p.life -= dt;
      if (p.life <= 0) { D.scene.remove(p.mesh); pools[p.kind].push(p); D.particles.splice(i, 1); continue; }
      var t = 1 - p.life / p.max;
      p.vel.y -= p.gravity * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      var s = Math.max(.01, p.size * (1 + p.grow * t));
      p.mesh.scale.set(s, s, p.kind === 'glow' ? 1 : s);
      p.mesh.material.opacity = p.alpha * (1 - t);
      if (p.kind !== 'glow') { p.mesh.rotation.x += p.spin * dt; p.mesh.rotation.y += p.spin * dt; }
    }
  }
  function explodeAt(pos, colours, count, power, big) {
    for (var i = 0; i < count; i++) {
      emit('phong', pos, { color: colours[i % colours.length], emissive: i % 4 === 0 ? 0x772200 : 0,
        vx: rand(-1, 1) * power, vy: rand(-.6, 1) * power, vz: rand(-1, 1) * power,
        gravity: 60, life: rand(.9, 1.5), size: rand(1.2, 3.2), spin: 4 });
    }
    emit('glow', pos, { tex: TEXDF.fire, size: big ? 90 : 45, grow: 1.6, life: .55 });
    if (big) emit('glow', pos, { tex: TEXDF.fire, size: 50, grow: 2.4, life: .8 });
    for (var s = 0; s < (big ? 8 : 3); s++) emit('basic', pos, { color: 0x444040, size: rand(5, 9), grow: 2, life: 1.6, alpha: .55, vx: rand(-15, 15), vy: rand(0, 20), vz: rand(-15, 15) });
  }
  function smoke(pos, dark) {
    emit('basic', pos, { color: dark ? 0x2a2626 : 0x777777, size: dark ? 4 : 3, grow: 2.5, life: dark ? 1.6 : 1.1, alpha: dark ? .7 : .45, vy: 6 });
  }
  function splashAt(pos) {
    var at = t1.set(pos.x, 3, pos.z);
    for (var i = 0; i < 40; i++) emit('phong', at, { color: i % 2 ? 0xffffff : 0xbff5ee, vx: rand(-40, 40), vy: rand(60, 140), vz: rand(-40, 40), gravity: 220, life: rand(.8, 1.4), size: rand(3, 6), spin: 4 });
    emit('glow', at, { tex: TEXDF.white, size: 90, grow: 1.5, life: .6 });
  }
  function emitPlayerTrails(dt) {
    var p = D.player;
    if (!p.alive || !p.holder.visible) return;
    D.trailT -= dt;
    if (D.trailT > 0) return;
    D.trailT = .03;
    var fwd = forwardOf(p.q, t1), right = rightOf(p.q, t2), up = upOf(p.q, t3);
    emit('basic', t4.copy(p.pos).addScaledVector(fwd, -22), { color: 0xffffff, size: .9, grow: 1.6, life: .4, alpha: .45 });
    // wingtip vapour in hard turns or at speed
    var hard = Math.abs(D.turnAmount) > .25 || p.speed > 150;
    if (hard) for (var s = -1; s <= 1; s += 2)
      emit('basic', t4.copy(p.pos).addScaledVector(right, s * 19).addScaledVector(fwd, -2).addScaledVector(up, 1), { color: 0xffffff, size: .55, life: .35, alpha: .55 });
    if (p.health < 35) smoke(t4.copy(p.pos).addScaledVector(fwd, 14), false);
  }

  /* =====================================================================
   * 9. WAVES, SCORING, CRASH
   * =================================================================== */
  function waveList(n) {
    if (n === 1) return ['scout', 'scout', 'scout'];
    if (n === 2) return ['scout', 'scout', 'fighter', 'fighter'];
    if (n === 3) return ['fighter', 'fighter', 'fighter', 'bomber'];
    if (n === 4) return ['ace', 'fighter', 'fighter', 'scout'];
    var count = Math.min(3 + n, 9), list = [];
    if (n % 4 === 0) { for (var a = 0; a < Math.floor(n / 8) + 1; a++) list.push('ace'); }
    if (n % 3 === 0) list.push('bomber');
    while (list.length < count) list.push(Math.random() < .55 ? 'fighter' : 'scout');
    return list;
  }
  function startWave(n) {
    D.wave = n;
    D.waveTimer = -1;
    var list = waveList(n);
    for (var i = 0; i < list.length; i++) spawnEnemy(list[i]);
    var hasAce = list.indexOf('ace') >= 0;
    showBanner('Wave ' + n, hasAce ? 'Enemy ace inbound!' : list.length + ' bandits inbound');
    if (n > 1) fadeToTheme(n - 1);
    playSound('levelUp', .7);
  }
  function updateWaves(dt) {
    var alive = 0;
    for (var i = 0; i < D.enemies.length; i++) if (D.enemies[i].alive) alive++;
    D.alive = alive;
    if (alive === 0 && D.waveTimer < 0 && game.state === 'playing') {
      // wave cleared
      var bonus = 500 * D.wave;
      D.score += bonus;
      D.waveTimer = 4;
      D.player.health = Math.min(100, D.player.health + 20);
      D.missilesLeft = Math.min(S.missileMax, D.missilesLeft + 2);
      showBanner('Wave ' + D.wave + ' clear!', '+' + bonus + '  ·  +20 health  ·  +2 missiles');
    }
    if (D.waveTimer > 0) { D.waveTimer -= dt; if (D.waveTimer <= 0) startWave(D.wave + 1); }
    D.streakTimer -= dt;
  }

  function endGame(title) {
    if (game.state === 'over') return;
    game.state = 'over';
    D.overTitle = title;
    exitLock();
    setTimeout(function () {
      var score = Math.floor(D.score), isBest = score > game.bestDF;
      if (isBest) { game.bestDF = score; try { localStorage.setItem('planeRunBestDF', String(score)); } catch (e) {} }
      showOverScreen(title, isBest, [
        ['Score', score.toLocaleString()], ['Wave', D.wave], ['Kills', D.kills], ['Best', game.bestDF.toLocaleString()]
      ]);
    }, 1100);
  }

  /* =====================================================================
   * 10. HUD
   * =================================================================== */
  var hudDF = {};
  function grab() {
    var $ = function (id) { return document.getElementById(id); };
    hudDF = {
      root: $('dfHud'), overlay: $('dfOverlay'), health: $('dfHealth'), score: $('dfScore'), wave: $('dfWave'), kills: $('dfKills'),
      radar: $('dfRadar'), alt: $('dfAlt'), spd: $('dfSpd'), thr: $('dfThr'), climb: $('dfClimb'), pullUp: $('dfPullUp'),
      heat: $('dfHeat'), gunCard: $('dfGun'), mslCard: $('dfMsl'), mslPips: $('dfMslPips'), mslCount: $('dfMslCount'),
      aim: $('dfAim'), nose: $('dfNose'), lead: $('dfLead'), lock: $('dfLock'), lockLbl: $('dfLockLbl'), lockDist: $('dfLockDist'),
      warn: $('dfWarn'), tags: $('dfTags'), arrows: $('dfArrows'), cloud: $('dfCloud'), hints: $('dfHints'),
      touch: $('dfTouch'), stick: $('dfStick'), knob: $('dfKnob'), mslBtn: $('dfBtnMsl')
    };
    hudDF.ctx = hudDF.radar.getContext('2d');
    hudDF.tagEls = []; hudDF.arrowEls = [];
    for (var i = 0; i < 10; i++) {
      var t = document.createElement('div'); t.className = 'dfTag'; t.innerHTML = '<span></span><div class="ehp"><i></i></div>';
      hudDF.tags.appendChild(t); hudDF.tagEls.push(t);
    }
    for (var j = 0; j < 6; j++) {
      var a = document.createElement('div'); a.className = 'dfArrow'; a.innerHTML = '<b></b><span></span>';
      hudDF.arrows.appendChild(a); hudDF.arrowEls.push(a);
    }
    var pips = '';
    for (var k = 0; k < S.missileMax; k++) pips += '<b></b>';
    hudDF.mslPips.innerHTML = pips;
  }
  function flashEl(el) { el.classList.remove('empty'); void el.offsetWidth; el.classList.add('empty'); setTimeout(function () { el.classList.remove('empty'); }, 350); }

  var proj = new V();
  function toScreenDF(v) {
    proj.copy(v).project(D.camera);
    return { x: (proj.x + 1) / 2 * WIDTH, y: (1 - proj.y) / 2 * HEIGHT, behind: proj.z > 1, nx: proj.x, ny: proj.y };
  }
  function place(el, s) { el.style.left = s.x.toFixed(1) + 'px'; el.style.top = s.y.toFixed(1) + 'px'; }

  function popup3d(html, pos, cls) {
    var s = toScreenDF(pos);
    if (s.behind) s = { x: WIDTH / 2, y: HEIGHT * .3 };
    s.x = clamp(s.x, 80, WIDTH - 80); s.y = clamp(s.y, 120, HEIGHT - 140);
    var d = document.createElement('div');
    d.className = 'pop ' + (cls || '');
    d.innerHTML = html;
    place(d, s);
    hud.popups.appendChild(d);
    setTimeout(function () { if (d.parentNode) d.parentNode.removeChild(d); }, 1100);
  }

  function typeLabel(e) { return e.T.name; }

  function updateHud(dt) {
    var p = D.player;
    hudDF.health.style.width = p.health.toFixed(1) + '%';
    hudDF.health.className = p.health < 30 ? 'low' : (p.health < 55 ? 'mid' : '');
    hudDF.score.textContent = Math.floor(D.score).toLocaleString();
    hudDF.wave.innerHTML = D.waveTimer > 0 ? 'WAVE ' + D.wave + ' CLEAR' : 'WAVE ' + D.wave + ' &middot; <b>' + D.alive + ' BANDIT' + (D.alive === 1 ? '' : 'S') + '</b> LEFT';
    hudDF.kills.textContent = D.kills;

    // flight panel
    var fwd = forwardOf(p.q, t1);
    hudDF.alt.textContent = Math.max(0, Math.round(p.pos.y));
    hudDF.spd.textContent = Math.round(p.speed * 2.6);
    hudDF.thr.style.width = (p.throttle * 100).toFixed(0) + '%';
    hudDF.climb.innerHTML = fwd.y > .08 ? '&#9650; climbing' : (fwd.y < -.08 ? '&#9660; diving' : 'level');
    hudDF.climb.className = 'climb ' + (fwd.y > .08 ? 'up' : (fwd.y < -.08 ? 'down' : ''));
    hudDF.pullUp.classList.toggle('show', p.alive && p.pos.y < 110 && fwd.y < -.1);

    // weapons
    hudDF.heat.style.width = (D.heat * 100).toFixed(0) + '%';
    hudDF.heat.className = D.overheated ? 'over' : '';
    hudDF.gunCard.classList.toggle('sel', D.weapon === 1);
    hudDF.mslCard.classList.toggle('sel', D.weapon === 2);
    hudDF.mslCount.textContent = D.missilesLeft + ' / ' + S.missileMax;
    if (hudDF.mslBtnN !== D.missilesLeft) { hudDF.mslBtn.innerHTML = 'MSL<br>' + D.missilesLeft; hudDF.mslBtnN = D.missilesLeft; }
    var pips = hudDF.mslPips.children;
    for (var i = 0; i < pips.length; i++) pips[i].className = i < D.missilesLeft ? '' : 'e';

    var playing = game.state === 'playing' && p.alive;
    // aim circle (where you want to go) and nose cross (where you're pointing)
    var aimS = toScreenDF(t2.copy(p.pos).addScaledVector(dirFromAngles(D.aimYaw, D.aimPitch, t3), 1000));
    place(hudDF.aim, aimS);
    hudDF.aim.style.display = playing && !aimS.behind ? '' : 'none';
    var noseS = toScreenDF(t2.copy(p.pos).addScaledVector(fwd, 1000));
    place(hudDF.nose, noseS);
    hudDF.nose.style.display = playing && !noseS.behind ? '' : 'none';
    hudDF.nose.classList.toggle('hit', D.hitMarker > 0);
    D.hitMarker -= dt;

    // lead marker for the enemy closest to the nose
    var leadE = null, leadAng = .35;
    for (var k = 0; k < D.enemies.length; k++) {
      var e = D.enemies[k];
      if (!e.alive) continue;
      var to = t2.subVectors(e.pos, p.pos), d = to.length();
      if (d > 950) continue;
      var a = Math.acos(clamp(fwd.dot(to.normalize()), -1, 1));
      if (a < leadAng) { leadAng = a; leadE = e; }
    }
    if (playing && leadE) {
      var dd = leadE.pos.distanceTo(p.pos), tt = dd / (S.gunSpeed + p.speed);
      var ls = toScreenDF(t2.copy(leadE.pos).addScaledVector(leadE.vel, tt));
      place(hudDF.lead, ls); hudDF.lead.style.display = ls.behind ? 'none' : '';
    } else hudDF.lead.style.display = 'none';

    // lock-on brackets
    var L = D.lock;
    if (playing && L.target) {
      var lsx = toScreenDF(L.target.pos);
      if (!lsx.behind) {
        place(hudDF.lock, lsx);
        var size = L.locked ? 56 : lerp(110, 60, L.progress);
        hudDF.lock.style.width = size + 'px'; hudDF.lock.style.height = (size * .8) + 'px';
        hudDF.lock.className = 'dfLock' + (L.locked ? ' locked' : '');
        hudDF.lockLbl.textContent = L.locked ? 'LOCKED' : 'LOCKING';
        hudDF.lockDist.textContent = Math.round(L.target.pos.distanceTo(p.pos)) + ' m';
        hudDF.lock.style.display = '';
      } else hudDF.lock.style.display = 'none';
    } else hudDF.lock.style.display = 'none';

    // enemy tags on screen, arrows for those off screen
    var tagI = 0, offs = [];
    for (var n = 0; n < D.enemies.length; n++) {
      var en = D.enemies[n];
      if (!en.alive) continue;
      var dist = en.pos.distanceTo(p.pos);
      var s = toScreenDF(en.pos);
      var onScreen = !s.behind && Math.abs(s.nx) < .95 && Math.abs(s.ny) < .92;
      if (onScreen && dist < 1600 && tagI < hudDF.tagEls.length) {
        var tag = hudDF.tagEls[tagI++];
        tag.style.display = '';
        tag.style.left = s.x.toFixed(1) + 'px';
        tag.style.top = (s.y - clamp(2200 / dist, 14, 40)).toFixed(1) + 'px';
        tag.firstChild.textContent = typeLabel(en) + ' · ' + Math.round(dist) + ' m';
        tag.lastChild.firstChild.style.width = (en.hp / en.T.hp * 100).toFixed(0) + '%';
        tag.className = 'dfTag' + (en.type === 'ace' ? ' ace' : '');
      } else if (!onScreen) offs.push({ e: en, s: s, d: dist });
    }
    for (; tagI < hudDF.tagEls.length; tagI++) hudDF.tagEls[tagI].style.display = 'none';
    offs.sort(function (a, b) { return a.d - b.d; });
    for (var o = 0; o < hudDF.arrowEls.length; o++) {
      var ar = hudDF.arrowEls[o];
      if (!playing || o >= offs.length) { ar.style.display = 'none'; continue; }
      var sx = offs[o].s.nx, sy = offs[o].s.ny;
      if (offs[o].s.behind) { sx = -sx; sy = -sy; if (Math.abs(sx) < .01 && Math.abs(sy) < .01) sy = -1; }
      var ang = Math.atan2(sy, sx);
      var ex = WIDTH / 2 + Math.cos(ang) * WIDTH * .44, ey = HEIGHT / 2 - Math.sin(ang) * HEIGHT * .38;
      ar.style.display = '';
      ar.style.left = ex.toFixed(1) + 'px'; ar.style.top = ey.toFixed(1) + 'px';
      ar.firstChild.style.transform = 'rotate(' + (-ang).toFixed(3) + 'rad)';
      ar.lastChild.textContent = Math.round(offs[o].d) + ' m';
      ar.className = 'dfArrow' + (offs[o].e.type === 'ace' ? ' ace' : '');
    }

    // incoming missile warning
    var incoming = false;
    for (var mi = 0; mi < D.missiles.length; mi++) if (!D.missiles[mi].byPlayer && D.missiles[mi].target) incoming = true;
    hudDF.warn.classList.toggle('show', incoming && playing);
    if (incoming && playing) { D.missileWarnBeep -= dt; if (D.missileWarnBeep <= 0) { D.missileWarnBeep = .35; beep(1000, .1, .06, 'square'); } }

    // cloud white-out, hit flash, shake
    hudDF.cloud.style.opacity = (D.cloudFog * .75).toFixed(2);
    D.flash = Math.max(0, D.flash - dt * 2);
    hud.damage.style.opacity = D.flash.toFixed(2);

    drawRadar();
  }

  /* heading-up radar: top = the way you're flying.  ▲ above you, ● level, ▼ below */
  function drawRadar() {
    var c = hudDF.ctx, W2 = hudDF.radar.width, Rr = W2 / 2, range = 1300, p = D.player;
    c.clearRect(0, 0, W2, W2);
    c.save();
    c.translate(Rr, Rr);
    // background + rings
    var g = c.createRadialGradient(0, 0, 0, 0, 0, Rr);
    g.addColorStop(0, 'rgba(20,60,50,.6)'); g.addColorStop(1, 'rgba(10,30,40,.7)');
    c.fillStyle = g; c.beginPath(); c.arc(0, 0, Rr - 1, 0, Math.PI * 2); c.fill();
    c.strokeStyle = 'rgba(160,255,220,.25)'; c.lineWidth = 1;
    [.33, .66].forEach(function (k) { c.beginPath(); c.arc(0, 0, Rr * k, 0, Math.PI * 2); c.stroke(); });
    c.beginPath(); c.moveTo(-Rr, 0); c.lineTo(Rr, 0); c.moveTo(0, -Rr); c.lineTo(0, Rr); c.stroke();
    // view cone
    c.fillStyle = 'rgba(255,255,255,.07)';
    c.beginPath(); c.moveTo(0, 0); c.lineTo(-Rr * .55, -Rr); c.lineTo(Rr * .55, -Rr); c.closePath(); c.fill();
    // sweep
    var sw = (D.time * 2.2) % (Math.PI * 2);
    var sg = c.createLinearGradient(0, 0, Math.cos(sw) * Rr, Math.sin(sw) * Rr);
    c.strokeStyle = 'rgba(120,255,200,.45)'; c.lineWidth = 2;
    c.beginPath(); c.moveTo(0, 0); c.lineTo(Math.cos(sw) * Rr, Math.sin(sw) * Rr); c.stroke();

    // heading of the player on the flat map
    var fwd = forwardOf(p.q, t1);
    var heading = Math.atan2(fwd.x, -fwd.z);      // 0 = north (-Z)
    var cosH = Math.cos(heading), sinH = Math.sin(heading);
    function toRadar(pos) {
      var dx = pos.x - p.pos.x, dz = pos.z - p.pos.z;
      // rotate so that the player's heading points up
      var rx = dx * cosH + dz * sinH;
      var ry = dz * cosH - dx * sinH;
      var k = (Rr - 10) / range;
      var x = rx * k, y = ry * k, l = Math.sqrt(x * x + y * y);
      var clipped = l > Rr - 10;
      if (clipped) { x *= (Rr - 10) / l; y *= (Rr - 10) / l; }
      return { x: x, y: y, clipped: clipped };
    }
    // compass letters
    c.font = 'bold 11px Trebuchet MS, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    [['N', 0, -1], ['E', 1, 0], ['S', 0, 1], ['W', -1, 0]].forEach(function (cp) {
      var q = toRadar({ x: p.pos.x + cp[1] * 5000, z: p.pos.z + cp[2] * 5000 });
      c.fillStyle = 'rgba(200,255,235,.9)'; c.fillText(cp[0], q.x * .93, q.y * .93);
    });
    // pickups
    for (var i = 0; i < D.pickups.length; i++) {
      var pk = D.pickups[i], q2 = toRadar(pk.mesh.position);
      c.fillStyle = pk.kind === 'missile' ? '#ffd54a' : '#1ce678';
      c.fillRect(q2.x - 4, q2.y - 4, 8, 8);
    }
    // enemy missiles
    for (var mI = 0; mI < D.missiles.length; mI++) {
      var mm = D.missiles[mI];
      if (mm.byPlayer) continue;
      var q3 = toRadar(mm.pos);
      c.fillStyle = (Math.floor(D.time * 8) % 2) ? '#ffffff' : '#ff4a3d';
      c.beginPath(); c.arc(q3.x, q3.y, 3, 0, Math.PI * 2); c.fill();
    }
    // enemies
    for (var e = 0; e < D.enemies.length; e++) {
      var en = D.enemies[e];
      if (!en.alive) continue;
      var q = toRadar(en.pos), dy = en.pos.y - p.pos.y;
      var col = en.type === 'ace' ? '#ffb020' : '#ff4a3d';
      c.fillStyle = col; c.shadowColor = col; c.shadowBlur = 6;
      c.beginPath();
      if (dy > 60) { c.moveTo(q.x, q.y - 7); c.lineTo(q.x + 6, q.y + 5); c.lineTo(q.x - 6, q.y + 5); }
      else if (dy < -60) { c.moveTo(q.x, q.y + 7); c.lineTo(q.x + 6, q.y - 5); c.lineTo(q.x - 6, q.y - 5); }
      else c.arc(q.x, q.y, 5, 0, Math.PI * 2);
      c.closePath(); c.fill();
      c.shadowBlur = 0;
      if (en === D.lock.target) { c.strokeStyle = '#fff'; c.lineWidth = 1.5; c.strokeRect(q.x - 9, q.y - 9, 18, 18); }
      if (Math.abs(dy) > 60 && !q.clipped) {
        c.fillStyle = 'rgba(255,220,210,.95)'; c.font = 'bold 9px Trebuchet MS, sans-serif';
        c.fillText((dy > 0 ? '+' : '') + Math.round(dy / 10) * 10, q.x, q.y + (dy > 0 ? 13 : -13));
      }
    }
    // the player
    c.fillStyle = '#fff'; c.shadowColor = '#fff'; c.shadowBlur = 5;
    c.beginPath(); c.moveTo(0, -9); c.lineTo(6, 6); c.lineTo(0, 3); c.lineTo(-6, 6); c.closePath(); c.fill();
    c.restore();
  }

  /* =====================================================================
   * 11. INPUT
   * =================================================================== */
  function requestLock() {
    // phones/tablets don't need (and can't tap buttons with) a captured pointer
    if (document.body.classList.contains('touch')) return;
    var el = renderer.domElement;
    if (el.requestPointerLock) { try { var r = el.requestPointerLock(); if (r && r.catch) r.catch(function () {}); } catch (e) {} }
  }
  function exitLock() { if (document.pointerLockElement && document.exitPointerLock) document.exitPointerLock(); }
  function isLocked() { return document.pointerLockElement === renderer.domElement; }

  function moveAim(dx, dy) {
    if (D.keys.c) {   // free look: move the camera only
      D.lookYaw = clamp(D.lookYaw - dx * S.mouseSens, -Math.PI, Math.PI);
      D.lookPitch = clamp(D.lookPitch - dy * S.mouseSens, -1.2, 1.2);
      return;
    }
    D.aimYaw -= dx * S.mouseSens;
    D.aimPitch = clamp(D.aimPitch - dy * S.mouseSens, -1.35, 1.35);
  }

  var api = {};
  api.onMouseMove = function (e) {
    D.mouseX = e.clientX; D.mouseY = e.clientY;
    if (game.state !== 'playing') return;
    var dx = e.movementX || 0, dy = e.movementY || 0;
    if (Math.abs(dx) > 300 || Math.abs(dy) > 300) return;   // ignore browser jumps
    moveAim(dx, dy);
  };
  api.onMouseDown = function (e) {
    if (game.state !== 'playing') return false;
    if (!isLocked()) requestLock();
    if (e.button === 0) { D.firing = true; if (D.weapon === 2) fireMissile(); }
    if (e.button === 2) fireMissile();
    return true;
  };
  api.onMouseUp = function (e) { if (e.button === 0) D.firing = false; };
  api.onWheel = function (e) { if (game.state === 'playing') D.weapon = D.weapon === 1 ? 2 : 1; };
  api.onKeyDown = function (e) {
    var k = (e.key || '').toLowerCase();
    if (k === ' ') e.preventDefault();
    if (game.state !== 'playing') return;
    if (k === 'a' || k === 'd') {
      var now = performance.now();
      if (!e.repeat && D.lastTap.key === k && now - D.lastTap.t < 280) barrelRoll(k === 'd' ? 1 : -1);
      if (!e.repeat) D.lastTap = { key: k, t: now };
    }
    if (k === 'q') barrelRoll(-1);
    if (k === 'e') barrelRoll(1);
    if (k === '1') D.weapon = 1;
    if (k === '2') D.weapon = 2;
    if (k === 'f' || k === 'shift') fireMissile();
    if (k === ' ' || k === 'x') { D.firing = true; if (D.weapon === 2 && !e.repeat) fireMissile(); }
    if (k === 'arrowup' || k === 'arrowdown' || k === 'arrowleft' || k === 'arrowright') e.preventDefault();
    D.keys[k] = true;
  };
  api.onKeyUp = function (e) {
    var k = (e.key || '').toLowerCase();
    D.keys[k] = false;
    if (k === ' ' || k === 'x') D.firing = false;
  };

  /* arrow keys steer the aim too, and when the pointer isn't locked the aim
     also drifts if the mouse sits near the edge of the screen */
  function keyAndEdgeAim(dt) {
    var K = D.keys, r = 1.4 * dt;
    if (K.arrowleft) D.aimYaw += r;
    if (K.arrowright) D.aimYaw -= r;
    if (K.arrowup) D.aimPitch = clamp(D.aimPitch + r * .8, -1.35, 1.35);
    if (K.arrowdown) D.aimPitch = clamp(D.aimPitch - r * .8, -1.35, 1.35);
    if (!isLocked() && D.mouseX != null && !D.touchStick) {
      var nx = (D.mouseX / WIDTH) * 2 - 1, ny = (D.mouseY / HEIGHT) * 2 - 1;
      var ex = Math.abs(nx) > .85 ? (nx - .85 * Math.sign(nx)) / .15 : 0;
      var ey = Math.abs(ny) > .85 ? (ny - .85 * Math.sign(ny)) / .15 : 0;
      D.aimYaw -= ex * 1.6 * dt;
      D.aimPitch = clamp(D.aimPitch - ey * 1.2 * dt, -1.35, 1.35);
    }
    if (D.touchStick) {
      D.aimYaw -= D.touchStick.x * 1.7 * dt;
      D.aimPitch = clamp(D.aimPitch - D.touchStick.y * 1.3 * dt, -1.35, 1.35);
    }
    if (!K.c) { D.lookYaw *= Math.pow(.02, dt); D.lookPitch *= Math.pow(.02, dt); }
  }

  /* phone controls: stick on the left, buttons on the right */
  function setupTouch() {
    var stick = hudDF.stick, knob = hudDF.knob, sid = null, sx = 0, sy = 0;
    stick.addEventListener('touchstart', function (e) {
      e.preventDefault(); e.stopPropagation();
      var t = e.changedTouches[0]; sid = t.identifier;
      var r = stick.getBoundingClientRect(); sx = r.left + r.width / 2; sy = r.top + r.height / 2;
      move(t);
    }, { passive: false });
    function move(t) {
      var dx = t.clientX - sx, dy = t.clientY - sy, l = Math.sqrt(dx * dx + dy * dy), m = 50;
      if (l > m) { dx *= m / l; dy *= m / l; }
      knob.style.transform = 'translate(' + dx + 'px,' + dy + 'px)';
      D.touchStick = { x: dx / m, y: dy / m };
    }
    stick.addEventListener('touchmove', function (e) {
      e.preventDefault(); e.stopPropagation();
      for (var i = 0; i < e.changedTouches.length; i++) if (e.changedTouches[i].identifier === sid) move(e.changedTouches[i]);
    }, { passive: false });
    function end(e) {
      for (var i = 0; i < e.changedTouches.length; i++) if (e.changedTouches[i].identifier === sid) { sid = null; D.touchStick = null; knob.style.transform = ''; }
    }
    stick.addEventListener('touchend', end); stick.addEventListener('touchcancel', end);
    function btn(id, down, up) {
      var b = document.getElementById(id);
      b.addEventListener('touchstart', function (e) { e.preventDefault(); e.stopPropagation(); if (game.state === 'playing') down(); }, { passive: false });
      if (up) b.addEventListener('touchend', function (e) { e.preventDefault(); up(); });
    }
    btn('dfBtnGun', function () { D.weapon = 1; D.firing = true; }, function () { D.firing = false; });
    btn('dfBtnMsl', function () { fireMissile(); });
    btn('dfBtnRoll', function () { barrelRoll(D.touchStick && D.touchStick.x < 0 ? -1 : 1); });
    btn('dfBtnThr', function () { D.player.throttle = D.player.throttle > .8 ? .5 : 1; });
  }

  /* =====================================================================
   * 12. START / UPDATE / RENDER
   * =================================================================== */
  function build() {
    TEXDF.fire = TEX.fire || glowTexture('rgba(255,240,180,1)', 'rgba(255,110,40,.55)');
    TEXDF.gold = TEX.gold; TEXDF.green = TEX.green; TEXDF.white = TEX.white;
    TEXDF.red = glowTexture('rgba(255,220,220,1)', 'rgba(255,40,40,.6)');
    bulletGeo = new THREE.BoxGeometry(1.1, 1.1, 13);
    bulletMatP = new THREE.MeshBasicMaterial({ color: 0xfff6b0 });
    bulletMatE = new THREE.MeshBasicMaterial({ color: 0xff6b5a });
    partGeo = new THREE.TetrahedronGeometry(1, 0);
    missileGeo.body = new THREE.CylinderGeometry(1.1, 1.1, 12, 8);
    missileGeo.nose = new THREE.CylinderGeometry(0, 1.1, 3.5, 8);
    missileGeo.fin = new THREE.BoxGeometry(.3, 3.6, 3);
    buildWorld();
    makePlayer();
    grab();
    setupTouch();
    try { game.bestDF = parseInt(localStorage.getItem('planeRunBestDF') || '0', 10) || 0; } catch (e) { game.bestDF = game.bestDF || 0; }
    built = true;
  }

  function clearAll() {
    var i;
    if (D.enemies) for (i = 0; i < D.enemies.length; i++) D.scene.remove(D.enemies[i].holder);
    if (D.bullets) for (i = 0; i < D.bullets.length; i++) D.scene.remove(D.bullets[i].mesh);
    if (D.missiles) for (i = 0; i < D.missiles.length; i++) D.scene.remove(D.missiles[i].mesh);
    if (D.pickups) for (i = 0; i < D.pickups.length; i++) D.scene.remove(D.pickups[i].mesh);
    if (D.particles) for (i = 0; i < D.particles.length; i++) { D.scene.remove(D.particles[i].mesh); pools[D.particles[i].kind].push(D.particles[i]); }
    D.enemies = []; D.bullets = []; D.missiles = []; D.pickups = []; D.particles = [];
    D.bulletPoolP = D.bulletPoolP || []; D.bulletPoolE = D.bulletPoolE || [];
  }

  api.start = function () {
    if (!built) build();
    clearAll();
    resetPlayer();
    D.time = 0; D.score = 0; D.kills = 0; D.streak = 0; D.streakTimer = 0; D.wave = 0; D.alive = 0; D.waveTimer = -1;
    D.weapon = 1; D.heat = 0; D.overheated = false; D.gunTimer = 0; D.gunSide = 1; D.firing = false;
    D.missilesLeft = S.missileMax; D.missileCD = 0; D.missileSide = 1; D.missileWarnBeep = 0;
    D.lock = { target: null, progress: 0, locked: false, tick: 0 };
    D.keys = {}; D.lastTap = { key: '', t: 0 }; D.touchStick = null;
    D.flash = 0; D.shake = 0; D.hitMarker = 0; D.cloudFog = 0; D.inCloud = false; D.turnAmount = 0; D.trailT = 0;
    D.themeState.current = THEMES[0]; D.themeState.t = 1;
    applyDFTheme(THEMES[0], SUNS[0]);
    D.camera.position.set(0, 400, 90);
    D.camPos = D.camera.position.clone();
    D.camera.aspect = WIDTH / HEIGHT; D.camera.updateProjectionMatrix();
    hudDF.root.classList.remove('hidden');
    hudDF.overlay.classList.remove('hidden');
    document.body.classList.add('dfPlaying');
    audio();
    requestLock();
    startWave(1);
  };

  api.stop = function () {
    exitLock();
    if (hudDF.root) { hudDF.root.classList.add('hidden'); hudDF.overlay.classList.add('hidden'); }
    document.body.classList.remove('dfPlaying');
    if (D.keys) D.keys = {};
    D.firing = false;
  };
  api.pause = function () { exitLock(); D.firing = false; D.keys = {}; };
  api.resume = function () { requestLock(); };
  api.isLocked = isLocked;

  api.update = function (dtMs) {
    var dt = Math.min(.05, dtMs / 1000);
    D.time += dt;
    var p = D.player;
    if (game.state === 'playing') keyAndEdgeAim(dt);

    var prevFwd = forwardOf(p.q, new V());
    updatePlayer(dt);
    D.turnAmount = lerp(D.turnAmount, prevFwd.angleTo(forwardOf(p.q, t1)) / Math.max(dt, .001), .2);
    p.holder.position.copy(p.pos);
    p.holder.quaternion.copy(p.q);
    p.model.animate(D.time * 1000);

    if (game.state === 'playing') {
      updateGun(dt);
      D.missileCD -= dt;
      updateLock(dt);
    }
    updateEnemies(dt);
    for (var i = 0; i < D.enemies.length; i++) {
      var e = D.enemies[i];
      e.holder.position.copy(e.pos);
      e.holder.quaternion.copy(e.q);
      e.model.animate(D.time * 1000);
    }
    updateBullets(dt);
    updateMissiles(dt);
    updatePickups(dt);
    emitPlayerTrails(dt);
    updateParticles(dt);
    if (game.state === 'playing') updateWaves(dt);
    updateDFTheme(dt);

    // are we inside a cloud?
    var inside = 0;
    for (var c = 0; c < D.clouds.length; c++) {
      var cl = D.clouds[c], d = cl.position.distanceTo(p.pos), r = cl.userData.r;
      if (d < r) inside = Math.max(inside, 1 - d / r);
    }
    D.inCloud = inside > .25;
    D.cloudFog = lerp(D.cloudFog, clamp(inside * 1.6, 0, 1), Math.min(1, dt * 6));

    updateCamera(dt);
    updateOcean(dt);
    updateScenery();
    updateHud(dt);
  };

  function updateCamera(dt) {
    var p = D.player;
    var yaw = D.aimYaw + D.lookYaw, pitch = clamp(D.aimPitch + D.lookPitch, -1.45, 1.45);
    var view = dirFromAngles(yaw, pitch, new V());
    var want = t1.copy(p.pos).addScaledVector(view, -78).add(t2.set(0, 20, 0));
    if (!p.alive) {   // pull back and look down at the crash
      view = dirFromAngles(yaw, clamp(pitch, -.35, .1), view);
      want.copy(p.pos).add(t2.set(0, 70, 0)).addScaledVector(view, -170);
    }
    if (want.y < 12) want.y = 12;    // never put the camera under the sea
    D.camPos.lerp(want, Math.min(1, dt * 14));
    D.camera.position.copy(D.camPos);
    D.shake = Math.max(0, D.shake - dt * 2);
    var s = D.shake * D.shake * 3;
    D.camera.position.x += rand(-s, s); D.camera.position.y += rand(-s, s);
    D.camera.up.set(0, 1, 0);
    D.camera.lookAt(t3.copy(p.pos).addScaledVector(view, 300));
  }

  api.render = function () { renderer.render(D.scene, D.camera); };
  api.resize = function () { if (D.camera) { D.camera.aspect = WIDTH / HEIGHT; D.camera.updateProjectionMatrix(); } };
  api.state = function () { return D; };     // for debugging/tests
  api.settings = S;
  return api;
})();
