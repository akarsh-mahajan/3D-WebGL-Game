/* Upgraded low-poly aircraft. Nose points along +X (same convention as the original model),
   roughly the same size, so it drops into the existing game code. Works with three.js r75. */
var PlaneColours = {
  body: 0x22307a, bodyDark: 0x172057, cream: 0xf4ead5, red: 0xe8453c, glass: 0x9fe3ff,
  metal: 0xb8c0c8, tyre: 0x222222, skin: 0xf2c6a0, hair: 0x5a3a22, prop: 0x3b2a20
};

function flatMat(c, extra) {
  var o = extra || {}; o.color = c; o.shading = THREE.FlatShading;
  return new THREE.MeshPhongMaterial(o);
}
function part(geo, m, x, y, z) {
  var p = new THREE.Mesh(geo, m);
  p.position.set(x || 0, y || 0, z || 0);
  p.castShadow = true; p.receiveShadow = true;
  return p;
}
// cylinder whose axis runs along X; rTop sits at +X
function xCyl(rTop, rBot, len, seg) {
  var g = new THREE.CylinderGeometry(rTop, rBot, len, seg || 8);
  g.applyMatrix(new THREE.Matrix4().makeRotationZ(-Math.PI / 2));
  return g;
}
// box tapered towards one end along an axis: verts at the far end get 'k' scale on the other two axes
function taperBox(w, h, d, axis, k, shiftBack) {
  var g = new THREE.BoxGeometry(w, h, d);
  for (var i = 0; i < g.vertices.length; i++) {
    var v = g.vertices[i];
    if (axis === 'z' && v.z > 0) { v.x = v.x * k - (shiftBack || 0); v.y *= Math.max(k, .6); }
    if (axis === 'y' && v.y > 0) { v.x = v.x * k - (shiftBack || 0); v.z *= k; }
  }
  return g;
}

