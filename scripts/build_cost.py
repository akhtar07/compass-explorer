#!/usr/bin/env python3
"""build_cost.py -- approximate price layer of the explorer: public/data/cost.json.

Sources (both U.S. Government, public domain; terms quoted in docs/DATA_LICENCES_design.md):
  * U.S. Geological Survey, Mineral Commodity Summaries 2026 data release, doi:10.5066/P1WKQ63T
    (raw/cost/usgs_mcs2026/MCS2026_Commodities_Data.csv; CC0 1.0 per its FGDC metadata, same folder)
  * Board of Governors of the Federal Reserve System, H.10 foreign exchange rates, series DEXINUS (rupees per U.S. dollar,
    daily) as served by FRED (raw/cost/fred/DEXINUS_2025-01-01_2026-12-24.csv)
Both files are pinned by sha256 and fetched by scripts/fetch_cost_raw.sh; raw/cost is not stored in git.

No price is typed in.  SERIES below only says WHICH row of the USGS table stands for an element (chapter, commodity,
a pattern that must match exactly one series) and in what form USGS prices it.  Rules:
  1. the most recent year with a plain number is used (2025, an estimate, for almost every row; a row whose 2025 cell
     is NA falls back to the latest year that has a number, and the year is recorded);
  2. where a chapter lists several price series for the metal, the first one listed is used (the U.S. market price)
     and the others are kept as `alt`;
  3. unit conversion uses exact factors only (pound, troy ounce, metric ton, metric ton unit);
  4. kind = 'metal': USGS prices the element itself; anything else is an Estimate:
       'contained'  price of a compound or concentrate divided by the mass fraction of the element in the stated
                    formula (atomic masses from public/data/elements.json); understates the price of the metal
       'printed'    a price USGS prints for another product form, used unchanged and named (beryllium-copper master
                    alloy per kg of contained Be, molybdic oxide, ferroniobium gross weight, steel scrap as iron)
       'lab'        a laboratory-quantity price (1 gram ampoules)
  5. an element without such a row is absent ("no price in source"); nothing is filled in.
Alloy / material estimates: mass-fraction-weighted sum of the element prices for every engmat.json record that carries
a composition (`comp`); a record with an unpriced element gets a lower bound, a record without composition gets nothing.

Run with python -I.  scripts/verify_cost.py re-derives everything independently.
"""
import csv, json, re, hashlib, datetime, collections, sys
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / 'raw/cost'
USGS_F, FRED_F, META_F = 'usgs_mcs2026/MCS2026_Commodities_Data.csv', 'fred/DEXINUS_2025-01-01_2026-12-24.csv', 'usgs_mcs2026/MCS2026_Commodities_Data.xml'
PIN = {
    USGS_F: ('582a0aa231aea53d8a97dc8d1cd3dfa5f885cf3760353e3d029d7f0ae4fbaaf5', 'https://www.sciencebase.gov/catalog/item/69837e43b66b01367d7ec7c7'),
    META_F: ('0588a74c5257484630cd41dbb60cbd9ef4862bd24b6660a762d1aecf3c73e15a', 'https://www.sciencebase.gov/catalog/item/69837e43b66b01367d7ec7c7'),
    FRED_F: ('fbcb9e7008537141215440e7d92e18ec4d45dab9c8f8adf3fc13bdd4f958490c', 'https://fred.stlouisfed.org/graph/fredgraph.csv?id=DEXINUS&cosd=2025-01-01&coed=2026-12-24'),
}
RETRIEVED = '2026-12-29'
FX_YEAR = '2025'
for f, (h, _) in PIN.items():
    assert hashlib.sha256((RAW / f).read_bytes()).hexdigest() == h, f'sha256 mismatch: {f} (run scripts/fetch_cost_raw.sh)'

# exact unit factors: kilograms per unit of the price denominator
LB, TROY_OZ, TONNE, MTU, GRAM = 0.45359237, 0.0311034768, 1000.0, 10.0, 0.001
UNIT_KG = {'cents per pound': LB, 'dollars per pound': LB, 'dollars per kilogram': 1.0, 'dollars per metric ton': TONNE,
           'dollars per troy ounce': TROY_OZ, 'dollars per gram': GRAM, 'mtu': MTU}
UNIT_USD = {'cents per pound': 0.01}

