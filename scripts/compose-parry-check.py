# Usage: python3 scripts/compose-parry-check.py public/models/fighter/clips.json
# Run it again after rebuilding clips.json with build-fighter-clips.mjs.
"""Builds the 'parry-check' clip: parry arms/torso from Mixamo "Body Block" + lead shin check legs.
The old parry-check clip only moved the arms, so the 'check' never lifted the knee."""
import json, sys, math
path = sys.argv[1]
data = json.load(open(path))
clips = data['clips']
block, check = clips['parry-check'], clips['shin-check']
DUR = check['duration']
FPS = 30
WINDOW_START = 0.70  # block arm action runs ~0.86-2.06 s, peak ~1.29 s -> lands mid shin-check hold

def sample(track, t):
    times, vals = track['times'], track['values']
    n = len(vals) // len(times)
    if t <= times[0]: return vals[:n]
    if t >= times[-1]: return vals[-n:]
    i = 0
    while times[i + 1] < t: i += 1
    a, b = vals[i*n:(i+1)*n], vals[(i+1)*n:(i+2)*n]
    f = (t - times[i]) / (times[i+1] - times[i])
    if track['type'] == 'quaternion':
        if sum(x*y for x, y in zip(a, b)) < 0: b = [-x for x in b]
        q = [x + (y - x) * f for x, y in zip(a, b)]
        m = math.sqrt(sum(x*x for x in q)); return [x / m for x in q]
    return [x + (y - x) * f for x, y in zip(a, b)]

def qmul(a, b):
    ax, ay, az, aw = a; bx, by, bz, bw = b
    return [aw*bx+ax*bw+ay*bz-az*by, aw*by-ax*bz+ay*bw+az*bx, aw*bz+ax*by-ay*bx+az*bw, aw*bw-ax*bx-ay*by-az*bz]
def qinv(q): return [-q[0], -q[1], -q[2], q[3]]

btr = {t['name']: t for t in block['tracks']}
ctr = {t['name']: t for t in check['tracks']}
LOWER = ('Hips', 'LeftUpLeg', 'LeftLeg', 'LeftFoot', 'LeftToeBase', 'RightUpLeg', 'RightLeg', 'RightFoot', 'RightToeBase')
def is_lower(name): return any(name == f'mixamorig{b}.{p}' for b in LOWER for p in ('quaternion', 'position'))

frames = int(round(DUR * FPS))
times = [round(min(DUR, i / FPS), 4) for i in range(frames + 1)]
tracks = []
for name in [t['name'] for t in check['tracks']]:
    src = ctr[name]
    if is_lower(name):
        tracks.append(src); continue
    if name not in btr:
        tracks.append(src); continue
    vals = []
    for t in times:
        v = sample(btr[name], WINDOW_START + t)
        if name == 'mixamorigSpine.quaternion':
            # Keep the parry torso's world orientation even though the hips now come from the check.
            hb = sample(btr['mixamorigHips.quaternion'], WINDOW_START + t)
            hc = sample(ctr['mixamorigHips.quaternion'], t)
            v = qmul(qinv(hc), qmul(hb, v))
        vals.extend(round(x, 3) for x in v)
    tracks.append({'name': name, 'times': times, 'values': vals, 'type': btr[name]['type']})

clips['parry-check'] = {**block, 'duration': DUR, 'tracks': tracks}
# Keep the file's compact formatting (no spaces), as written by scripts/build-fighter-clips.mjs.
open(path, 'w').write(json.dumps(data, separators=(',', ':')))
print('parry-check rebuilt:', len(tracks), 'tracks,', round(DUR, 2), 's')
