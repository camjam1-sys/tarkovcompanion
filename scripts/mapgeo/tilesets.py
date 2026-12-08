"""Build renderer/data/tilesets.json from Tarkov.dev's map data (src/data/maps.json in the-hideout/tarkov-dev).

For every interactive map: its tiles (size, zoom range, one entry per floor), the coordinate transform and rotation,
and its abstract SVG map when it has one (file, base layer, the game-coordinate box it covers, and which SVG layer
each floor is). The app builds from the abstract SVG where it exists and falls back to tiles for floors it lacks.

usage: python3 scripts/mapgeo/tilesets.py path/to/maps.json
"""
import json
import os
import sys

src = sys.argv[1] if len(sys.argv) > 1 else 'maps.json'
out_path = os.path.join(os.path.dirname(__file__), '..', '..', 'renderer', 'data', 'tilesets.json')

out = {}
for group in json.load(open(src)):
    for m in group.get('maps', []):
        if m.get('projection') != 'interactive' or m['key'] in out:
            continue
        if not m.get('tilePath') and not m.get('svgPath'):
            continue
        layers = [{'n': 'Main', **({'u': m['tilePath']} if m.get('tilePath') else {}), **({'g': m['svgLayer']} if m.get('svgLayer') else {})}]
        for L in m.get('layers', []):
            row = {'n': L.get('name') or 'Layer'}
            if L.get('tilePath'):
                row['u'] = L['tilePath']
            if L.get('svgLayer'):
                row['g'] = L['svgLayer']
            if row.get('u') and row['u'] == m.get('tilePath') and not row.get('g'):
                continue  # the same tiles as the main map (Icebreaker's Infirmary)
            if 'u' in row or 'g' in row:
                layers.append(row)
        e = {'size': m.get('tileSize', 256), 'max': m.get('maxZoom', 6), 'min': m.get('minZoom', 1), 'layers': layers,
             'tf': m.get('transform') or [1, 0, 1, 0], 'rot': m.get('coordinateRotation', 0)}
        if m.get('svgPath'):
            e['svg'] = {'u': m['svgPath'], 'g': m.get('svgLayer') or '', 'b': m.get('svgBounds') or m.get('bounds')}
        out[m['key']] = e

with open(out_path, 'w') as f:
    json.dump(out, f, indent=1)
print(f'{len(out)} maps, {sum(1 for v in out.values() if "svg" in v)} with an abstract SVG')