# element -> (chapter, commodity or None, pattern on Statistics_detail, kind, form, extra)
M, C, P, L = 'metal', 'contained', 'printed', 'lab'
SERIES = {
    'Al': ('ALUMINUM', None, r'^Price, ingot, average U\.S\. market \(spot\)', M, 'ingot, average U.S. market (spot)'),
    'Sb': ('ANTIMONY', None, r'^Price, metal, average', M, 'metal'),
    'As': ('ARSENIC', None, r'^Price, metal, annual average', M, 'metal, U.S. warehouse'),
    'Be': ('BERYLLIUM', None, r'beryllium-copper master alloy', P, 'beryllium-copper master alloy, per kg of contained beryllium (import unit value)',
           dict(why='USGS prices beryllium as the beryllium contained in beryllium-copper master alloy, not as beryllium metal')),
    'Bi': ('BISMUTH', None, r'^Price, average, dollars per pound', M, 'metal'),
    'Cd': ('CADMIUM', None, r'^Price, metal, annual average', M, 'metal'),
    'Cs': ('CESIUM', None, r'ampoules of 99\.8% \(metal basis\) cesium', L, '1 gram ampoules of metal (laboratory quantity)',
           dict(why='laboratory-quantity price of 1 gram ampoules; no bulk price in the source')),
    'Cr': ('CHROMIUM', None, r'Chromium metal \(gross weight\)', M, 'chromium metal'),
    'Co': ('COBALT', None, r'U\.S\. spot, cathode', M, 'cathode, U.S. spot'),
    'Cu': ('COPPER', None, r'U\.S\. producer, cathode', M, 'cathode, U.S. producer (COMEX + premium)'),
    'Ga': ('GALLIUM', None, r'^Price, average unit value of imports', M, 'metal, average unit value of imports'),
    'Ge': ('GERMANIUM', None, r'Germanium metal$', M, 'metal'),
    'Au': ('GOLD', None, r'^Price, dollars per troy ounce', M, 'metal'),
    'In': ('INDIUM', None, r'U\.S\. warehouse, free on board', M, 'metal, U.S. warehouse'),
    'Fe': ('IRON AND STEEL SCRAP', None, r'No\. 1 heavy melting composite price', P, 'steel scrap (No. 1 heavy melting), gross weight, standing in for iron',
           dict(why='USGS prints no price for iron metal (only ore, scrap and a steel price index); the scrap price is used unchanged as a stand-in')),
    'Pb': ('LEAD', None, r'^Price, average, North American', M, 'metal, North American'),
    'Li': ('LITHIUM', None, r'battery-grade lithium carbonate', C, 'lithium contained in battery-grade lithium carbonate', dict(formula='Li2CO3')),
    'Mg': ('MAGNESIUM METAL', None, r'U\.S\. spot Western', M, 'metal, U.S. spot Western'),
    'Mn': ('MANGANESE', None, r'manganese content, cost, insurance, and freight, China, dollars per metric ton unit', C, 'manganese contained in metallurgical-grade ore (c.i.f. China)',
           dict(unit='mtu', formula='Mn', unit_note='the Unit column prints "dollars per metric ton"; the series is quoted per metric ton unit (10 kg of contained manganese), as its own description says')),
    'Hg': ('MERCURY', None, r'^Price, average unit value of imports', M, 'metal, average unit value of imports'),
    'Mo': ('MOLYBDENUM', None, r'^Price, average, dollars per kilogram', P, 'molybdic oxide (MoO3) price as printed by USGS, no conversion applied',
           dict(why='USGS prints the U.S. molybdic oxide price; the table does not say whether it is per kg of oxide or of contained molybdenum, so the printed number is used unchanged')),
    'Ni': ('NICKEL', None, r'London Metal Exchange \(LME\), cash: Dollars per metric ton', M, 'metal, London Metal Exchange cash'),
    'Nb': ('NIOBIUM (COLUMBIUM)', None, r'ferroniobium', P, 'ferroniobium, gross weight (average unit value of U.S. trade), not converted to contained niobium',
           dict(why='USGS prices ferroniobium by gross weight and the niobium content is not in the data release, so no conversion is applied; per kg of contained niobium the price is higher')),
    'Pd': ('PLATINUM-GROUP METALS', None, r': Palladium$', M, 'metal'),
    'Pt': ('PLATINUM-GROUP METALS', None, r': Platinum$', M, 'metal'),
    'Ir': ('PLATINUM-GROUP METALS', None, r': Iridium$', M, 'metal'),
    'Rh': ('PLATINUM-GROUP METALS', None, r': Rhodium$', M, 'metal'),
    'Ru': ('PLATINUM-GROUP METALS', None, r': Ruthenium$', M, 'metal'),
    'La': ('RARE EARTHS', None, r': Lanthanum oxide', C, 'lanthanum contained in the oxide', dict(formula='La2O3')),
    'Ce': ('RARE EARTHS', None, r': Cerium oxide', C, 'cerium contained in the oxide', dict(formula='CeO2')),
    'Pr': ('RARE EARTHS', None, r': Praseodymium oxide', C, 'praseodymium contained in the oxide', dict(formula='Pr6O11')),
    'Nd': ('RARE EARTHS', None, r': Neodymium oxide', C, 'neodymium contained in the oxide', dict(formula='Nd2O3')),
    'Sm': ('RARE EARTHS', None, r': Samarium oxide', C, 'samarium contained in the oxide', dict(formula='Sm2O3')),
    'Eu': ('RARE EARTHS', None, r': Europium oxide', C, 'europium contained in the oxide', dict(formula='Eu2O3')),
    'Gd': ('RARE EARTHS', None, r': Gadolinium oxide', C, 'gadolinium contained in the oxide', dict(formula='Gd2O3')),
    'Tb': ('RARE EARTHS (Heavy)', None, r': Terbium oxide', C, 'terbium contained in the oxide', dict(formula='Tb4O7')),
    'Dy': ('RARE EARTHS (Heavy)', None, r': Dysprosium oxide', C, 'dysprosium contained in the oxide', dict(formula='Dy2O3')),
    'Ho': ('RARE EARTHS (Heavy)', None, r': Holmium oxide', C, 'holmium contained in the oxide', dict(formula='Ho2O3')),
    'Er': ('RARE EARTHS (Heavy)', None, r': Erbium oxide', C, 'erbium contained in the oxide', dict(formula='Er2O3')),
    'Yb': ('RARE EARTHS (Heavy)', None, r': Ytterbium oxide', C, 'ytterbium contained in the oxide', dict(formula='Yb2O3')),
    'Lu': ('RARE EARTHS (Heavy)', None, r': Lutetium oxide', C, 'lutetium contained in the oxide', dict(formula='Lu2O3')),
    'Re': ('RHENIUM', None, r': Metal, 99\.99% pure', M, 'metal pellets'),
    'Rb': ('RUBIDIUM', None, r'ampoules of 99\.75% \(metal basis\) rubidium', L, '1 gram ampoules of metal (laboratory quantity)',
           dict(why='laboratory-quantity price of 1 gram ampoules; no bulk price in the source')),
    'Sc': ('SCANDIUM', None, r'Scandium metal, ingot', M, 'metal ingot'),
    'Se': ('SELENIUM', None, r': United States$', M, 'U.S. warehouse'),
    'Si': ('SILICON', None, r': Silicon metal$', M, 'silicon metal, metallurgical grade'),
    'Ag': ('SILVER', None, r'^Price, bullion', M, 'bullion'),
    'S': ('SULFUR', None, r'elemental sulfur', M, 'elemental sulfur, f.o.b. mine or plant'),
    'I': ('IODINE', None, r'crude iodine', M, 'crude iodine, average unit value of imports'),
    'Ta': ('TANTALUM', None, r'tantalum oxide \(Ta2O5\) content', C, 'tantalum contained in tantalite, priced per kg of Ta2O5 content', dict(formula='Ta2O5')),
    'Te': ('TELLURIUM', None, r': United States$', M, 'U.S. warehouse'),
    'Tl': ('THALLIUM', None, r'^Price, metal', M, 'metal granules, 100 gram lots'),
    'Sn': ('TIN', None, r': New York dealer$', M, 'metal, New York dealer'),
    'Ti': ('TITANIUM AND TITANIUM DIOXIDE', 'Titanium sponge metal', r'^Price, dollars per kilogram$', M, 'sponge metal, landed value of imports'),
    'W': ('TUNGSTEN', None, r'tungsten trioxide', C, 'tungsten contained in concentrate, priced per metric ton unit of WO3', dict(unit='mtu', formula='WO3')),
    'V': ('VANADIUM', None, r'vanadium pentoxide', C, 'vanadium contained in vanadium pentoxide', dict(formula='V2O5')),
    'Y': ('YTTRIUM', None, r': Yttrium metal', M, 'metal'),
    'Zn': ('ZINC', None, r': North American$', M, 'metal, North American'),
    'Zr': ('ZIRCONIUM AND HAFNIUM', None, r'Zirconium, sponge', M, 'sponge, ex-works China'),
    'Hf': ('ZIRCONIUM AND HAFNIUM', None, r'Hafnium, unwrought', M, 'unwrought metal'),
}
# other price series of the same metal in the same chapter (kept for reference, never used in an estimate)
ALT = {
    'Co': [r'London Metal Exchange \(LME\), cash'], 'Cu': [r'COMEX, high-grade, first position', r'London Metal Exchange, grade A, cash'],
    'In': [r'Rotterdam, duties unpaid'], 'Mg': [r'European free market'], 'Se': [r': Europe$'], 'Te': [r': Europe$'],
    'Sn': [r'London Metal Exchange \(LME\), cash'], 'Zn': [r'London Metal Exchange \(LME\), cash'], 'Cr': [r'Ferrochromium \(chromium content\)'],
}
ALT_CHAPTER_UNIT_OK = set(UNIT_KG) - {'mtu'}
# elements the source mentions only in a form that is not converted here
ABSENT_WHY = {
    'B': 'USGS prices combined imports of boron minerals and compounds, not boron',
    'Ba': 'USGS prices ground barite (ore, gross weight), not barium',
    'Sr': 'USGS prices celestite (ore, gross weight), not strontium',
    'K': 'USGS prices potash fertilizer (K2O equivalent), not potassium metal',
    'Na': 'USGS prices soda ash and salt, not sodium metal',
    'Th': 'USGS gives import unit values of thorium compounds only',
    'C': 'USGS prices natural graphite by type, not carbon as an alloying addition',
    'P': 'USGS prices phosphate rock, not phosphorus',
    'N': 'USGS prices ammonia, not nitrogen',
    'F': 'USGS prices fluorspar, not fluorine',
    'Br': 'USGS gives an import unit value of bromine and bromine compounds by bromine content; not used',
    'He': 'not used (gas)',
}
NUM = re.compile(r'^\d{1,3}(,\d{3})*(\.\d+)?$|^\d+(\.\d+)?$')
sig2 = lambda x: float(f'{x:.2g}')

