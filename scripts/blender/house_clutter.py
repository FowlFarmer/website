"""What a lived-in Japanese house has on it, for render_town.py: on whichever of its sides the view sees,
and mostly on its upper floor, over the lot's wall. After photographs of houses in Fujiyoshida and Osaka:
the deck for drying washing, under clear corrugated sheet; coolers on brackets, their pipes in white
ducting; the meter and the cables run to it; rails with bedding over them; barred windows and their hoods;
the water heater on the roof that the sun warms; dishes and aerials.

It draws on its own dice, so the houses themselves stay as they were."""
import math, random
from mathutils import Matrix, Vector


def materials(kit):
    make = kit['material']
    make('Duct', 'c9c6bb', 0.5); make('Rail', '4a3228', 0.45, 0.3); make('Clear sheet', 'a9b0ac', 0.25); make('Collector', '0d1420', 0.08); make('Lace', 'a8a294', 0.9)
    make('Line', '101112', 0.7); make('Patch pale', 'bdb8ac', 0.9, worn=0.5); make('Patch dark', '6d6457', 0.95, worn=0.7); make('Caulk', 'b4b0a5', 0.8); make('Leaf', '34412a', 0.7); make('Leaf dead', '5b4630', 0.8); make('Vine', '3a2f26', 0.9); make('Slate odd', '6a6660', 0.8, worn=0.6); make('Sandbag', 'a9a596', 0.95)
    make('Gas grey', '8b8f92', 0.45, 0.2); make('Tub', '3f7f86', 0.5); make('Tub blue', '3a62a8', 0.5); make('Tub pink', 'c08088', 0.5); make('Steel', 'a7abad', 0.28, 0.9); make('Cloth black', '1b1c20', 0.95); make('Cloth green', '3f5b46', 0.95)


LEAF = [(-0.5, 0, 0), (0.5, 0, 0), (0.35, 0, -0.9), (-0.35, 0, -0.9)]


def age(kit, long, front, high, used, near, top, plaster):
    """Thirty rainy seasons on a wall, facing -y."""
    sheet, rod, box = kit['sheet'], kit['rod'], kit['box']; dice, chance = random.uniform, lambda p: random.random() < p
    def run(name, x0, x1, z0, z1, off=0.014, splay=0.1): sheet(name, [(x0 - splay, front - off, z0), (x1 + splay, front - off, z0), (x1, front - off, z1), (x0, front - off, z1)])
    free = lambda x0, x1, z0, z1: all(x1 < u[0] or x0 > u[1] or z1 < u[2] or z0 > u[3] for u in used)
    for _ in range(int(long * 0.6)):                                    # under the eave, wherever its gutter spills
        x, w = dice(-0.5, 0.45) * long, dice(0.2, 1.6); run(random.choice(('Stain', 'Stain', 'Stain', 'Rust run')), x, min(long / 2, x + w), top - dice(0.7, 3.2), top, dice(0.013, 0.02))
    for x0, x1, z0, z1 in list(used):                                   # and from everything fixed to it
        if z0 > 0.7 and x1 - x0 < 3 and chance(0.6): run('Rust run' if chance(0.45) else 'Stain', x0 + 0.05, x1 - 0.05, max(0.3, z0 - dice(0.5, 1.7)), z0 + 0.1, 0.022)
    x = -long / 2
    while x < long / 2: w = dice(0.5, 1.8); sheet('Moss run', [(x, front - 0.031, dice(0.35, 1.0)), (min(long / 2, x + w), front - 0.031, dice(0.35, 1.0)), (min(long / 2, x + w), front - 0.031, 0.1), (x, front - 0.031, 0.1)]); x += w * 0.8
    for _ in range(random.randint(1, 2)):                               # made good, in whatever there was
        w, h = dice(0.5, 2.1), dice(0.5, 1.7); x, z = dice(-0.5, 0.5) * (long - w), dice(0.8, max(1.2, top - 0.9)); tilt = dice(-0.05, 0.05)
        if not free(x - w / 2, x + w / 2, z - h / 2, z + h / 2): continue
        box(random.choice(('Patch pale', 'Patch dark', 'Tin', 'Tin grey', 'Boards grey')), (x, front - 0.010 - dice(0, 0.012), z), (w, 0.02, h)) if chance(0.6) else sheet('Tin', [(x - w / 2, front - 0.035, z - h / 2 + tilt), (x + w / 2, front - 0.035, z - h / 2 - tilt), (x + w / 2 + tilt, front - 0.035, z + h / 2), (x - w / 2 + tilt, front - 0.035, z + h / 2 + tilt * 2)])
    if plaster:
        for _ in range(random.randint(1, 3)):                           # cracks, filled in a paler stuff that never matched
            p = Vector((dice(-0.48, 0.48) * long, front - 0.016, dice(1.2, top))); way = random.choice((-1, 1))
            for _ in range(random.randint(5, 13)): q = p + Vector((way * dice(-0.10, 0.22), 0, -dice(0.10, 0.34))); rod('Caulk', p, q, dice(0.010, 0.018), 4) if free(min(p.x, q.x), max(p.x, q.x), q.z, p.z) else None; p = q if q.z > 0.4 else p
        for _ in range(random.randint(0, 1)):                           # fallen away to the lath
            x, z = dice(-0.45, 0.45) * long, dice(0.5, 2.6); n = 11; sheet('Patch dark', [(x + math.cos(k / n * math.tau) * dice(0.15, 0.5), front - 0.017, z + math.sin(k / n * math.tau) * dice(0.12, 0.42)) for k in range(n)], [(0, 0)] * n)
    if chance(0.3):                                             # ivy, from the ground to wherever it's got
        for _ in range(random.randint(3, 7)):
            p = Vector((dice(0.2, 0.5) * long * (1 if plaster else -1), front - 0.05, 0.2)); reach = dice(1.5, top)
            while p.z < reach and abs(p.x) < long / 2:
                q = p + Vector((dice(-0.16, 0.16), 0, dice(0.05, 0.22))); rod('Vine', p, q, 0.012, 3); p = q
                for _ in range(random.randint(3, 6)) if free(p.x - 0.2, p.x + 0.2, p.z - 0.1, p.z + 0.1) else (): c = p + Vector((dice(-0.24, 0.24), -dice(0, 0.12), dice(-0.16, 0.16))); s, t = dice(0.06, 0.11), dice(-0.7, 0.7); sheet(random.choice(('Leaf', 'Leaf', 'Leaf dead')), [c + Vector((u * math.cos(t) - v * math.sin(t), dice(-0.03, 0.03), u * math.sin(t) + v * math.cos(t))) * s for u, _, v in LEAF])


