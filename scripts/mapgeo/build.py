"""Builds renderer/data/mapgeo.json (map edge + building outlines used on the Admin > Buildings page) from
Tarkov.dev's SVG maps (github.com/the-hideout/tarkov-dev-svg-maps) and map settings (github.com/the-hideout/tarkov-dev,
src/data/maps.json).

  git clone --depth 1 https://github.com/the-hideout/tarkov-dev-svg-maps /tmp/svgm
  git clone --depth 1 --filter=blob:none --sparse https://github.com/the-hideout/tarkov-dev /tmp/tdv && (cd /tmp/tdv && git sparse-checkout set src/data)
  python3 scripts/mapgeo/build.py /tmp/svgm /tmp/tdv/src/data/maps.json

Maps already in the file are KEPT AS THEY ARE: line-ups saved on the Buildings page refer to buildings by name and
to edge corners by number, so changing them would orphan saved placements. Only maps missing from the file are added
(pass --replace MAP to rebuild one on purpose).
"""
import sys, os, json, math
sys.path.insert(0, os.path.dirname(__file__))
from svgpts import etree, layer

# per map: svg file, orientation of the svg on the map's bounds (swap axes, flip u, flip v; checked by where
# Tarkov.dev's labels land), the layer whose largest shape is the map edge, and the layers rooms/buildings come from
MAPS = {
    'factory': dict(svg='Factory', orient=(True, True, False), edge='Floor', rooms=['Building', 'Ledge'], skip={'Hole', 'Sinks'}),
}

def area(p): return abs(sum(p[i][0]*p[(i+1) % len(p)][1]-p[(i+1) % len(p)][0]*p[i][1] for i in range(len(p))))/2
def inside(pt, poly):
    x, y = pt; c = False; n = len(poly)
    for i in range(n):
        x1, y1 = poly[i]; x2, y2 = poly[(i+1) % n]
        if (y1 > y) != (y2 > y) and x < (x2-x1)*(y-y1)/(y2-y1+1e-12)+x1: c = not c
    return c
def dp(pts, eps):  # Douglas-Peucker
    if len(pts) < 3: return pts
    a, b = pts[0], pts[-1]; dx, dy = b[0]-a[0], b[1]-a[1]; L = math.hypot(dx, dy) or 1e-9
    d = [abs(dy*(p[0]-a[0])-dx*(p[1]-a[1]))/L for p in pts[1:-1]]; i = max(range(len(d)), key=d.__getitem__)
    if d[i] > eps: return dp(pts[:i+2], eps)[:-1]+dp(pts[i+1:], eps)
    return [a, b]
def hull(P):
    P = sorted(set(P))
    if len(P) < 3: return P
    def cr(o, a, b): return (a[0]-o[0])*(b[1]-o[1])-(a[1]-o[1])*(b[0]-o[0])
    lo, up = [], []
    for p in P:
        while len(lo) >= 2 and cr(lo[-2], lo[-1], p) <= 0: lo.pop()
        lo.append(p)
    for p in reversed(P):
        while len(up) >= 2 and cr(up[-2], up[-1], p) <= 0: up.pop()
        up.append(p)
    return lo[:-1]+up[:-1]
def min_rect(P):  # smallest rotated rectangle around the points
    H = hull(P); best = None
    for i in range(len(H)):
        a, b = H[i], H[(i+1) % len(H)]; t = math.atan2(b[1]-a[1], b[0]-a[0]); c, s = math.cos(t), math.sin(t)
        R = [(c*x+s*y, -s*x+c*y) for x, y in H]; x0, x1 = min(r[0] for r in R), max(r[0] for r in R); y0, y1 = min(r[1] for r in R), max(r[1] for r in R)
        A = (x1-x0)*(y1-y0)
        if best is None or A < best[0]: best = (A, [(c*x-s*y, s*x+c*y) for x, y in [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]])
    return best[1]
def mapfn(vb, bounds, orient):
    (x1, z1), (x2, z2) = bounds; swap, fu, fv = orient
    def f(p):
        u = (p[0]-vb[0])/vb[2]; v = (p[1]-vb[1])/vb[3]
        if fu: u = 1-u
        if fv: v = 1-v
        if swap: u, v = v, u
        return (x1+(x2-x1)*u, z1+(z2-z1)*v)
    return f