EL = json.load(open(ROOT / 'public/data/elements.json'))
AW = {s: e['MAGPIE_AtomicWeight'] for s, e in EL.items() if e.get('MAGPIE_AtomicWeight') is not None}


def formula_atoms(f):
    out = collections.Counter()
    for sym, n in re.findall(r'([A-Z][a-z]?)(\d*)', f): out[sym] += int(n) if n else 1
    assert ''.join(f'{s}{n if n > 1 else ""}' for s, n in re.findall(r'([A-Z][a-z]?)(\d*)', f) for n in [int(n) if n else 1]) == f, f
    return out


def mass_fraction(el, f):
    a = formula_atoms(f)
    return a[el] * AW[el] / sum(n * AW[s] for s, n in a.items())


rows = []
with open(RAW / USGS_F, encoding='cp1252', newline='') as fh:
    for i, r in enumerate(csv.DictReader(fh), start=2): r['_row'] = i; rows.append(r)
price_rows = [r for r in rows if r['Statistics'] == 'Price' and r['Country'] == 'United States']


def series(chapter, commodity, pat):
    hit = [r for r in price_rows if r['MCS chapter'] == chapter and (commodity is None or r['Commodity'] == commodity) and re.search(pat, r['Statistics_detail'])]
    keys = {(r['Commodity'], r['Statistics_detail'], r['Unit']) for r in hit}
    assert len(keys) == 1, f'{chapter} / {pat}: {len(keys)} series match'
    return hit


