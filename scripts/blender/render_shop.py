"""The inside of the Lawson, for render_town.py's `shop` stage: what's seen through its windows from
across the car park. Metres, in the store's frame: the glass at y -5.05, the back wall at 4.8."""
import math, random

FLOOR, LEFT, RIGHT, FRONT, BACK, TOP = 0.28, -8.8, 8.8, -4.9, 4.8, 3.34


def furnish(kit, art):
    box, rod, sheet, add, material, prop = (kit[k] for k in ('box', 'rod', 'sheet', 'add', 'material', 'prop'))
    dice = random.uniform
    random.seed(41)
    for name, color, rough in (('Shop wall', 'd9d3c4', 0.8), ('Shop floor', 'b9b4a8', 0.16), ('Shop ceiling', 'd6d3ca', 0.9), ('Fixture', 'd3d2cd', 0.45), ('Fixture dark', '3a3b3d', 0.5), ('Steel', 'a9abad', 0.3),
                               ('Counter', 'c9b089', 0.4), ('Blue strip', '1a66b0', 0.5), ('Price rail', 'eceae2', 0.6), ('Orange tag', 'e8641b', 0.6), ('Wood', '7b5a3c', 0.6), ('Screen dark', '0d1014', 0.2), ('Crate', '2b5a9a', 0.6)):
        material(name, color, rough)
    for name, color, glow in (('Tube', 'fff1d6', 14.0), ('Cold light', 'eaf6ff', 5.0), ('Menu light', 'ffe9bf', 1.6), ('Hot light', 'ffb257', 3.2), ('Screen', '9ed0ff', 1.4), ('Exit', '3fe08a', 2.0)):
        plain(kit, name, color, glow)
    picture(kit, 'Packets', f'{art}/packets.png'); picture(kit, 'Posters', f'{art}/posters.png')

    def tile(name, across, up, k, corners):
        u, v = (k % across) / across, 1 - (k // across + 1) / up
        e = 0.03; sheet(name, corners, ((u + e / across, v + e / up), (u + (1 - e) / across, v + e / up), (u + (1 - e) / across, v + (1 - e) / up), (u + e / across, v + (1 - e) / up)))
    def packet(k, x, y, z, w, h, d, lean=0.0):
        """Its print to the front, and round the sides."""
        c, s = math.cos(lean), math.sin(lean); at = lambda u, v, t: (x + u * c - v * s, y + u * s + v * c, z + t)
        tile('Packets', 16, 8, k, [at(-w / 2, -d / 2, 0), at(w / 2, -d / 2, 0), at(w / 2, -d / 2, h), at(-w / 2, -d / 2, h)])
        for e in (-1, 1): tile('Packets', 16, 8, k, [at(e * w / 2, -d / 2, 0), at(e * w / 2, d / 2, 0), at(e * w / 2, d / 2, h), at(e * w / 2, -d / 2, h)])
        tile('Packets', 16, 8, k, [at(-w / 2, -d / 2, h), at(w / 2, -d / 2, h), at(w / 2, d / 2, h), at(-w / 2, d / 2, h)])
    def bottle(k, x, y, z, r, h):
        ring = [(math.cos(a / 8 * math.tau) * r, math.sin(a / 8 * math.tau) * r) for a in range(8)]
        for a in range(8):
            (p, q), (m, n) = ring[a], ring[(a + 1) % 8]; tile('Packets', 16, 8, k, [(x + p, y + q, z), (x + m, y + n, z), (x + m, y + n, z + h * 0.72), (x + p, y + q, z + h * 0.72)])
        rod('Price rail', (x, y, z + h * 0.72), (x, y, z + h), r * 0.42, 6)

    def stock(x0, x1, y, z, tall, bottles=False):
        """A shelf's worth, in runs of the same thing as shops have it, a few gone or knocked askew."""
        x = x0
        while x < x1 - 0.05:
            k, w, h = random.randrange(128), dice(0.075, 0.19), min(tall, dice(0.6, 1.0) * tall)
            if bottles: w = dice(0.066, 0.085); h = min(tall, dice(0.19, 0.27))
            for _ in range(random.randint(2, 7)):
                if x + w > x1: break
                if random.random() > 0.07:
                    back = dice(0, 0.02) if random.random() < 0.8 else dice(0.05, 0.16)
                    bottle(k, x + w / 2, y + back, z, w * 0.46, h) if bottles else packet(k, x + w / 2, y + 0.07 + back, z, w * 0.94, h * dice(0.97, 1), 0.13, dice(-0.06, 0.06))
                x += w
            x += dice(0, 0.03)

    # The room, its floor in big tiles.
    box('Shop floor', (0, 0, FLOOR - 0.05), (RIGHT - LEFT, BACK - FRONT, 0.1)); box('Shop ceiling', (0, 0, TOP + 0.05), (RIGHT - LEFT, BACK - FRONT, 0.1))
    for i in range(31): rod('Fixture dark', (LEFT + i * 0.6, FRONT, FLOOR), (LEFT + i * 0.6, BACK, FLOOR), 0.003, 3)
    for i in range(17): rod('Fixture dark', (LEFT, FRONT + i * 0.6, FLOOR), (RIGHT, FRONT + i * 0.6, FLOOR), 0.003, 3)
    box('Shop wall', (0, BACK + 0.05, 1.8), (RIGHT - LEFT, 0.1, 3.2)); box('Shop wall', (LEFT - 0.05, 0, 1.8), (0.1, BACK - FRONT, 3.2)); box('Shop wall', (RIGHT + 0.05, 0, 1.8), (0.1, BACK - FRONT, 3.2))
    # Tubes in rows, hung a little below the ceiling; one's dead, one's tired.
    for row, y in enumerate((-3.7, -1.5, 0.7, 2.9)):
        for i in range(7):
            x = -7.5 + i * 2.5
            box('Fixture', (x, y, TOP - 0.10), (2.2, 0.24, 0.07))
            if (row, i) != (1, 5): box('Tube', (x, y, TOP - 0.155), (2.1, 0.05, 0.035))
            else: box('Fixture dark', (x, y, TOP - 0.155), (2.1, 0.05, 0.035))
            if (row, i) != (1, 5): lamp(kit, (x, y, TOP - 0.2), (2.1, 0.12), 34, (1.0, 0.90, 0.74))

    # Along the back: tall fridges of drinks, lit from inside, under a run of signs.
    x = -8.3
    for i in range(9):
        w = 0.98; m = x + w / 2; box('Fixture dark', (m, 4.72, 1.25), (w, 0.06, 1.95)); box('Fixture', (m, 4.4, FLOOR + 0.08), (w, 0.75, 0.16))
        for s in (0.47, 0.87, 1.27, 1.67): box('Fixture', (m, 4.42, s), (w - 0.06, 0.5, 0.02)); stock(x + 0.05, x + w - 0.05, 4.24, s + 0.015, 0.33, True)
        rod('Cold light', (x + 0.03, 4.14, 0.5), (x + 0.03, 4.14, 2.1), 0.012, 6); box('Fixture dark', (x, 4.05, 1.25), (0.045, 0.05, 1.95)); box('Steel', (x + w - 0.08, 4.0, 1.2), (0.02, 0.04, 0.5))
        x += w
    box('Fixture dark', (x, 4.05, 1.25), (0.045, 0.05, 1.95)); lamp(kit, (-3.9, 4.05, 2.12), (8.6, 0.06), 46, (0.86, 0.94, 1.0))
    box('Blue strip', (-3.9, 4.02, 2.36), (8.9, 0.08, 0.26)); box('Price rail', (-3.9, 3.975, 2.36), (8.9, 0.01, 0.05))
    for i in range(10): k = random.randrange(8); tile('Posters', 4, 2, k, [(-8.1 + i * 0.92, 4.74, 2.56), (-7.62 + i * 0.92, 4.74, 2.56), (-7.62 + i * 0.92, 4.74, 3.18), (-8.1 + i * 0.92, 4.74, 3.18)])
    # The staff door, a clock over it.
    box('Fixture', (1.35, 4.76, 1.3), (0.95, 0.05, 2.05)); box('Screen dark', (1.35, 4.72, 1.75), (0.3, 0.02, 0.4)); rod('Price rail', (1.35, 4.75, 2.75), (1.35, 4.7, 2.75), 0.17, 20); box('Exit', (2.2, 4.72, 2.75), (0.42, 0.04, 0.18))

    # Open chilled cases down the left wall: rice balls, lunches, sandwiches.
    for s in (0.62, 0.98, 1.34, 1.7):
        box('Fixture', (-8.5, 0.6, s), (0.55, 6.2, 0.025)); y = -2.4
        while y < 3.6:
            k = random.randrange(128)
            for _ in range(random.randint(3, 6)): packet(k, -8.35 + dice(-.02, .02), y, s + 0.015, 0.12, dice(0.1, 0.2), 0.14, math.pi / 2); y += 0.155
    box('Fixture', (-8.5, 0.6, 2.1), (0.6, 6.3, 0.3)); lamp(kit, (-8.35, 0.6, 1.94), (0.05, 6.0), 26, (0.95, 0.97, 1.0))

    # The islands, shoulder height, ends stacked with offers.
    for y, spans in ((2.55, ((-6.9, -3.5), (-2.5, 0.7))), (0.6, ((-6.9, -3.7), (-2.6, 0.4))), (-1.4, ((-7.0, -4.3),))):
        for x0, x1 in spans:
            m, w = (x0 + x1) / 2, x1 - x0; box('Fixture', (m, y + 0.24, 0.95), (w, 0.04, 1.32)); box('Fixture', (m, y, FLOOR + 0.07), (w, 0.5, 0.14))
            for s in (0.44, 0.74, 1.03, 1.31):
                box('Fixture', (m, y + 0.02, s), (w, 0.42, 0.022)); box(random.choice(('Price rail', 'Price rail', 'Orange tag')), (m, y - 0.2, s + 0.005), (w, 0.012, 0.045)); stock(x0 + 0.02, x1 - 0.02, y - 0.17, s + 0.012, 0.25 if s < 1.3 else 0.21)
            stock(x0 + 0.02, x1 - 0.02, y + 0.12, 1.33, 0.24)
            for e in (x0 - 0.05, x1 + 0.05): box('Fixture', (e, y, 0.9), (0.04, 0.5, 1.25))
            for _ in range(int(w * 1.3)): px = dice(x0 + .2, x1 - .2); s = random.choice((0.72, 1.01, 1.29)); box(random.choice(('Orange tag', 'Price rail', 'Orange tag')), (px, y - 0.24, s + dice(-.03, .05)), (dice(.1, .2), 0.008, dice(.07, .12)))
    # Signs hung over the aisles.
    for x, y, k in ((-5.2, 1.4, 4), (-0.9, 1.5, 5), (-5.6, -0.6, 7)): box('Fixture', (x, y, 2.6), (1.1, 0.03, 0.34)); box('Blue strip', (x, y - 0.018, 2.6), (1.04, 0.01, 0.12)); [rod('Steel', (x + e, y, 2.77), (x + e, y, TOP), 0.006, 4) for e in (-.45, .45)]

    # At the window: magazines, their backs to the glass, as every one of these shops has.
    for x0, x1 in ((-8.5, -6.5), (-6.15, -4.3)):
        m, w = (x0 + x1) / 2, x1 - x0; box('Fixture', (m, -4.35, 0.72), (w, 0.04, 0.86))
        for level, s in enumerate((0.62, 0.92, 1.18)):
            x = x0 + 0.05
            while x < x1 - 0.2: packet(random.randrange(128), x + 0.1, -4.22 + level * 0.09, s, 0.2, 0.28, 0.02, dice(-.05, .05)); x += 0.215
    # The copier and the ticket machine by the door; umbrellas.
    box('Fixture', (-3.45, -3.4, 0.85), (0.75, 0.65, 1.15)); box('Fixture dark', (-3.45, -3.42, 1.46), (0.78, 0.68, 0.08)); box('Screen', (-3.3, -3.62, 1.56), (0.24, 0.05, 0.17)); box('Blue strip', (-2.75, -3.5, 1.05), (0.45, 0.45, 1.5)); box('Screen', (-2.75, -3.735, 1.5), (0.34, 0.012, 0.28))
    box('Fixture dark', (0.75, -4.45, 0.55), (0.3, 0.3, 0.55)); [rod(random.choice(('Price rail', 'Blue strip', 'Fixture dark')), (0.65 + i * .05, -4.45, 0.4), (0.66 + i * .05 + dice(-.03, .03), -4.42, 1.18), 0.014, 5) for i in range(5)]

    # The counter: tills, the hot case, oden, coffee; behind it cigarettes and the menu boards.
    box('Counter', (5.0, 0.2, 0.78), (6.4, 0.7, 1.0)); box('Fixture', (5.0, 0.2, 1.3), (6.5, 0.8, 0.05)); box('Blue strip', (5.0, -0.16, 1.12), (6.4, 0.012, 0.09))
    for i in range(5): k = i + 1; tile('Posters', 4, 2, k, [(2.2 + i * 1.2, -0.165, 0.42), (2.62 + i * 1.2, -0.165, 0.42), (2.62 + i * 1.2, -0.165, 0.98), (2.2 + i * 1.2, -0.165, 0.98)])
    for x in (3.1, 6.3): box('Fixture dark', (x, 0.2, 1.42), (0.42, 0.4, 0.2)); box('Screen dark', (x, 0.05, 1.68), (0.36, 0.04, 0.28)); box('Screen', (x, 0.026, 1.68), (0.31, 0.006, 0.23)); rod('Steel', (x, 0.1, 1.5), (x, 0.1, 1.6), 0.025, 6)
    box('Steel', (4.7, 0.2, 1.36), (1.15, 0.5, 0.08)); box('Steel', (4.7, 0.2, 1.88), (1.15, 0.5, 0.06)); box('Hot light', (4.7, 0.1, 1.83), (1.05, 0.05, 0.03)); [rod('Steel', (4.7 + a * .56, -.03, 1.38), (4.7 + a * .56, -.03, 1.88), 0.012, 4) for a in (-1, 1)]; lamp(kit, (4.7, 0.15, 1.8), (1.0, 0.2), 9, (1.0, 0.66, 0.3))
    for s in (1.42, 1.6):
        box('Steel', (4.7, 0.2, s - 0.02), (1.1, 0.4, 0.015))
        for i in range(11): rod(random.choice(('Counter', 'Wood', 'Counter')), (4.22 + i * 0.095, 0.05 + dice(-.03, .1), s), (4.24 + i * 0.095, 0.05, s + 0.055), 0.042, 7)
    box('Fixture dark', (7.4, 0.3, 1.6), (0.42, 0.45, 0.6)); box('Fixture dark', (7.95, 0.3, 1.6), (0.42, 0.45, 0.6)); box('Screen', (7.4, 0.06, 1.75), (0.2, 0.01, 0.12)); box('Wood', (5.6, 0.1, 1.4), (0.5, 0.45, 0.16))
    for i in range(9): packet(random.randrange(128), 5.35 + i * 0.075 if i < 3 else 3.5 + i * 0.09, -0.02, 1.33, 0.07, 0.1, 0.07)
    box('Fixture dark', (4.7, 3.3, 1.35), (5.2, 0.4, 2.1))
    for s in range(7): stock(2.3, 5.2, 3.02, 0.72 + s * 0.17, 0.11)
    for i in range(4):
        x = 5.65 + i * 0.62; box('Menu light', (x, 3.08, 1.55), (0.56, 0.02, 0.72)); k = (3, 0, 5, 6)[i]; tile('Posters', 4, 2, k, [(x - .25, 3.065, 1.22), (x + .25, 3.065, 1.22), (x + .25, 3.065, 1.88), (x - .25, 3.065, 1.88)])
    box('Menu light', (4.9, 3.0, 2.62), (4.6, 0.06, 0.42)); box('Blue strip', (4.9, 2.96, 2.62), (4.6, 0.01, 0.1))
    for i in range(6): box('Orange tag' if i % 3 == 0 else 'Price rail', (2.9 + i * 0.75, 2.955, 2.74), (0.5, 0.008, 0.1))
    # And the rest of it: what's taped up, hung up, stacked and not yet put away.
    def paper(x, y, z, w, h, turn=0.0):
        k = random.randrange(8); c, s = math.cos(turn) , math.sin(turn); at = lambda u, v: (x + u * c - v * s, y, z + u * s + v * c)
        tile('Posters', 4, 2, k, [at(-w / 2, -h / 2), at(w / 2, -h / 2), at(w / 2, h / 2), at(-w / 2, h / 2)])
    for x0, x1 in ((-8.5, -6.5), (-6.15, -4.3)):        # the backs of the magazine racks, to the street
        for i in range(3): paper(x0 + 0.35 + i * (x1 - x0 - 0.7) / 2 + dice(-.08, .08), -4.375, dice(0.66, 0.86), dice(.24, .34), dice(.32, .44), dice(-.05, .05))
        box('Blue strip', ((x0 + x1) / 2, -4.374, 1.08), (x1 - x0, 0.004, 0.06)); box('Price rail', ((x0 + x1) / 2, -4.373, 0.40), (x1 - x0, 0.004, 0.13))
    for i in range(5): paper(4.25 + i * 0.52, -4.008, 0.62 + dice(-.05, .05), dice(.26, .38), dice(.30, .40), dice(-.05, .05))
    for i in range(6): paper(1.62 + i * 0.34 + (0.5 if i > 2 else 0), -2.458, 0.55 + dice(-.04, .04), .24, .30, dice(-.06, .06))
    for y in (-2.6, -0.2, 2.0):                          # little flags and cards on threads from the ceiling
        for i in range(26):
            x = LEFT + 0.5 + i * 0.68 + dice(-.12, .12); z = dice(2.55, 2.85)
            if random.random() < 0.75: paper(x, y + dice(-.2, .2), z, dice(.16, .30), dice(.18, .32), dice(-.14, .14))
            else: box(random.choice(('Orange tag', 'Blue strip', 'Price rail')), (x, y, z), (dice(.2, .4), .006, dice(.12, .2)))
    for x, y in ((-3.9, -2.6), (-0.4, -2.9), (0.2, -1.2), (1.3, 1.6)):      # deliveries in the way
        for i in range(random.randint(2, 4)): box(random.choice(('Crate', 'Wood', 'Counter')), (x + dice(-.05, .05), y, FLOOR + 0.15 + i * 0.28), (0.5, 0.38, 0.26), dice(-.2, .2))
        stock(x - 0.24, x + 0.24, y - 0.12, FLOOR + 0.02 + 0.28 * 4, 0.16)
    for i in range(24): x = dice(2.0, 8.1); packet(random.randrange(128), x, dice(-.1, .12), 1.33, dice(.06, .13), dice(.08, .22), .08, dice(-.3, .3))
    for i in range(9): paper(2.4 + i * 0.66, 2.94, dice(2.12, 2.24), dice(.3, .5), dice(.2, .28), dice(-.03, .03))
    for i in range(5): box('Steel', (0.1, -4.2, 0.36 + i * 0.075), (0.44, 0.32, 0.06), dice(-.04, .04))       # baskets by the door
    # Low freezers on the right by the window, a table of stock not yet put out.
    box('Fixture', (5.3, -3.6, 0.68), (2.6, 0.8, 0.8)); box('Blue strip', (5.3, -4.005, 0.92), (2.6, 0.012, 0.12)); stock(4.05, 6.55, -3.75, 1.0, 0.16)
    for i in range(7): box(('Crate', 'Fixture', 'Wood')[i % 3], (7.5 + (i % 2) * 0.5, -3.4 + dice(-.05, .05), 0.42 + (i // 2) * 0.27), (0.46, 0.36, 0.25), dice(-.08, .08))
    for x in (1.9, 3.1): box('Fixture', (x, -2.2, 0.75), (0.8, 0.5, 0.9)); stock(x - 0.38, x + 0.38, -2.4, 1.21, 0.22); stock(x - 0.38, x + 0.38, -2.47, 0.8, 0.22)


def plain(kit, name, color, glow):
    bpy = kit['bpy']; m = bpy.data.materials.new(name); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = b.inputs['Emission Color'].default_value = (*kit['linear'](color), 1); b.inputs['Emission Strength'].default_value = glow; kit['materials'][name] = m


def picture(kit, name, path):
    bpy = kit['bpy']; m = bpy.data.materials.new(name); m.use_nodes = True; t = m.node_tree; i = t.nodes.new('ShaderNodeTexImage'); i.image = bpy.data.images.load(path)
    t.links.new(i.outputs[0], t.nodes['Principled BSDF'].inputs['Base Color']); t.nodes['Principled BSDF'].inputs['Roughness'].default_value = 0.45; kit['materials'][name] = m


def lamp(kit, at, size, watts, color):
    bpy = kit['bpy']; l = bpy.data.lights.new('Lamp', 'AREA'); l.shape = 'RECTANGLE'; l.size, l.size_y = size; l.energy = watts; l.color = color
    o = bpy.data.objects.new('Lamp', l); o.location = at; o.visible_camera = False; kit['scene'].collection.objects.link(o)
