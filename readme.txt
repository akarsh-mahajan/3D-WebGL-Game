
THE PLANE RUN

This game is made using WebGL (JavaScript, HTML, CSS and three.js, a WebGL framework for 3D graphics).

1. To play, open 'index.html' in the root folder in any modern browser (Chrome, Edge, Firefox, Safari).
   It also works on phones and tablets.
2. No install or build step is needed.
3. Please keep the 'libs' and 'sounds' folders next to index.html.

On the start screen pick a mission: 1 = Meteor Run, 2 = Dogfight.
P / Esc pauses, M turns sound on/off. Best scores are saved in the browser for each mode.


======================================================================
 MISSION 1: METEOR RUN
======================================================================
    Fly over the rolling ocean as far as you can. Your health (fuel) slowly runs out,
    so keep collecting the green gems. Meteors fly at you - dodge them or shoot them down.
    Every 1000 points you reach a new stage: faster, and the time of day changes.

    Steer ............ mouse, arrow keys or WASD   (phone: drag anywhere)
    Shoot ............ Space, X or left click      (phone: FIRE button)
    Camera ........... C  (3D chase view / classic side view)

    Meteor shot down +100 · near miss +50 · gem +10 and +3 health (combo up to x5)
    Hitting a meteor -12 health. Ammo refills slowly, and fully at every new stage.


======================================================================
 MISSION 2: DOGFIGHT
======================================================================
    Free flight in every direction over an endless ocean. Enemy planes attack in waves
    from all sides. Shoot them down with guns and homing missiles. Don't hit the sea!

    CONTROLS (mouse aim)
    Aim / fly ........ move the mouse. The white circle is where you WANT to go;
                       the plane steers itself there. The small cross is where your nose
                       (and your guns) point right now.
                       (click the game once so it can capture the mouse; Esc releases it and pauses)
    Machine gun ...... left click (hold). Unlimited, but overheats - watch the heat bar.
    Missiles ......... right click or F. Keep an enemy inside the aim circle until the
                       brackets turn red ("LOCKED"), then fire: the missile homes in.
    Switch weapon .... 1 / 2 or mouse wheel (with 2 selected, left click fires missiles)
    Speed ............ W / S
    Roll ............. A / D ;  double-tap A or D (or press Q / E) = BARREL ROLL
                       A barrel roll dodges bullets and shakes off enemy missiles.
    Look around ...... hold C and move the mouse
    Also ............. arrow keys move the aim

    PHONE: left stick = aim, GUN (hold), MSL, ROLL, BOOST buttons.

    HUD
    Radar (bottom left) - the top is the way you are flying. Enemies show as
        ▲ above you, ● same height, ▼ below you, with the height difference.
        Yellow square = missile crate, green = repair kit, orange = enemy ace,
        flashing dot = missile coming at you.
    Red arrows at the screen edge point to enemies you can't see.
    Yellow diamond = lead marker: aim the nose cross there to hit a moving plane.

    ENEMIES
    Scout (fast, weak) · Fighter (shoots back) · Bomber (big and tough, rear gunner)
    Ace (fast, accurate, fires missiles - barrel roll when you see MISSILE INCOMING!)
    Clouds hide you: enemy aim gets worse and their missiles lose you.

    SCORING
    Scout 150 · Fighter 250 · Bomber 400 · Ace 1000. Kills in quick succession
    multiply the points (streak up to x4). Clearing a wave gives a bonus, +20 health
    and +2 missiles. Enemies sometimes drop missile crates and repair kits - fly through them.


FILES
    index.html ...... page layout, HUDs and menus
    game.css ........ styles
    game.js ......... Meteor Run + menus, sound, shared helpers
    dogfight.js ..... Dogfight mode
    planeModel.js ... the 3D plane model (enemies are recoloured versions)
    libs/three.min.js three.js r75