def latest(hit):
    ok = [r for r in hit if NUM.match(r['Value'].strip()) and re.fullmatch(r'\d{4}', r['Year'])]
    assert ok, 'no numeric year'
    r = max(ok, key=lambda r: int(r['Year']))
    newest = max(int(x['Year']) for x in hit if re.fullmatch(r'\d{4}', x['Year']))
    return r, newest


def usd_per_kg(r, unit_key):
    return float(r['Value'].replace(',', '')) * UNIT_USD.get(unit_key, 1.0) / UNIT_KG[unit_key]


elements, counts = {}, collections.Counter()
for el, spec in SERIES.items():
    chapter, commodity, pat, kind, form = spec[:5]; extra = spec[5] if len(spec) > 5 else {}
    hit = series(chapter, commodity, pat)
    r, newest = latest(hit)
    unit_key = extra.get('unit') or r['Unit'].strip()
    assert unit_key in UNIT_KG, (el, unit_key)
    per_kg_priced = usd_per_kg(r, unit_key)                 # USD per kg of the priced species
    e = dict(kind=kind, estimate=kind != M, form=form, year=int(r['Year']), usgs_estimated=r['Notes'].strip().startswith('Estimated.'),
             row=dict(n=r['_row'], chapter=r['MCS chapter'], commodity=r['Commodity'], detail=r['Statistics_detail'], unit=r['Unit'], value=r['Value'], notes=r['Notes']),
             unit_used='dollars per metric ton unit (10 kg of the priced species)' if unit_key == 'mtu' else unit_key, kg_per_unit=UNIT_KG[unit_key])
    if int(r['Year']) != newest: e['year_note'] = f'no number for {newest} in the source; latest year with a number used'
    if extra.get('unit_note'): e['unit_note'] = extra['unit_note']
    if kind == C:
        f = extra['formula']; w = mass_fraction(el, f)
        e['formula'] = f; e['mass_fraction'] = round(w, 6)
        raw = per_kg_priced / w
        e['why'] = (f'price of {f} divided by the mass fraction of {el} in it' if f != el else 'price per unit of contained element in ore') + '; winning the metal from it costs more, so the metal is dearer than this'
    else:
        raw = per_kg_priced
        if extra.get('why'): e['why'] = extra['why']
    e['usd_kg_raw'] = round(raw, 6); e['usd_kg'] = sig2(raw)
    alts = []
    for ap in ALT.get(el, []):
        ah = series(chapter, None, ap); ar, _ = latest(ah)
        assert ar['Unit'].strip() in ALT_CHAPTER_UNIT_OK
        alts.append(dict(detail=ar['Statistics_detail'], unit=ar['Unit'], value=ar['Value'], year=int(ar['Year']), n=ar['_row'], usd_kg=sig2(usd_per_kg(ar, ar['Unit'].strip()))))
    if alts: e['alt'] = alts
    elements[el] = e; counts[kind] += 1