def r1(p): return [round(p[0], 1), round(p[1], 1)]

def build(key, cfg, svgdir, mj):
    mp = next(m for mm in mj for m in mm['maps'] if m['key'] == key and m.get('projection') == 'interactive')
    root = etree.parse(os.path.join(svgdir, cfg['svg']+'.svg')).getroot(); vb = [float(x) for x in root.get('viewBox').split()]
    f = mapfn(vb, mp['bounds'], cfg['orient'])
    edge = max(([f(p) for p in ps] for ps, c in layer(root, cfg['edge']) if len(ps) >= 3), key=area)
    span = max(max(q[0] for q in edge)-min(q[0] for q in edge), max(q[1] for q in edge)-min(q[1] for q in edge))
    # a closed outline: split it at its two farthest-apart points and simplify each half
    j = max(range(len(edge)), key=lambda k: math.hypot(edge[k][0]-edge[0][0], edge[k][1]-edge[0][1]))
    line = dp(edge[:j+1], span*0.006)[:-1]+dp(edge[j:]+[edge[0]], span*0.006)[:-1]
    # edge corners to drag: the outline's sharpest outward corners, spread out, at most 8
    H = set(map(tuple, hull(line))); turn = []
    for i, p in enumerate(line):
        if tuple(p) not in H: continue
        a, b = line[i-1], line[(i+1) % len(line)]; v1 = (p[0]-a[0], p[1]-a[1]); v2 = (b[0]-p[0], b[1]-p[1])
        ang = abs(math.atan2(v1[0]*v2[1]-v1[1]*v2[0], v1[0]*v2[0]+v1[1]*v2[1])); turn.append((ang, p))
    corners = []
    for ang, p in sorted(turn, reverse=True):
        if all(math.hypot(p[0]-q[0], p[1]-q[1]) > span*0.18 for q in corners): corners.append(p)
        if len(corners) == 8: break
    # buildings and rooms: each Tarkov.dev label, the smallest shape around it, as a rectangle
    shapes = [[f(p) for p in ps] for l in cfg['rooms'] for ps, c in layer(root, l) if len(ps) >= 3]
    # closed structures (buildings, ledges, upper floors) named after the Tarkov.dev label inside them
    labs = [(l['text'], tuple(l['position'])) for l in mp.get('labels', []) if l['text'] not in cfg.get('skip', ())]
    blds = {}
    for g in sorted(shapes, key=area, reverse=True):
        if not 30 < area(g) < 0.25*area(edge): continue
        cx, cz = sum(q[0] for q in g)/len(g), sum(q[1] for q in g)/len(g)
        near = sorted(((math.hypot(cx-p[0], cz-p[1]) if not inside(p, g) else 0, n) for n, p in labs if n not in blds))
        if not near or near[0][0] > 0: continue  # the label must sit inside the shape
        rect = min_rect(g)
        if any(min_rect_eq(rect, r) for r in blds.values()): continue
        blds[near[0][1]] = [r1(p) for p in rect]
    return {'closed': True, 'lines': [[r1(p) for p in line]], 'edge': [r1(p) for p in corners], 'corners': blds}
def min_rect_eq(a, b): return all(math.hypot(p[0]-q[0], p[1]-q[1]) < 1.5 for p, q in zip(sorted(map(tuple, a)), sorted(map(tuple, b))))

if __name__ == '__main__':
    svgdir, mjf = sys.argv[1], sys.argv[2]; replace = set(sys.argv[sys.argv.index('--replace')+1:]) if '--replace' in sys.argv else set()
    out = os.path.join(os.path.dirname(__file__), '..', '..', 'renderer', 'data', 'mapgeo.json')
    G = json.load(open(out)); mj = json.load(open(mjf))
    for key, cfg in MAPS.items():
        if key in G and key not in replace: print(key, 'kept as it is'); continue
        G[key] = build(key, cfg, svgdir, mj); g = G[key]
        print(key, 'built:', len(g['lines'][0]), 'edge points,', len(g['edge']), 'edge corners,', len(g['corners']), 'buildings:', ', '.join(g['corners']))
    json.dump(G, open(out, 'w'), separators=(',', ':'))
