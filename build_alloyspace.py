#!/usr/bin/env python3
"""build_alloyspace.py -- browse layer for alloys of 3 or more elements: one record per chemical system (element set),
aggregating data already on the site plus Materials Project compounds of 2 to 6 elements.

Inputs
  public/data/mpea.json   measured multi-principal-element alloys (Borg 2020, Machaka 2021; verify_mpea_data.py)
  public/data/bmg.json    measured metallic glasses (Afflerbach 2022, Morgan 2021; verify_bmg_data.py)
  public/data/expt.json   measured ternary / quaternary formation enthalpies (Kim 2017; verify_expt_data.py)
  data/raw/mp/summary_metal_n2to6.json  Materials Project summary docs with 2 to 6 elements, all in the 77-element set,
                          one release (mp_harvest_multi.py; db_version in _harvest_n2to6.log). MP's own
                          formation_energy_per_atom, energy_above_hull and is_stable are used as served; no hull is
                          recomputed here.
Outputs
  public/data/alloyspace.json  per-system aggregates (listing / filtering in the Alloy space tab)
  public/data/mpcomp.json      compact list of the MP entries (designer panel: compounds inside any element set)
verify_alloyspace.py recomputes every aggregate with a separate code path.

Phase groups of the measured alloys (rule applied to the published label, shown on the page):
  Borg microstructure: split on '+'; any of B2, L12, Laves, Sec. -> IM; exactly FCC -> FCC; exactly BCC -> BCC;
                       exactly one FCC and one BCC -> FB; anything else (two BCC, HCP-containing, 'Other') -> O.
  Machaka phases:      FCC_SS -> FCC, BCC_SS -> BCC, FCC_PLUS_BCC -> FB, Im -> IM.
  No label -> NR.
"""
import json, hashlib, re, datetime
from itertools import combinations
from pathlib import Path
HERE = Path(__file__).resolve().parent; D = HERE / 'public/data'; H = HERE.parent
ELSET = set(json.load(open(H / 'data/element_set.json'))['elements'])
FMP = H / 'data/raw/mp/summary_metal_n2to6.json'; LOG = H / 'data/raw/mp/_harvest_n2to6.log'
ORDERED = {'B2', 'L12', 'Laves', 'Sec.'}
MACH = {'FCC_SS': 'FCC', 'BCC_SS': 'BCC', 'FCC_PLUS_BCC': 'FB', 'Im': 'IM'}
GROUPS = {'FCC': 'single FCC', 'BCC': 'single BCC', 'FB': 'FCC + BCC', 'IM': 'ordered, intermetallic or secondary phase present',
          'O': 'other (two BCC, HCP-containing, "Other")', 'NR': 'phase not reported'}


def pgroup(r):
    ph = r.get('ph')
    if not ph: return 'NR'
    if r['s'] == 'M': return MACH[ph]
    t = [x.strip() for x in ph.split('+')]
    if ORDERED & set(t): return 'IM'
    if t == ['FCC']: return 'FCC'
    if t == ['BCC']: return 'BCC'
    if sorted(t) == ['BCC', 'FCC']: return 'FB'
    return 'O'


ckey = lambda c: tuple(sorted((e, round(x, 4)) for e, x in c.items()))
S = {}
def rec(k):
    if k not in S: S[k] = dict(n=len(k.split('-')))
    return S[k]

mp_ = json.load(open(D / 'mpea.json'))['rows']
for r in mp_:
    if len(r['c']) < 3: continue
    s = rec(r['k']); g = pgroup(r)
    s['m_rows'] = s.get('m_rows', 0) + 1
    s.setdefault('_mc', set()).add(ckey(r['c'])); s.setdefault('_mg', {}).setdefault(g, set()).add(ckey(r['c']))
    if any(r.get(x) is not None for x in ('HV', 'YS', 'UTS')): s['m_mech'] = s.get('m_mech', 0) + 1
for r in json.load(open(D / 'bmg.json'))['rows']:
    if len(r['c']) < 3: continue
    s = rec(r['k']); s['g_rows'] = s.get('g_rows', 0) + 1; s.setdefault('_gc', set()).add(ckey(r['c']))
    if r.get('Dmax') is not None: s['g_dmax'] = max(s.get('g_dmax', 0), r['Dmax'])
for k, v in json.load(open(D / 'expt.json'))['hfm'].items():
    rec(k)['k_n'] = len(v)