# ---- exchange rate: mean of the daily observations of FX_YEAR, and the latest observation
fx = []
with open(RAW / FRED_F, newline='') as fh:
    rd = csv.reader(fh); head = next(rd); assert head == ['observation_date', 'DEXINUS'], head
    for d, v in rd:
        if v.strip() not in ('', '.'): fx.append((d, float(v)))
yr = [v for d, v in fx if d.startswith(FX_YEAR + '-')]
rate_raw = sum(yr) / len(yr)
rate = round(rate_raw, 2)
for e in elements.values(): e['inr_kg'] = sig2(e['usd_kg_raw'] * rate)

# ---- raw-material estimate of every engmat record with a composition
ENG = json.load(open(ROOT / 'public/data/engmat.json'))
materials = {}
for m in ENG['materials']:
    comp = m.get('comp')
    if not comp: continue
    priced = {s: w for s, w in comp.items() if s in elements}
    unpriced = sorted(s for s in comp if s not in elements)
    if not priced: continue                                   # nothing priced: no estimate at all
    raw = sum(w * elements[s]['usd_kg_raw'] for s, w in priced.items())
    d = dict(usd_kg=sig2(raw), usd_kg_raw=round(raw, 6), inr_kg=sig2(raw * rate), covered=round(sum(priced.values()), 6), lower_bound=bool(unpriced))
    if unpriced: d['unpriced'] = unpriced
    est = sorted(s for s in priced if elements[s]['estimate'])
    if est: d['est_els'] = est
    materials[m['id']] = d

n_comp = sum(1 for m in ENG['materials'] if m.get('comp'))
LABEL = 'raw-material estimate: element prices only, excludes melting, alloying, processing, scrap and margin'
NOTE = (f'Prices: USGS MCS 2026 ({FX_YEAR} averages, mostly USGS estimates), INR at {rate:.2f} per USD (Fed H.10, {FX_YEAR} mean). '
        'Taken when this explorer was built; current prices vary.')