var FancyAircraft = function () {
  var C = PlaneColours;
  this.mesh = new THREE.Object3D();
  this.mesh.name = 'aircraft';

  // fuselage: tapered octagonal body + tail cone
  this.mesh.add(part(xCyl(22, 14, 90), flatMat(C.body), 0, 0, 0));
  this.mesh.add(part(xCyl(14, 4, 45), flatMat(C.body), -67, 3, 0));
  // red band and cream belly stripe
  this.mesh.add(part(xCyl(16.5, 16.5, 7, 8), flatMat(C.red), -24, 0, 0));
  var belly = part(new THREE.BoxGeometry(80, 3, 18), flatMat(C.cream), 2, -19, 0);
  this.mesh.add(belly);

  // engine cowling, exhausts, spinner
  this.mesh.add(part(xCyl(23, 24, 16, 12), flatMat(C.red), 52, 0, 0));
  this.mesh.add(part(xCyl(17, 17, 2, 12), flatMat(C.bodyDark), 60.5, 0, 0));
  for (var s = -1; s <= 1; s += 2) {
    var ex = part(new THREE.BoxGeometry(14, 4, 4), flatMat(C.metal, { shininess: 60 }), 42, -8, s * 23);
    ex.rotation.y = s * 0.15; this.mesh.add(ex);
  }

  // propeller (rotor is what game.js spins and fires bullets from)
  this.rotor = new THREE.Object3D();
  this.rotor.position.set(64, 0, 0);
  var spinner = part(xCyl(0, 9, 18, 10), flatMat(C.metal, { shininess: 80 }), 6, 0, 0);
  this.rotor.add(spinner);
  var bladeGeo = taperBox(3, 40, 9, 'y', .45, 0);
  for (var b = 0; b < 3; b++) {
    var arm = new THREE.Object3D(); arm.rotation.x = b * Math.PI * 2 / 3;
    var blade = part(bladeGeo, flatMat(C.prop), 3, 22, 0); blade.rotation.y = 0.35;
    var tip = part(new THREE.BoxGeometry(3.2, 5, 5), flatMat(C.red), 3, 40, 0);
    arm.add(blade); arm.add(tip); this.rotor.add(arm);
  }
  // faint disc so the spinning prop reads as motion blur
  var disc = new THREE.Mesh(new THREE.CircleGeometry(44, 24),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: .08, side: THREE.DoubleSide, depthWrite: false }));
  disc.rotation.y = Math.PI / 2; disc.position.x = 3;
  this.rotor.add(disc);
  this.mesh.add(this.rotor);

  // cockpit: pilot + glass canopy
  this.pilot = new THREE.Object3D();
  this.pilot.position.set(2, 20, 0);
  this.pilot.add(part(new THREE.BoxGeometry(12, 12, 12), flatMat(C.skin), 0, 4, 0));
  this.pilot.add(part(new THREE.BoxGeometry(13, 5, 13), flatMat(C.hair), -1, 10, 0));
  this.pilot.add(part(new THREE.BoxGeometry(3, 4, 13.5), flatMat(0x333333), 5.5, 6, 0)); // goggles
  this.scarf = part(new THREE.BoxGeometry(18, 2.5, 4), flatMat(C.red), -14, 0, 3);
  this.pilot.add(this.scarf);
  this.mesh.add(this.pilot);
  var canopy = new THREE.Mesh(new THREE.SphereGeometry(15, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2),
    flatMat(C.glass, { transparent: true, opacity: .45, shininess: 100, specular: 0xffffff }));
  canopy.scale.set(1.5, 1, 1); canopy.position.set(8, 14, 0);
  this.mesh.add(canopy);

  // low wings with dihedral, tapered tips, red caps and roundels
  for (var w = -1; w <= 1; w += 2) {
    var half = new THREE.Object3D();
    half.position.set(6, -8, w * 12);
    half.rotation.x = -w * 0.09;              // tips tilt up (dihedral)
    var wingGeo = taperBox(40, 5, 76, 'z', .6, 4);
    if (w < 0) wingGeo.applyMatrix(new THREE.Matrix4().makeScale(1, 1, -1));
    half.add(part(wingGeo, flatMat(C.cream), 0, 0, w * 38));
    half.add(part(new THREE.BoxGeometry(22, 5.4, 6), flatMat(C.red), -4, 0, w * 74));
    var ring = new THREE.Mesh(new THREE.CircleGeometry(9, 16), flatMat(C.red, { side: THREE.DoubleSide }));
    ring.rotation.x = -Math.PI / 2; ring.position.set(-2, 2.7, w * 50);
    var dot = new THREE.Mesh(new THREE.CircleGeometry(4.5, 16), flatMat(C.cream, { side: THREE.DoubleSide }));
    dot.rotation.x = -Math.PI / 2; dot.position.set(-2, 2.8, w * 50);
    half.add(ring); half.add(dot);
    // invisible anchor at the wingtip, used by game.js to emit contrails
    var tipAnchor = new THREE.Object3D(); tipAnchor.position.set(-8, 0, w * 76); half.add(tipAnchor);
    if (w < 0) this.tipL = tipAnchor; else this.tipR = tipAnchor;
    this.mesh.add(half);
  }

  // tail: swept fin + tapered stabilisers
  this.mesh.add(part(taperBox(28, 32, 3, 'y', .55, 8), flatMat(C.red), -78, 20, 0));
  for (var t = -1; t <= 1; t += 2) {
    var stabGeo = taperBox(22, 3, 30, 'z', .55, 3);
    if (t < 0) stabGeo.applyMatrix(new THREE.Matrix4().makeScale(1, 1, -1));
    this.mesh.add(part(stabGeo, flatMat(C.cream), -80, 5, t * 15));
  }

  // landing gear: angled struts with wheels
  for (var g = -1; g <= 1; g += 2) {
    var strut = part(new THREE.BoxGeometry(4, 22, 3), flatMat(C.metal), 22, -24, g * 20);
    strut.rotation.x = g * 0.25; this.mesh.add(strut);
    var wheel = part(new THREE.CylinderGeometry(8, 8, 5, 12), flatMat(C.tyre), 22, -35, g * 23);
    wheel.rotation.x = Math.PI / 2; this.mesh.add(wheel);
    var hub = part(new THREE.CylinderGeometry(3.5, 3.5, 5.6, 8), flatMat(C.metal), 22, -35, g * 23);
    hub.rotation.x = Math.PI / 2; this.mesh.add(hub);
  }
  var tailWheel = part(new THREE.CylinderGeometry(4, 4, 3, 10), flatMat(C.tyre), -82, -8, 0);
  tailWheel.rotation.x = Math.PI / 2; this.mesh.add(tailWheel);
};

// call every frame: spins prop, flaps scarf
FancyAircraft.prototype.animate = function (t) {
  this.rotor.rotation.x += 0.6;
  this.scarf.rotation.y = Math.sin(t * 0.02) * 0.35;
  this.scarf.rotation.z = Math.sin(t * 0.03) * 0.15;
};
