# People, motion and sound

## People

Faces and hands are the hardest thing to fake, and sculpting them from code rarely works. Start from a realistic base such as MetaHuman (needs Unreal; check Epic's licence before sharing the result), then improve it. A default figure still looks plastic.

Spend effort on what the camera sees. In a first-person shot that is the hands:
- scanned skin colour, roughness and normal maps
- veins, knuckle creases, nails with their own gloss
- fine arm hair, which catches light at the edges
- subsurface scattering at real scale
- colour variation: redder knuckles and fingertips

Build the rest of the body too; shadows, reflections and a glance down reveal missing parts. If a convincing person is out of reach, frame around it: silhouette, back view, gloves, shallow focus, darkness.

Do not build a recognisable real person's likeness.

## Motion

[Kimodo](https://github.com/nv-tlabs/kimodo) (NVIDIA, open source) turns text plus constraints into body motion:

```bash
TEXT_ENCODER_DEVICE=cpu kimodo_gen "a person walks forward, slips and falls onto their back" --duration 6 --num_samples 4
```

- Needs about 17 GB of GPU memory, or under 3 GB with the text encoder on the CPU as above. Mainly developed on Linux with NVIDIA cards. Each model has its own licence.
- Generate several samples and pick one.
- Output is an NPZ with joint positions and rotations, plus `foot_contacts`: heel and toe contact for every frame. Retarget it to your rig, and use the contacts to lock feet to the floor and to time footsteps.
- Hands and fingers need separate posing. Check that wrists turn the way a real wrist can.

Without it, use motion capture libraries, checking each licence.

Review motion in the clay pass. Look for sliding feet, sudden speed changes, joints popping, and limbs through objects. Real movement has anticipation, overlap and settling; small idle actions such as breathing and weight shifts matter as much as the main one.

## Sound

Sound does a lot for believability. Because the scene is code, every event time is known, so export a list instead of guessing:

```python
events = [{"t": frame / fps, "type": "footstep", "foot": "left", "surface": "wet wood", "strength": 0.7}]
```

1. Collect real recordings: freesound.org (filter to CC0, or credit), Sonniss GDC bundles. Track licences.
2. Work in layers: breath, footsteps, clothing, room, weather, one-off events. Layers can be split between agents.
3. Match the *specific* source. In the video, the first footsteps sounded like shoes on a barefoot man, and the scream like a different person.
4. Vary each repeat: a different recording, slight pitch and level change.
5. Give everything the same room: shared reverb, and a constant quiet background.
6. Mix under picture and revise. You cannot hear it, so check levels and timing numerically and ask the user to listen.