out = dict(
    meta=dict(
        built=datetime.date.today().isoformat(), retrieved=RETRIEVED, label=LABEL, note=NOTE,
        rules=['latest year with a number (2025 unless stated)', 'first listed metal series of the chapter (U.S. market price); other series kept as alt',
               'exact unit factors only', 'compound or concentrate prices divided by the mass fraction of the element (atomic masses of elements.json): Estimate',
               'another product form printed by USGS and used unchanged: Estimate, form named', 'no row, no price: the element is absent',
               'display values rounded to 2 significant figures; usd_kg_raw keeps the unrounded number',
               'material estimate = sum of mass fraction x usd_kg_raw over the priced elements of comp (engmat.json); lower_bound when an element is unpriced'],
        kinds=dict(metal='USGS prices the element itself (metal or elemental form)', contained='compound or concentrate price divided by the mass fraction of the element: understates the metal',
                   printed='price printed by USGS for another product form, used unchanged', lab='laboratory-quantity price'),
        units=dict(kg_per_pound=LB, kg_per_troy_ounce=TROY_OZ, kg_per_metric_ton=TONNE, kg_per_metric_ton_unit=MTU, kg_per_gram=GRAM),
        fx=dict(series='DEXINUS', unit='Indian rupees per U.S. dollar', year=int(FX_YEAR), mean=rate, mean_raw=round(rate_raw, 6), n_obs=len(yr),
                latest=fx[-1][1], latest_date=fx[-1][0], source='Board of Governors of the Federal Reserve System, H.10 Foreign Exchange Rates, series DEXINUS, retrieved from FRED (Federal Reserve Bank of St. Louis)'),
        sources=dict(
            usgs=dict(cite='USGS Mineral Commodity Summaries 2026, National Minerals Information Center, U.S. Geological Survey Mineral Commodity Summaries 2026 Data Release (2026)',
                      doi='10.5066/P1WKQ63T', url='https://doi.org/10.5066/P1WKQ63T', report_doi='10.3133/mcs2026', download=PIN[USGS_F][1],
                      licence='CC0 1.0 Universal (public domain), per the FGDC metadata of the data release', file='raw/cost/' + USGS_F, sha256=PIN[USGS_F][0],
                      metadata_file='raw/cost/' + META_F, metadata_sha256=PIN[META_F][0]),
            fred=dict(cite='Board of Governors of the Federal Reserve System (US), Indian Rupees to U.S. Dollar Spot Exchange Rate [DEXINUS], H.10 release, retrieved from FRED, Federal Reserve Bank of St. Louis',
                      url='https://fred.stlouisfed.org/series/DEXINUS', download=PIN[FRED_F][1], licence='public domain (Federal Reserve Board); cite the Board as the source',
                      file='raw/cost/' + FRED_F, sha256=PIN[FRED_F][0])),
        absent_why=ABSENT_WHY,
        n_elements=len(elements), n_by_kind=dict(counts), n_usgs_estimated=sum(1 for e in elements.values() if e['usgs_estimated']),
        n_has_data=sum(1 for s, e in EL.items() if e.get('has_data')), n_has_data_priced=sum(1 for s in elements if EL[s].get('has_data')),
        has_data_unpriced=sorted(s for s, e in EL.items() if e.get('has_data') and s not in elements),
        n_materials_with_comp=n_comp, n_materials=len(materials), n_materials_full=sum(1 for d in materials.values() if not d['lower_bound']),
        n_materials_lower_bound=sum(1 for d in materials.values() if d['lower_bound']), n_materials_engmat=len(ENG['materials']),
    ),
    elements=dict(sorted(elements.items(), key=lambda t: EL[t[0]]['MAGPIE_Number'])),
    materials=materials,
)
(ROOT / 'public/data/cost.json').write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':')))
if __name__ == '__main__':
    print(f"{len(elements)} elements priced {dict(counts)}; {out['meta']['n_has_data_priced']} of {out['meta']['n_has_data']} site elements; unpriced: {out['meta']['has_data_unpriced']}")
    print(f"INR per USD {rate} (n={len(yr)}), latest {fx[-1]}")
    print(f"materials: {len(materials)} of {n_comp} with comp ({out['meta']['n_materials_lower_bound']} lower bounds)")
    old = {s: e.get('Price_USD_kg') for s, e in EL.items()}
    for s, e in out['elements'].items():
        ratio = e['usd_kg_raw'] / old[s] if old.get(s) else None
        flag = '' if ratio is None or 0.1 < ratio < 10 else '   <-- check'
        print(f"  {s:2s} {e['usd_kg']:>10g} USD/kg  {e['inr_kg']:>10g} INR/kg  {e['kind']:9s} {e['year']} {'e' if e['usgs_estimated'] else ' '} {e['row']['value']:>8s} {e['row']['unit']:24s} vs wiki x{ratio if ratio is None else round(ratio, 2)}{flag}")