def cylinders(kit, x, front):
    """A pair of gas cylinders as a house in Japan has: 50 kg ones, grey by law, chained to the wall."""
    rod = kit['rod']
    for s in (-0.21, 0.21):
        for z0, z1, r in ((0.05, 1.12, 0.185), (1.12, 1.19, 0.15), (1.19, 1.23, 0.09), (1.23, 1.38, 0.075), (0, 0.06, 0.16)): rod('Gas grey', (x + s, front - 0.24, z0), (x + s, front - 0.24, z1), r, 16)
        rod('Red plastic', (x + s, front - 0.427, 0.78), (x + s, front - 0.43, 0.78), 0.05, 4); rod('Dark', (x + s, front - 0.24, 1.33), (x, front - 0.03, 1.55), 0.012, 4)
    rod('Steel', (x - 0.42, front - 0.4, 0.9), (x + 0.42, front - 0.4, 0.9), 0.01, 4); kit['box']('Plastic', (x, front - 0.07, 1.6), (0.18, 0.12, 0.2))


def dress(kit, w, d, high, rise, eave, pitch, floors, wing, balcony, skirt, gable, panes, taken, roofed=True, shed=False):
    """`panes`: the windows, (matrix, x, y, z, w, h, state); `taken`: (side, x0, x1, z0, z1) already in use."""
    box, rod, sheet, cloth, prop = (kit[k] for k in ('box', 'rod', 'sheet', 'cloth', 'prop'))
    home, before = kit['turned'].copy(), random.getstate()
    random.seed(round(home.translation.x * 7 + home.translation.y * 131)); dice, chance = random.uniform, lambda p: random.random() < p
    near = kit['layer'] == 'near'; eye = kit['EYE'] - home.translation; eye.z = 0; eye.normalize()
    sides = sorted(((-(home.to_3x3() @ Matrix.Rotation(a * math.pi / 2, 3, 'Z') @ Vector((0, 1, 0))).dot(eye), a) for a in range(4)), reverse=True)

    def cooler(x, y, z, up=1.3, hung=False):
        """The outdoor half of an air conditioner, 78 by 55 by 29 cm; its pipes go up in ducting to a hole in the wall."""
        box('Plastic', (x, y - 0.24, z + 0.33), (0.78, 0.29, 0.55)); box('Duct', (x, y - 0.24, z + 0.615), (0.80, 0.31, 0.025))
        rod('Dark', (x - 0.11, y - 0.384, z + 0.33), (x - 0.11, y - 0.389, z + 0.33), 0.225, 20)
        for r in (0.20, 0.14, 0.08): rod('Plastic', (x - 0.11, y - 0.388, z + 0.33), (x - 0.11, y - 0.394, z + 0.33), r, 16); rod('Dark', (x - 0.11, y - 0.392, z + 0.33), (x - 0.11, y - 0.397, z + 0.33), r - 0.02, 16)
        for k in range(3): box('Dark', (x + 0.26, y - 0.386, z + 0.2 + k * 0.05), (0.18, 0.004, 0.012))
        for s in (-0.28, 0.28):
            if hung: rod('Steel', (x + s, y, z + 0.03), (x + s, y - 0.42, z + 0.03), 0.02, 4); rod('Steel', (x + s, y, z - 0.33), (x + s, y - 0.40, z + 0.02), 0.016, 4)
            else: box('Dark', (x + s, y - 0.24, z + 0.03), (0.08, 0.34, 0.05))
        box('Duct', (x + 0.5, y - 0.035, z + 0.2 + up / 2), (0.075, 0.07, up)); box('Duct', (x + 0.5, y - 0.045, z + 0.2 + up), (0.13, 0.09, 0.11)); rod('Duct', (x + 0.38, y - 0.2, z + 0.24), (x + 0.5, y - 0.04, z + 0.22), 0.03, 6)

    def bedding(x, y, z, wide, drop):
        name = random.choice(('Cloth white', 'Cloth pink', 'Cloth blue', 'Cloth mustard', 'Cloth white')); N = 7
        for out, fall in ((-0.09, drop), (0.09, drop * 0.55)):              # over the rail, both ways, soft at its edges
            for i in range(N):
                a, b = (x + (k / N - 0.5) * wide for k in (i, i + 1)); sag = lambda k: 0.03 * math.sin(k * 1.9 + x)
                box(name, ((a + b) / 2, y + out + sag(i) * 0.4, z - fall / 2 + sag(i)), (wide / N * 1.04, 0.07 + 0.02 * math.sin(i * 2.2), fall))
        box(name, (x, y, z + 0.03), (wide, 0.23, 0.09))
        if chance(0.6): box('Cloth white', (x, y - 0.135, z - 0.11), (wide * 0.98, 0.02, 0.2))        # its sheet folded back
        for s in (-0.3, 0.3): box('Tub blue', (x + s * wide, y, z + 0.05), (0.05, 0.27, 0.1))         # and pegs as big as hands

    WEAR = ('Cloth white', 'Cloth white', 'Cloth navy', 'Cloth red', 'Cloth pink', 'Cloth grey', 'Cloth blue', 'Cloth mustard', 'Cloth black', 'Cloth green')
    def washing(x0, x1, y, z):
        rod('Steel', (x0, y, z), (x1, y, z), 0.018, 6); x = x0 + 0.12; bare = random.choice((0.05, 0.25, 0.55))      # washday, or the last few things
        while x < x1 - 0.55:
            if chance(bare): x += dice(0.2, 0.7); continue
            r = random.random()
            if r < 0.42: rod('Frame', (x + 0.03, y, z - 0.1), (x + 0.47, y, z - 0.1), 0.012, 4); cloth(random.choice(WEAR), x + 0.25, y, z - 0.1, 0.46, dice(0.55, 0.72), True); x += dice(0.52, 0.66)
            elif r < 0.68:                                              # trousers, by the waist
                name = random.choice(('Cloth black', 'Cloth navy', 'Cloth grey', 'Cloth blue')); long = dice(0.7, 0.95)
                cloth(name, x + 0.2, y, z, 0.38, 0.28); cloth(name, x + 0.10, y, z - 0.26, 0.16, long - 0.26); cloth(name, x + 0.30, y, z - 0.26, 0.16, long - 0.3); x += 0.46
            elif r < 0.88: cloth(random.choice(WEAR), x + 0.17, y, z, 0.33, dice(0.6, 0.85)); x += 0.4
            else:                                                       # small things pegged to a square frame
                for a in range(4): rod('Tub blue', (x + (a % 2) * 0.45 if a < 2 else x, y - 0.13 if a < 2 else y - 0.13 + (a - 2) * 0.26, z - 0.28), (x + (a % 2) * 0.45 if a < 2 else x + 0.45, y + 0.13 if a < 2 else y - 0.13 + (a - 2) * 0.26, z - 0.28), 0.011, 4)
                rod('Frame', (x + 0.22, y, z), (x + 0.22, y, z - 0.28), 0.008, 3)
                for k in range(6): cloth(random.choice(WEAR), x + 0.04 + k * 0.075, y + dice(-0.12, 0.12), z - 0.29, 0.07, dice(0.16, 0.3))
                x += 0.6

    def rail(x0, x1, y, z, tall, name, gap=0.11):
        for at in (z + 0.06, z + tall): rod(name, (x0, y, at), (x1, y, at), 0.022, 4)
        for k in range(int((x1 - x0) / gap) + 1): rod(name, (x0 + k * gap, y, z + 0.06), (x0 + k * gap, y, z + tall), 0.010, 4)

    def deck(x, wide, front, floor, top, legs):
        out, rust = 1.35, random.choice(('Rail', 'Rail', 'Steel')); x0, x1, y = x - wide / 2, x + wide / 2, front - 1.35
        box(random.choice(('Block', 'Coping', 'Tin grey')), (x, front - out / 2, floor - 0.11), (wide, out, 0.24))
        rail(x0 + 0.04, x1 - 0.04, y + 0.04, floor, 1.0, rust)
        for s in (x0 + 0.04, x1 - 0.04):
            rod(rust, (s, y + 0.04, floor + 1.0), (s, front, floor + 1.0), 0.022, 4); rod(rust, (s, y + 0.04, 0.2 if legs else floor), (s, y + 0.04, top - 0.27), 0.038, 6)
            for k in range(1, 10): rod(rust, (s, y + 0.04 + k * 0.13, floor), (s, y + 0.04 + k * 0.13, floor + 1.0), 0.010, 4)
        # Rafters, and clear sheet gone cloudy over them.
        for k in range(int(wide / 0.6) + 1): rod(rust, (x0 + 0.04 + k * 0.6, front, top), (x0 + 0.04 + k * 0.6, y - 0.12, top - 0.28), 0.02, 4)
        rod(rust, (x0, y + 0.02, top - 0.27), (x1, y + 0.02, top - 0.27), 0.028, 4); ribs = int((wide + 0.2) / 0.075); at = lambda k: x0 - 0.1 + k * (wide + 0.2) / ribs
        for k in range(ribs):
            lift = lambda n: 0.018 if n % 2 else 0.0
            sheet('Clear sheet', [(at(k), y - 0.16, top - 0.265 + lift(k)), (at(k + 1), y - 0.16, top - 0.265 + lift(k + 1)), (at(k + 1), front, top + 0.03 + lift(k + 1)), (at(k), front, top + 0.03 + lift(k))])
        split = x0 + wide * dice(0.3, 0.5); washing(split, x1 - 0.1, y + 0.32, top - 0.42); washing(x0 + 0.2, x1 - 0.2, y + 0.72, top - 0.36)
        cooler(x0 + 0.62, front - 0.35, floor, 1.2)
        for k in range(random.randint(2, 4)):          # tubs, a basket, a bin
            name, at_x, tall = random.choice(('Tub', 'Tub blue', 'Tub pink', 'Plastic')), dice(x0 + 1.2, x1 - 0.4), dice(0.22, 0.5); box(name, (at_x, y + 0.36, floor + tall / 2), (dice(0.3, 0.6), 0.36, tall)); box('Duct', (at_x, y + 0.36, floor + tall), (0.62 * dice(0.6, 1), 0.38, 0.025))
        bedding(dice(x0 + 0.9, x0 + wide * 0.45), y + 0.04, floor + 1.0, dice(0.95, 1.25), dice(0.7, 0.85))

    def dish(x, y, z):
        """A satellite dish, 45 cm, to the south-west and up, as every one in Japan."""
        rod('Steel', (x, y, z), (x, y - 0.22, z + 0.04), 0.02, 5); aim = (home.to_3x3().inverted() @ Vector((-0.45, -0.62, 0.64))).normalized(); aim = kit['turned'].to_3x3().inverted() @ (home.to_3x3() @ aim)
        c = Vector((x, y - 0.24, z + 0.08)); rod('Plastic', c, c + aim * 0.03, 0.235, 18); rod('Duct', c + aim * 0.028, c + aim * 0.036, 0.19, 18); tip = c + aim * 0.30 - Vector((0, 0, 0.09)); rod('Dark', c - Vector((0, 0, 0.2)), tip, 0.010, 4); box('Plastic', tip[:], (0.07, 0.09, 0.07))

    def cable(points, r=0.017, name='Duct'):
        for a, b in zip(points, points[1:]):
            last = Vector(a); a, b = Vector(a), Vector(b); level = abs(a.z - b.z) < 0.6 and (a - b).length > 1.5
            for k in range(1, 7 if level else 2): q = a.lerp(b, k / (6 if level else 1)); q.z -= 0.06 * math.sin(math.pi * k / 6) if level else 0; rod(name, last, q, r, 5); last = q

    # No blank walls: a kitchen's window and a bathroom's in one that has none.
    for facing, a in sides:
        kit['turned'] = home @ Matrix.Rotation(a * math.pi / 2, 4, 'Z'); inside = kit['turned'].inverted(); long, deep = (w, d) if a % 2 == 0 else (d, w)
        if facing < 0.18 or any(t[0] == a for t in taken) or any(abs((inside @ m @ Vector((x, y, z))).y + deep / 2) < 0.12 for m, x, y, z, *_ in panes): continue
        s = random.choice((-1, 1)); kit['window'](s * long * 0.22, -deep / 2, 1.85, 1.6, 0.95, random.choice(('dark', 'dark', 'Lit amber', 'Lit warm')), chance(0.5))
        if long > 4.5: kit['window'](-s * long * 0.24, -deep / 2, 1.95, 0.7, 0.7, 'dark', True)

    for rank, (facing, a) in enumerate(sides):
        if facing < 0.18: break
        kit['turned'] = home @ Matrix.Rotation(a * math.pi / 2, 4, 'Z'); inside = kit['turned'].inverted()
        long, deep = (w, d) if a % 2 == 0 else (d, w); front = -deep / 2; used = [t[1:] for t in taken if t[0] == a]; mine = []
        for matrix, x, y, z, ww, hh, state in panes:
            at = inside @ matrix @ Vector((x, y, z))
            if abs(at.y - front) < 0.12 and abs(at.x) < long / 2: mine.append((at.x, at.z, ww, hh, state)); used.append((at.x - ww / 2 - 0.06, at.x + ww / 2 + 0.06, at.z - hh / 2 - 0.12, at.z + hh / 2 + 0.3))
        clear = lambda x0, x1, z0, z1: all(x1 < u[0] or x0 > u[1] or z1 < u[2] or z0 > u[3] for u in used)
        def spot(wide, z0, z1):
            for _ in range(50):
                x = dice(-long / 2 + wide / 2 + 0.2, long / 2 - wide / 2 - 0.2)
                if clear(x - wide / 2, x + wide / 2, z0, z1): used.append((x - wide / 2, x + wide / 2, z0, z1)); return x
        upper, sill = floors > 1, 0.42
        decked = None
        if upper and rank == 0 and not (balcony and a == 0) and chance(0.95 if near else 0.6):
            wide = min(long * dice(0.5, 0.62), 5.6); x = random.choice((-1, 1)) * (long - wide) / 2 * dice(0.5, 0.9); floor = 3.42 if skirt else 3.02
            deck(x, wide, front, floor, high - 0.42, not skirt); decked = (x - wide / 2, x + wide / 2); used.append((*decked, floor - 0.3, high))
            if skirt: 
                for s in (x - wide / 2 + 0.1, x + wide / 2 - 0.1): rod('Rail', (s, front - 1.25, 2.75), (s, front - 1.25, floor), 0.04, 5)
        for x, z, ww, hh, state in mine:
            covered = decked and decked[0] < x < decked[1] and z > 3
            if state == 'dark' and chance(0.7):       # lace or a curtain half across, sometimes both
                s = random.choice((-1, 1)); part = ww * dice(0.3, 0.62); x0 = x + s * (ww / 2 - 0.05); x1 = x0 - s * part; name = random.choice(('Lace', 'Lace', 'Curtain'))
                for k in range(8): p, q = (x0 + (x1 - x0) * n / 8 for n in (k, k + 1)); sheet(name, [(min(p, q), front - 0.049 - 0.008 * (k % 2), z - hh / 2 + 0.04), (max(p, q), front - 0.049 - 0.008 * ((k + 1) % 2), z - hh / 2 + 0.04), (max(p, q), front - 0.049, z + hh / 2 - 0.03), (min(p, q), front - 0.049, z + hh / 2 - 0.03)])
            if covered: continue
            if ww > 1 and chance(0.3):          # a reed blind let down outside, never quite to one level
                fall, lean = hh * dice(0.55, 1.05), dice(-0.05, 0.05)
                for i in range(int(fall / 0.045)): rod('Reed', (x - ww * 0.47, front - 0.2, z + hh / 2 + 0.05 - i * 0.045 + lean), (x + ww * 0.43, front - 0.2, z + hh / 2 + 0.05 - i * 0.045 - lean), 0.020, 4)
                continue
            if z > 3 and ww > 1 and state != 'shut' and chance(0.75):          # a rail under the window, and what's aired on it
                y, low = front - 0.32, z - hh / 2 - 0.08; rail(x - ww / 2 - 0.08, x + ww / 2 + 0.08, y, low, 0.62, random.choice(('Rail', 'Steel')))
                for s in (-1, 1): rod('Rail', (x + s * (ww / 2 + 0.08), front, low + 0.62), (x + s * (ww / 2 + 0.08), y, low + 0.62), 0.018, 4)
                if chance(0.6): bedding(x + dice(-0.2, 0.2), y, low + 0.62, dice(0.85, 1.1), dice(0.6, 0.8))
                else: washing(x - ww / 2 - 0.05, x + ww / 2 + 0.15, front - 0.5, z + hh / 2 + 0.02); [rod('Steel', (x + s * ww * 0.45, front, z + hh / 2 + 0.05), (x + s * ww * 0.45, front - 0.55, z + hh / 2 + 0.02), 0.014, 4) for s in (-1, 1)]
            elif ww < 1 or z < 3 and hh < 1.3 and chance(0.6):             # bars
                for k in range(int(ww / 0.11) + 1): rod('Frame dark', (x - ww / 2 + k * 0.11, front - 0.15, z - hh / 2 - 0.05), (x - ww / 2 + k * 0.11, front - 0.15, z + hh / 2 + 0.05), 0.011, 4)
                for t in (-1, 1): box('Frame dark', (x, front - 0.12, z + t * (hh / 2 + 0.04)), (ww + 0.1, 0.09, 0.03))
            if chance(0.35): sheet('Tin', [(x - ww / 2 - 0.2, front - 0.62, z + hh / 2 + 0.14), (x + ww / 2 + 0.2, front - 0.62, z + hh / 2 + 0.14), (x + ww / 2 + 0.2, front, z + hh / 2 + 0.34), (x - ww / 2 - 0.2, front, z + hh / 2 + 0.34)]); box('Rail', (x, front - 0.62, z + hh / 2 + 0.12), (ww + 0.4, 0.03, 0.06))
            elif hh > 1.5 and clear(x + ww / 2 + 0.12, x + ww / 2 + 0.95, z - 0.4, z + 0.4): box('Tin grey', (x + ww / 2 + 0.5, front - 0.09, z), (0.78, 0.17, hh + 0.12)); used.append((x + ww / 2 + 0.1, x + ww / 2 + 0.92, z - hh / 2, z + hh / 2))     # where its shutters slide away
        # Coolers: upstairs on brackets, or standing on the lower roof; downstairs on the ground.
        for z, hung in ((3.35, not skirt),) * (upper and (2 if near else 1)) + ((sill, False),) * (0 if shed else 2):
            x = spot(1.25, z, z + 1.7)
            if x is not None: 
                cooler(x - 0.1, front - (0 if hung or z < 1 else 0.3), z + (0.1 if z > 1 else 0), dice(0.9, 1.5), hung)
                if z < 1 and chance(0.4) and clear(x - 0.62, x + 0.62, 2.13, 2.3) | (floors == 1):      # another over it, on a steel frame
                    cooler(x - 0.1, front, z + 0.78, 0.7)
                    for s in (-0.42, 0.42): rod('Steel', (x - 0.1 + s, front - 0.36, 0.1), (x - 0.1 + s, front - 0.36, z + 1.42), 0.02, 4); rod('Steel', (x - 0.1 + s, front - 0.36, z + 0.76), (x - 0.1 + s, front, z + 0.76), 0.02, 4)
        # The meter, its cable from the eave, others looped off along the wall.
        x = None if shed else spot(0.5, 1.4, 2.6)
        if x is not None:
            box('Shutter', (x, front - 0.07, 1.95), (0.34, 0.12, 0.62)); box('Dark', (x, front - 0.14, 2.0), (0.2, 0.05, 0.3)); rod('Glass', (x, front - 0.15, 2.03), (x, front - 0.20, 2.03), 0.08, 12)
            top = high - 0.45; cable([(x + 0.1, front - 0.05, 2.25), (x + 0.1, front - 0.05, 2.72 if skirt else top)]); far = -long / 2 + 0.15 if x > 0 else long / 2 - 0.15
            cable([(x + 0.1, front - 0.05, 2.7), (far, front - 0.05, 2.78), (far, front - 0.05, 1.2)], 0.022)
            if upper: cable([(x + 0.1, front - 0.05, top), (far, front - 0.05, top + 0.08)], 0.014)
        x = None if shed else spot(0.62, 0.8, 2.0)     # the gas water heater, and its pipes
        if x is not None:
            box('Plastic', (x, front - 0.12, 1.45), (0.47, 0.23, 0.70)); box('Dark', (x, front - 0.24, 1.70), (0.24, 0.012, 0.07)); box('Duct', (x, front - 0.10, 0.95), (0.40, 0.14, 0.3))
            for k in (-0.12, 0, 0.12): rod('Steel', (x + k, front - 0.08, 0.3), (x + k, front - 0.08, 0.85), 0.017, 5)
            x = spot(0.9, 0, 1.4)
            if x is not None: cylinders(kit, x, front)
        for z in (5.0, 5.0, 2.45) if upper else (2.45, 2.45):                          # vents, a hood on each
            x = spot(0.3, z - 0.15, z + 0.15)
            if x is not None: rod('Steel', (x, front, z), (x, front - 0.11, z), 0.085, 12); rod('Dark', (x, front - 0.10, z - 0.02), (x, front - 0.115, z - 0.02), 0.06, 10); sheet('Stain', [(x - 0.1, front - 0.012, z - 1.1), (x + 0.1, front - 0.012, z - 1.1), (x + 0.07, front - 0.012, z), (x - 0.07, front - 0.012, z)])
        age(kit, long, front, high, used, near, high - (0.35 if roofed else 0.2), chance(0.6))
        if not shed and (rank == 0 or chance(0.4)):
            z = high - 1.0; x = spot(0.6, z - 0.3, z + 0.4)
            if x is not None: dish(x, front, z); cable([(x, front - 0.03, z), (x + 0.05, front - 0.03, z - 1.3)], 0.010, 'Dark')

    if not roofed: kit['turned'] = home; random.setstate(before); return
    # On the roof, on whichever long slope is seen: the sun-warmed water heater, or panels; rows of snow stops.
    kit['turned'] = home; a = 0 if dict((s, f) for f, s in sides)[0] > dict((s, f) for f, s in sides)[2] else 2
    kit['turned'] = home @ Matrix.Rotation(a * math.pi / 2, 4, 'Z'); Y = d / 2 + eave; ridge = w / 2 + eave - (0 if gable else Y); base = high - eave * pitch * 0.4
    tilt = math.atan(pitch); on = lambda x, up, off=0.0: Vector((x, -Y + up * Y - off * math.sin(tilt), base + up * Y * pitch + off * math.cos(tilt)))
    def panel(name, x0, x1, u0, u1, off): sheet(name, [on(x0, u0, off), on(x1, u0, off), on(x1, u1, off), on(x0, u1, off)])
    for up in (0.16, 0.30):
        reach = ridge + (1 - up) * (0 if gable else Y) - 0.3
        for k in range(int(2 * reach / 0.45)): p = on(-reach + k * 0.45, up); rod('Rail', p, p + Vector((0, 0, 0.13)), 0.02, 4); rod('Rail', p + Vector((0, 0, 0.11)), p + Vector((0.45, 0, 0.11)), 0.012, 4)
    kind = random.random(); x = dice(-0.4, 0.4) * max(0.5, ridge)
    for _ in range(random.randint(14, 26)):                             # tiles put back that never matched, moss in the courses
        u = dice(0.05, 0.9); reach = ridge + (1 - u) * (0 if gable else Y) - 0.5; q = dice(-reach, reach); r = dice(0.15, 0.5); panel(random.choice(('Slate odd', 'Slate odd', 'Leaf', 'Rail')), q - r, q + r, u, u + random.choice((0.06, 0.06, 0.12)), dice(0.03, 0.06))
    if chance(0.2 if near else 0.3):                                   # and a tarpaulin over where it leaks, weighted down
        u, s = dice(0.12, 0.3), -1 if x > 0 else 1; c = s * max(0.6, ridge) * 0.55; N = 7
        for i in range(N):
            for k in range(4):
                p = lambda i, k: on(c - 1.5 + 3.0 * i / N + 0.1 * math.sin(k * 2.0), u + 0.42 * k / 4 + 0.015 * math.sin(i * 1.7), 0.08 + 0.045 * math.sin(i * 2.3 + k * 1.9)); sheet('Tarp', [p(i, k), p(i + 1, k), p(i + 1, k + 1), p(i, k + 1)])
        for i in range(8): p = on(c + (-1.45 if i % 2 else 1.45) * dice(0.7, 1.0), u + 0.42 * (i // 2) / 3.4, 0.15); box('Sandbag', p[:], (0.42, 0.3, 0.16), dice(-0.6, 0.6))
    if kind < 0.5:
        panel('Steel', x - 1.0, x + 1.0, 0.40, 0.78, 0.13); panel('Collector', x - 0.95, x - 0.02, 0.41, 0.76, 0.145); panel('Collector', x + 0.02, x + 0.95, 0.41, 0.76, 0.145)
        for s in (-1, 1): rod('Steel', on(x + s, 0.40, 0.06), on(x + s, 0.80, 0.06), 0.05, 4)
        p = on(x, 0.80, 0.30); rod('Steel', p - Vector((1.08, 0, 0)), p + Vector((1.08, 0, 0)), 0.23, 16)
        for s in (-1.05, 1.05): rod('Rail', p + Vector((s, 0, 0)), on(x + s, 0.80), 0.02, 4); rod('Dark', p + Vector((s, 0, -0.1)), on(x + s, 0.1, 0.02), 0.014, 4)
    elif kind < 0.72:
        n = 3
        for k in range(n):
            for r in range(2): c = x + (k - (n - 1) / 2) * 1.3; panel('Steel', c - 0.64, c + 0.64, 0.38 + r * 0.24, 0.60 + r * 0.24, 0.10); panel('Collector', c - 0.61, c + 0.61, 0.387 + r * 0.24, 0.593 + r * 0.24, 0.112)
    kit['turned'] = home
    p = Vector((random.choice((-1, 1)) * dice(0.5, 0.9) * max(0.6, ridge), 0, high + rise))                    # the aerial, tall, on guys
    tip = p + Vector((0, 0, dice(2.0, 2.8))); rod('Steel', p - Vector((0, 0, 0.2)), tip, 0.024, 5)
    for g in ((1.4, 0.9), (-1.4, 0.9), (1.4, -0.9), (-1.4, -0.9)): rod('Dark', p + Vector((0, 0, 1.4)), p + Vector((g[0] * 0.8, g[1], -0.9 * pitch)), 0.007, 3)
    for low, n, reach in ((0.12, 10, 0.16), (0.65, 6, 0.42)):
        boom = Vector((0.8, 0.3, 0)); c = tip - Vector((0, 0, low)); rod('Steel', c - boom * 0.9, c + boom * 0.9, 0.013, 4); cross = Vector((-0.35, 0.94, 0)) * reach
        for k in range(n): q = c - boom * 0.88 + boom * 1.76 * k / (n - 1); rod('Steel', q - cross, q + cross, 0.008, 3)
    if chance(0.6):
        q = Vector((p.x * -0.6, -0.8, high + rise - 0.8 * pitch))
        if kit['layer'] != 'far' and chance(0.7): kit['flues'].append((kit['layer'], [round(v, 2) for v in home @ (q + Vector((0, 0, 1.0)))]))
        rod('Steel', q - Vector((0, 0, 0.2)), q + Vector((0, 0, 0.8)), 0.06, 8); rod('Dark', q + Vector((0, 0, 0.8)), q + Vector((0, 0, 0.95)), 0.10, 8)   # a stove's flue
    kit['turned'] = home; random.setstate(before)