MP = json.load(open(FMP)); LIC = json.load(open(H / 'data/raw/mp/license_n2to6.json'))   # builder_meta.license per entry
assert set(LIC) == {d['material_id'] for d in MP} and set(LIC.values()) == {'BY-C'}, 'every entry must be MP licence BY-C'
dbv = re.search(r'db_version (\S+)', LOG.read_text()).group(1)
assert all(2 <= d['nelements'] <= 6 and d['nelements'] == len(d['elements']) for d in MP)
stable = {}
for d in MP:
    k = '-'.join(sorted(d['elements']))
    if d['nelements'] >= 3:
        s = rec(k); s['mp_n'] = s.get('mp_n', 0) + 1
        if d['is_stable']: s['mp_st'] = s.get('mp_st', 0) + 1
    if d['is_stable']: stable[k] = stable.get(k, 0) + 1
for k, s in S.items():
    E = k.split('-'); sub = {}
    for m in range(2, len(E) + 1):
        n = sum(stable.get('-'.join(c), 0) for c in combinations(E, m))
        if n: sub[str(m)] = n
    if sub: s['mp_sub'] = sub
    out = sorted(set(E) - ELSET)   # elements the MP download does not cover (C, P, N, S in some glasses)
    if out: s['mp_out'] = out
    if '_mc' in s:
        s['m_comps'] = len(s.pop('_mc')); s['m_ph'] = {g: len(v) for g, v in sorted(s.pop('_mg').items())}
    if '_gc' in s: s['g_comps'] = len(s.pop('_gc'))

meas = [s for s in S.values() if 'm_rows' in s or 'g_rows' in s or 'k_n' in s]
by_n = lambda L: {str(n): sum(1 for s in L if s['n'] == n) for n in sorted({s['n'] for s in L})}
meta = dict(built=datetime.date.today().isoformat(), n_systems=len(S), n_measured=len(meas), measured_by_n=by_n(meas),
            all_by_n=by_n(list(S.values())), groups=GROUPS,
            group_rule='Borg microstructure split on "+": any of B2, L12, Laves, Sec. gives "ordered, intermetallic or secondary phase present"; exactly FCC, exactly BCC, or exactly one FCC and one BCC give the solid-solution groups; anything else is "other". Machaka phases: FCC_SS, BCC_SS, FCC_PLUS_BCC, Im (intermetallic-containing).',
            mp=dict(file=str(FMP.relative_to(H)), sha256=hashlib.sha256(FMP.read_bytes()).hexdigest(), db_version=dbv,
                    n_entries=len(MP), n_by_n={str(n): sum(1 for d in MP if d['nelements'] == n) for n in range(2, 7)},
                    n_stable_by_n={str(n): sum(1 for d in MP if d['nelements'] == n and d['is_stable']) for n in range(2, 7)},
                    cite='A. Jain et al., APL Mater. 1, 011002 (2013), doi:10.1063/1.4812323; Materials Project database release ' + dbv,
                    license='CC BY 4.0', license_check=f'builder_meta.license = BY-C for all {len(LIC)} entries (data/raw/mp/license_n2to6.json)'))
json.dump(dict(meta=meta, sys=dict(sorted(S.items()))), open(D / 'alloyspace.json', 'w'), separators=(',', ':'))
# compact MP entries: [id, formula, chemsys, Ef eV/atom, E_hull eV/atom, space group, theoretical, is_stable]
# (on-hull = MP's is_stable; 24 entries have E_hull below 5e-5 eV/atom but is_stable false, so E_hull rounding is not used)
rnd = lambda v: None if v is None else round(v, 4)
rows = [[d['material_id'], d['formula_pretty'], '-'.join(sorted(d['elements'])), rnd(d['formation_energy_per_atom']),
         rnd(d['energy_above_hull']), (d.get('symmetry') or {}).get('symbol'), bool(d.get('theoretical')), bool(d['is_stable'])] for d in MP]
json.dump(dict(meta=dict(cols=['id', 'formula', 'chemsys', 'Ef', 'Ehull', 'sg', 'theoretical', 'is_stable'], elements=sorted(ELSET), db_version=dbv, n=len(rows)),
               rows=rows), open(D / 'mpcomp.json', 'w'), separators=(',', ':'))
print(json.dumps({k: v for k, v in meta.items() if k not in ('groups', 'group_rule')}, indent=1))
