"""Build renderer/data/cultist.json: the Cultist Circle's unique (fixed) sacrifices, from SPT's hideout config, which
mirrors the game's (github.com/sp-tarkov/server-csharp, Libraries/SPTarkov.Server.Assets/SPT_Data).

  git clone --depth 1 --filter=blob:none --sparse https://github.com/sp-tarkov/server-csharp /tmp/spt
  (cd /tmp/spt && git sparse-checkout set --no-cone '**/configs/hideout.json' '**/database/locales/global/en.json')
  python3 scripts/cultist.py /tmp/spt/Libraries/SPTarkov.Server.Assets/SPT_Data

Recipes with the same sacrifice are merged, their rewards kept as alternatives (the game picks one). English names
are stored as a fallback; the app shows names from its own item data when it has them.
"""
import json
import os
import sys
from collections import Counter

base = sys.argv[1]
cfg = json.load(open(os.path.join(base, 'configs', 'hideout.json')))['cultistCircle']['directRewards']
loc = json.load(open(os.path.join(base, 'database', 'locales', 'global', 'en.json')))
name = lambda i: loc.get(i + ' Name', i)

out, by_input = [], {}
for r in cfg:
    need = sorted(Counter(r['requiredItems']).items())
    give = sorted(Counter(r['reward']).items())
    key = json.dumps(need)
    if key in by_input:
        by_input[key]['out'].append([[i, n] for i, n in give])
        continue
    row = {'in': [[i, n] for i, n in need], 'out': [[[i, n] for i, n in give]], 't': r['craftTimeSeconds'], 'rep': bool(r.get('repeatable'))}
    by_input[key] = row
    out.append(row)

names = {i: name(i) for row in out for i, _ in row['in'] + [x for alt in row['out'] for x in alt]}
dst = os.path.join(os.path.dirname(__file__), '..', 'renderer', 'data', 'cultist.json')
json.dump({'recipes': out, 'names': names}, open(dst, 'w'), indent=1, ensure_ascii=False)
print(f'{len(out)} recipes ({len(cfg)} rows)')
