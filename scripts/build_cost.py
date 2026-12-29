#!/usr/bin/env python3
"""build_cost.py -- approximate price layer of the explorer: public/data/cost.json.

Sources (all U.S. Government, public domain; terms quoted in docs/DATA_LICENCES_design.md):
  * U.S. Geological Survey, Mineral Commodity Summaries 2026 data release, doi:10.5066/P1WKQ63T
    (raw/cost/usgs_mcs2026/MCS2026_Commodities_Data.csv; CC0 1.0 per its FGDC metadata, same folder)
  * Board of Governors of the Federal Reserve System, H.10 foreign exchange rates, series DEXINUS (rupees per U.S. dollar,
    daily) as served by FRED (raw/cost/fred/DEXINUS_2025-01-01_2026-12-24.csv)
  * U.S. Census Bureau, FT-900A Supplement, "U.S. Imports for Consumption of Steel Products", final report for December 2025
    (release CB 26-33): the spreadsheets of Exhibits 1, 1a, 1b, 1c (raw/cost/census_ft900a/steelf-excel_2512.zip; the printed
    report steelf_2512.pdf is pinned beside it and read by the verifier).  Quantity in metric tons, Customs value in
    thousands of dollars, with an annual column "2025 Final".
All files are pinned by sha256 and fetched by scripts/fetch_cost_raw.sh; raw/cost is not stored in git.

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
a composition (`comp`); a record with an unpriced element gets a lower bound.  tier = 'comp'.

Metal records of MIL-HDBK-5J without a composition in engmat.json (steels, aluminium, magnesium, copper, beryllium,
heat-resistant alloys) are estimated here in this order of preference, and every estimate names its tier:
  'name'  the alloy name printed in the handbook encodes nominal wt.%: an element chain such as 9Ni-4Co-0.30C or
          5Cr-Mo-V, or the precipitation-hardening stainless pattern (17-4PH = 17 Cr, 4 Ni; PH13-8Mo = 13 Cr, 8 Ni, Mo
          named without an amount).  Parsed by NAME RULES below; nothing else about a designation is turned into numbers.
  'text'  a sentence of the handbook states the nominal composition ("AF1410 is an iron base alloy with nominally 14
          percent cobalt, ...").  Parsed from the pdftotext output by STATEMENT GRAMMARS below; the PDF page and the
          sentence are recorded.  A sentence with a range or a limit ("7 to 9 percent", "less than") is not used.
  'base'  no composition in the sources held: the price of the base metal alone (aluminium, magnesium, beryllium:
          the records for which engmat.json names a base metal).  Alloying additions are not priced, so the number is
          approximate: too low where the additions are dearer than the base metal, too high where they are cheaper.
  'product'  carbon steels (handbook section 2.2) and low-alloy steels (section 2.3): no composition is priced; the record
          gets a STEEL PRODUCT PRICE = unit value of U.S. imports for consumption in 2025 (Census FT-900A): Customs value
          divided by quantity of the steel mill products of the trade class, semifinished products (ingots, blooms, billets,
          slabs) left out.  Carbon steels: Exhibit 1c "Carbon (Non-Alloy) Steel Products"; low-alloy steels: Exhibit 1a
          "Alloy Steel Products" (the Census trade class "alloy steel": every alloy steel other than stainless, tool steel
          included; it is NOT the AISI low-alloy class, and is labelled as what it is).  A trade average, not a mill quote;
          unlike the element-price tiers it includes steelmaking and rolling.  A record belongs to section 2.2 or 2.3 by its
          table number; a fracture record of Table 2.1.2.1.3 by the section that the alloy index of Appendix B gives for
          its designation (D6AC: 2.3.1).
  none    stainless and other alloyed steels, heat-resistant alloys and copper alloys without a parsed composition
          (chromium, nickel, cobalt or zinc decide their cost).
Stated rules of the two composition tiers: the balance is the base metal of the handbook chapter; carbon in a steel is
left in the iron balance (carbon has no price row); an element named without an amount stays in the balance and makes the
estimate a lower bound (the builder checks that it is dearer than the base metal).
IRON BALANCE OF A STEEL (decision of 2026-12-29): in the name and text tiers of the steel chapter the iron balance is priced
at the carbon steel product price (Exhibit 1c, as above), not at the scrap price: the base of a steel is steel.  Otherwise a
low-alloy steel at a product price would rank dearer than a 5Cr-Mo-V steel built on scrap iron.  The ELEMENT iron keeps the
USGS scrap price (elements.Fe, the pure-element record, iron as an addition to another base metal, and every composition
priced outside the steel chapter).

Run with python -I.  scripts/verify_cost.py re-derives everything independently.
"""
import csv, json, re, hashlib, datetime, collections, sys, subprocess, zipfile, io
import openpyxl
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / 'raw/cost'
CENSUS_F, CENSUS_PDF = 'census_ft900a/steelf-excel_2512.zip', 'census_ft900a/steelf_2512.pdf'
USGS_F, FRED_F, META_F = 'usgs_mcs2026/MCS2026_Commodities_Data.csv', 'fred/DEXINUS_2025-01-01_2026-12-24.csv', 'usgs_mcs2026/MCS2026_Commodities_Data.xml'
PIN = {
    USGS_F: ('582a0aa231aea53d8a97dc8d1cd3dfa5f885cf3760353e3d029d7f0ae4fbaaf5', 'https://www.sciencebase.gov/catalog/item/69837e43b66b01367d7ec7c7'),
    META_F: ('0588a74c5257484630cd41dbb60cbd9ef4862bd24b6660a762d1aecf3c73e15a', 'https://www.sciencebase.gov/catalog/item/69837e43b66b01367d7ec7c7'),
    CENSUS_F: ('ceb038fb4dc9173e610665b498db3796759811783235a7f92898a3fe129d55ce', 'https://www.census.gov/foreign-trade/Press-Release/steel/steelf-excel_2512.zip'),
    CENSUS_PDF: ('8184c28cad27dd02c84f807733aee0506966f27c046359abe485ddfcc07d6832', 'https://www.census.gov/foreign-trade/Press-Release/steel/steelf_2512.pdf'),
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

# ---- steel product prices: unit values of U.S. imports for consumption (Census FT-900A, final report for December 2025)
# Nothing is typed in but WHERE to read: the exhibit (file and title), the annual column and the row labels.
STEEL_YEAR = 2025
EXHIBITS = {'1': ('steel1f.xlsx', 'Steel Products'), '1a': ('steel1af.xlsx', 'Alloy Steel Products'), '1b': ('steel1bf.xlsx', 'Stainless Steel Products'),
            '1c': ('steel1cf.xlsx', 'Carbon (Non-Alloy) Steel Products')}
TOTAL_ROW = 'Total Selected Commodities'
SEMIS = ('Ingots And Steel For Castings', 'Blooms, Billets And Slabs')          # semifinished: left out of the unit value
COLLETTER = lambda c: openpyxl.utils.get_column_letter(c)


def read_exhibit(z, ex):
    """{row label: (sheet row, quantity in metric tons, value in thousand dollars)} of the annual STEEL_YEAR column, and the two column letters"""
    fn, title = EXHIBITS[ex]
    ws = openpyxl.load_workbook(io.BytesIO(z.read(fn)), data_only=True).worksheets[0]
    cell = lambda r, c: ws.cell(r, c).value
    norm = lambda t: re.sub(r'\s+', ' ', str(t)).strip()
    assert norm(cell(3, 1)) == f'Exhibit {ex}. U.S. Imports For Consumption of {title}', cell(3, 1)
    assert norm(cell(4, 1)).startswith('Quantity in metric tons/value in thousands of dollars.'), cell(4, 1)
    cq = [c for c in range(2, ws.max_column + 1) if cell(8, c) is not None and norm(cell(8, c)) == f'{STEEL_YEAR} Final']
    assert len(cq) == 1, (ex, cq)
    cq = cq[0]
    assert norm(cell(6, cq)) == 'Annual' and norm(cell(11, cq)) == 'Quantity' and norm(cell(11, cq + 1)) == 'Value', ex
    out = {}
    for r in range(12, ws.max_row + 1):
        lab = cell(r, 1)
        if lab is None or not isinstance(cell(r, cq), (int, float)): continue
        assert norm(lab) not in out, (ex, lab)
        assert isinstance(cell(r, cq + 1), (int, float)), (ex, lab)
        out[norm(lab)] = (r, cell(r, cq), cell(r, cq + 1))
    assert TOTAL_ROW in out and all(k in out for k in SEMIS), ex
    return out, (COLLETTER(cq), COLLETTER(cq + 1))


with zipfile.ZipFile(RAW / CENSUS_F) as _z: EXH = {ex: read_exhibit(_z, ex) for ex in EXHIBITS}
# the three steel types add up to Exhibit 1 (exactly, quantity and value), so the exhibits are the partition they claim to be
for k in (1, 2):
    assert sum(EXH[ex][0][TOTAL_ROW][k] for ex in ('1a', '1b', '1c')) == EXH['1'][0][TOTAL_ROW][k], 'Exhibits 1a + 1b + 1c do not add up to Exhibit 1'
KG_PER_T, USD_PER_KUSD = TONNE, 1000.0
PRODUCT_SPEC = {      # product key -> (exhibit, name of the trade class in words)
    'carbon_steel': ('1c', 'carbon (non-alloy) steel'),
    'alloy_steel': ('1a', 'alloy steel other than stainless'),
}
products = {}
for key, (ex, cls) in PRODUCT_SPEC.items():
    R, (colq, colv) = EXH[ex]
    r0, q0, v0 = R[TOTAL_ROW]
    q = q0 - sum(R[k][1] for k in SEMIS); v = v0 - sum(R[k][2] for k in SEMIS)
    raw = (v * USD_PER_KUSD) / (q * KG_PER_T)
    raw_all = (v0 * USD_PER_KUSD) / (q0 * KG_PER_T)
    products[key] = dict(
        usd_kg=sig2(raw), usd_kg_raw=round(raw, 6), inr_kg=sig2(raw * rate), year=STEEL_YEAR, exhibit=ex, title=f'Exhibit {ex}. U.S. Imports For Consumption of {EXHIBITS[ex][1]}',
        trade_class=cls, member=EXHIBITS[ex][0], column=f'Annual, {STEEL_YEAR} Final', quantity_unit='metric tons', value_unit='thousands of dollars (Customs value)',
        total=dict(label=TOTAL_ROW, row=r0, cells=[f'{colq}{r0}', f'{colv}{r0}'], quantity=q0, value=v0),
        excluded=[dict(label=k, row=R[k][0], cells=[f'{colq}{R[k][0]}', f'{colv}{R[k][0]}'], quantity=R[k][1], value=R[k][2]) for k in SEMIS],
        quantity=q, value=v,
        form=f'unit value of U.S. imports for consumption of {cls} mill products, {STEEL_YEAR} (semifinished products left out): a trade average, not a mill quote',
        alt=dict(all_products=dict(usd_kg=sig2(raw_all), usd_kg_raw=round(raw_all, 6), what='semifinished products (ingots, blooms, billets, slabs) included')))
STEEL_BASE = 'carbon_steel'                                # the iron balance of a steel of the name and text tiers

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
    d['tier'] = 'comp'
    materials[m['id']] = d
n_comp = sum(1 for m in ENG['materials'] if m.get('comp'))
n_tier_comp = len(materials)

# ---- MIL-HDBK-5J metal records without a composition in engmat.json: tiers 'name', 'text', 'base'
MIL_F = ROOT / 'raw/design/milhdbk5j/MIL_HDBK_5J.pdf'
MIL_SHA = 'a288e744c9362f05ac35837c4d7bb04cf99efd4c546d2c5bf56b147e77206f5c'      # same pin as scripts/build_engmat.py
assert hashlib.sha256(MIL_F.read_bytes()).hexdigest() == MIL_SHA, 'sha256 mismatch: MIL_HDBK_5J.pdf (run scripts/fetch_design_raw.sh)'
MILTXT = subprocess.run(['pdftotext', '-layout', str(MIL_F), '-'], check=True, capture_output=True).stdout.decode('utf8', 'replace')
# one string per PDF page: words broken at a line end rejoined, white space collapsed
# (an element chain broken at a line end, "Al-Zn-" / "Mg-Cu-Zr", keeps its hyphen)
PAGES = [re.sub(r'\s+', ' ', re.sub(r'(?<=[a-z])-\n\s*(?=[a-z])', '', re.sub(r'(?<=-[A-Z][a-z])-\n\s*(?=[A-Z][a-z]?-)', '-', pg))) for pg in MILTXT.split('\f')]
CHAPTER_BASE = {'steel': 'Fe', 'al': 'Al', 'mg': 'Mg', 'cu': 'Cu', 'be': 'Be'}      # balance element = the metal of the handbook chapter (2, 3, 4, 7.3, 7.2)
BASE_TIER = ('Al', 'Mg', 'Be')                                                       # base-metal estimate only for these
ELNAME = {('aluminum' if e['name'] == 'Aluminium' else e['name'].lower()): s for s, e in EL.items()}
ELNAME['columbium'] = 'Nb'
BASEWORD = {'iron': 'Fe'}
r6 = lambda x: round(x, 6)

# NAME RULES (the name must start with the designation)
CHAIN = re.compile(r'^((?:\d*\.?\d+)?[A-Z][a-z]?(?:-(?:\d*\.?\d+)?[A-Z][a-z]?)+)(?=\s|$)')      # 9Ni-4Co-0.30C, 9Ni-4Co-.20C, 5Cr-Mo-V
PH_A = re.compile(r'^(\d+)-(\d+)PH(?=\s|$)')                                                      # 17-4PH: Cr, Ni
PH_B = re.compile(r'^PH(\d+)-(\d+)([A-Z][a-z]?)(?=\s|$)')                                         # PH13-8Mo: Cr, Ni, third element named


def name_parse(name):
    """(wt.% by element, [elements named without an amount], rule) or None"""
    m = PH_A.match(name)
    if m: return {'Cr': float(m.group(1)), 'Ni': float(m.group(2))}, [], 'precipitation-hardening stainless name: first number wt.% Cr, second wt.% Ni'
    m = PH_B.match(name)
    if m and m.group(3) in AW: return {'Cr': float(m.group(1)), 'Ni': float(m.group(2))}, [m.group(3)], 'precipitation-hardening stainless name: first number wt.% Cr, second wt.% Ni, third element named without an amount'
    m = CHAIN.match(name)
    if m:
        wt, bare = {}, []
        for tok in m.group(1).split('-'):
            x, sym = re.fullmatch(r'(\d*\.?\d+)?([A-Z][a-z]?)', tok).groups()
            if sym not in AW or sym in wt or sym in bare: return None          # not an element, or named twice: not a composition
            if x is None: bare.append(sym)
            else: wt[sym] = float(x)
        if not wt or not (set(wt) | set(bare)) - {'C'}: return None            # no amount at all, or carbon only
        return wt, bare, 'element chain in the alloy name: numbers are nominal wt.%'
    return None


# STATEMENT GRAMMARS: (pattern, kind).  "list" = "14 percent cobalt, 10 percent nickel, ... and 0.15 percent carbon"
ITEM = r'\d+(?:\.\d+)? percent (?:\(nominal\) )?[a-z]+'
LIST = rf'{ITEM}(?:,? (?:and )?{ITEM})*'
GRAMMARS = [
    (re.compile(rf'\b(?P<a>[A-Z][A-Za-z0-9-]*\d[A-Za-z0-9]*) is an (?P<b>[a-z]+) base alloy with nominally (?P<list>{LIST})(?=\.)'), 'list'),
    (re.compile(rf'\bType (?P<a>\d{{3}}) \((?P<list>{LIST})\)'), 'list'),
    (re.compile(rf'\bType (?P<a>\d{{3}}), contains (?P<list>{LIST})(?=\.)'), 'list'),
    (re.compile(rf'designated (?P<a>[A-Z]\d{{5}}), which contains (?P<list>{LIST}), are presented in this section'), 'section'),
    (re.compile(r'(?P<a>\d{4}) is a (?P<chain>\d+(?:\.\d+)?[A-Z][a-z]?(?:-\d+(?:\.\d+)?[A-Z][a-z]?)+) aluminum alloy'), 'chain'),
]
SECTION = re.compile(r'\b(\d\.\d+\.\d+)\.0 Comments and Properties', re.I)
STATEMENTS = {}
for pi, pg in enumerate(PAGES, start=1):
    for pat, kind in GRAMMARS:
        for m in pat.finditer(pg):
            if kind == 'chain':
                wt = {}
                for x, sym in re.findall(r'(\d+(?:\.\d+)?)([A-Z][a-z]?)', m.group('chain')):
                    assert sym in AW and sym not in wt, m.group(0); wt[sym] = float(x)
            else:
                wt = {}
                for x, word in re.findall(r'(\d+(?:\.\d+)?) percent (?:\(nominal\) )?([a-z]+)', m.group('list')):
                    assert word in ELNAME and ELNAME[word] not in wt, m.group(0); wt[ELNAME[word]] = float(x)
            st = dict(wt=wt, page=pi, quote=m.group(0), kind=kind)
            if 'b' in m.groupdict(): st['base'] = BASEWORD[m.group('b')]
            if kind == 'section':
                sec = SECTION.findall(pg[:m.start()]); assert sec, m.group(0); st['section'] = sec[-1]
            assert m.group('a') not in STATEMENTS, f"two statements for {m.group('a')}"
            STATEMENTS[m.group('a')] = st


def statement_for(m):
    """the handbook statement that applies to an engmat record: the alloy designation stands in the record name, or the
    statement says it covers its whole section and the record is a table of that section"""
    hit = []
    for a, st in STATEMENTS.items():
        if re.search(rf'(?<![A-Za-z0-9.]){re.escape(a)}(?![0-9.])', m['name']): hit.append((a, st, 'alloy designation in the record name'))
        elif st.get('section') and m['id'].startswith(f"mil:{st['section']}."): hit.append((a, st, f"the sentence covers the whole of section {st['section']}"))
    assert len(hit) <= 1, (m['id'], [h[0] for h in hit])
    return hit[0] if hit else None


def table_loc(m):
    return next(m['props'][k]['loc'] for k in ('sy', 'rho', 'kic') if k in m['props'])


# additions the handbook NAMES for an alloy (no amounts): first sentence of its "Comments and Properties" paragraph, either an
# element chain ("2090 is an Al-Cu-Li alloy") or "magnesium-base ... alloy containing aluminum and zinc".  Used only to say
# what a base-metal estimate leaves out, and to withhold it as a value when a named addition is DEAR_FACTOR times dearer
# than the base metal (one percent of such an addition already moves the figure by more than ten percent).
DEAR_FACTOR = 10
FIRST = re.compile(r'\b(\d\.\d+\.\d+)\.0 +Comments and Properties ?— ?(.*?\.)(?= |$)', re.I)
NAMED = {}
for pi, pg in enumerate(PAGES, start=1):
    for m in FIRST.finditer(pg):
        sec, sent = m.group(1), m.group(2)
        els = None
        c = re.search(r'(?<![A-Za-z0-9-])([A-Z][a-z]?(?:-[A-Z][a-z]?)+)(?![A-Za-z0-9-])', sent)
        k = re.search(r'-base (?:casting )?alloy containing ([^.]*)\.', sent)
        if c and all(x in AW for x in c.group(1).split('-')): els = c.group(1).split('-')
        elif k: els = [ELNAME[w] for w in re.findall(r'[a-z]+', k.group(1)) if w in ELNAME]
        if els is not None:
            assert sec not in NAMED, sec
            NAMED[sec] = dict(els=list(dict.fromkeys(els)), page=pi, quote=sent)

# ---- carbon and low-alloy steels: placement in the handbook
# section headings as printed (asserted), and the alloy index of Appendix B (alloy name, form, specification, section)
RAWPAGES = MILTXT.split('\f')
PRODUCT_SEC = {'2.2': ('carbon_steel', 'CARBON STEELS'), '2.3': ('alloy_steel', 'LOW-ALLOY STEELS (AISI GRADES AND PROPRIETARY GRADES)')}
for sec, (_, head) in PRODUCT_SEC.items():
    assert re.search(rf'^{re.escape(sec)}\s+{re.escape(head)}\s*$', MILTXT, re.M), f'section heading {sec} {head}'
ALLOY_INDEX = collections.defaultdict(lambda: dict(sections=set(), pages=set()))
for pi, pg in enumerate(RAWPAGES, start=1):
    lines = pg.split('\n')
    if not any(re.match(r'Alloy Name\s+Form\s+Specification\s+Section\s*$', ln) for ln in lines): continue
    assert any('APPENDIX B' in ln for ln in lines), pi
    for ln in lines:
        mm = re.match(r'(\S(?:.*?\S)?)\s{2,}\S.*\s(\d\.\d+\.\d+)\s*$', ln)
        if mm: ALLOY_INDEX[mm.group(1)]['sections'].add(mm.group(2)); ALLOY_INDEX[mm.group(1)]['pages'].add(pi)
assert len(ALLOY_INDEX) > 100


def steel_section(m):
    """(two-level handbook section, how it is known, PDF page or None) of a steel record"""
    mm = re.match(r'mil:(\d\.\d+)\.', m['id'])
    if mm: return mm.group(1), f"table of section {mm.group(1)}", None
    hit = [a for a in ALLOY_INDEX if m['name'] == a or m['name'].startswith(a + ' ')]
    if not hit: return None, None, None
    a = max(hit, key=len); secs = ALLOY_INDEX[a]['sections']
    two = {'.'.join(x.split('.')[:2]) for x in secs}
    assert len(two) == 1, (m['id'], secs)
    return two.pop(), f"alloy index of Appendix B: {a}, section {', '.join(sorted(secs))}", min(ALLOY_INDEX[a]['pages'])


NONE_WHY = dict(
    alloyed='no composition in the sources held, and additions such as chromium, nickel, cobalt or zinc can decide the cost of this alloy: a base-metal figure would mislead',
)
none_why, tiers_new = {}, collections.Counter()
for m in ENG['materials']:
    if m.get('comp') or m.get('src') != 'mil': continue
    fam = m['family']; base = CHAPTER_BASE.get(fam)
    wt = bare = src = None
    np_ = name_parse(m['name']) if base else None
    st = statement_for(m)
    if np_:
        wt, bare, rule = np_
        src = dict(kind='name', rule=rule, name=m['name'], loc=table_loc(m))
        tier = 'name'
    elif st and base:
        a, s_, why = st
        assert s_.get('base', base) == base, (m['id'], a)
        wt, bare = dict(s_['wt']), []
        src = dict(kind='text', alloy=a, page=s_['page'], quote=s_['quote'], applies=why, loc=f"MIL-HDBK-5J, PDF p. {s_['page']}")
        tier = 'text'
    if wt is not None:
        folded = {}
        if base == 'Fe' and 'C' in wt: folded['C'] = r6(wt.pop('C') / 100)                  # carbon stays in the iron balance
        assert base not in wt and all(s in AW for s in wt), m['id']
        comp = {s: r6(x / 100) for s, x in wt.items()}
        comp[base] = r6(1 - sum(comp.values()))
        assert 0.5 < comp[base] < 1, (m['id'], comp)
        priced = {s: w for s, w in comp.items() if s in elements}
        unpriced = sorted(s for s in comp if s not in elements)
        assert base in priced, m['id']
        # a steel: the iron balance at the carbon steel product price (the base of a steel is steel); elsewhere the element price
        steel = fam == 'steel' and base == 'Fe'
        px = {s: elements[s]['usd_kg_raw'] for s in priced}
        if steel: px[base] = products[STEEL_BASE]['usd_kg_raw']
        for s in bare: assert s in elements and elements[s]['usd_kg_raw'] > px[base], (m['id'], s)   # then the sum is a lower bound
        raw = sum(w * px[s] for s, w in priced.items())
        d = dict(usd_kg=sig2(raw), usd_kg_raw=round(raw, 6), inr_kg=sig2(raw * rate), covered=r6(sum(priced.values())), lower_bound=bool(unpriced or bare),
                 tier=tier, base=base, comp=comp, src=src)
        if steel: d['base_product'] = STEEL_BASE
        if unpriced: d['unpriced'] = unpriced
        if bare: d['unquantified'] = bare
        if folded: d['folded'] = folded
        est = sorted(s for s in priced if elements[s]['estimate'])
        if est: d['est_els'] = est
        materials[m['id']] = d; tiers_new[tier] += 1
    elif m.get('base') in BASE_TIER and m['base'] == base:
        b = m['base']; raw = elements[b]['usd_kg_raw']
        nm = NAMED.get(re.match(r'mil:(\d\.\d+\.\d+)\.', m['id']).group(1))
        adds = [s for s in nm['els'] if s != b] if nm else []
        dear = [s for s in adds if s in elements and elements[s]['usd_kg_raw'] > DEAR_FACTOR * raw]
        d = dict(usd_kg=sig2(raw), usd_kg_raw=round(raw, 6), inr_kg=sig2(raw * rate), covered=1.0, lower_bound=bool(dear), tier='base', base=b,
                 src=dict(kind='base', loc=table_loc(m)))
        if nm: d['additions'] = adds; d['src'].update(page=nm['page'], quote=nm['quote'])
        if dear: d['dear'] = dear
        if elements[b]['estimate']: d['est_els'] = [b]
        materials[m['id']] = d; tiers_new['base'] += 1
    elif fam == 'steel' and steel_section(m)[0] in PRODUCT_SEC:
        sec, how, page = steel_section(m)
        pk, head = PRODUCT_SEC[sec]; P = products[pk]
        d = dict(usd_kg=P['usd_kg'], usd_kg_raw=P['usd_kg_raw'], inr_kg=P['inr_kg'], covered=1.0, lower_bound=False, tier='product', base='Fe', product=pk,
                 src=dict(kind='product', loc=table_loc(m), section=sec, heading=head, placed=how))
        if page: d['src']['page'] = page
        materials[m['id']] = d; tiers_new['product'] += 1
    else:
        assert m.get('base') != 'Fe', m['id']                 # engmat.json marks the tables of sections 2.2 and 2.3 with base Fe: all of them are priced above
        none_why[m['id']] = 'alloyed'

by_ft = collections.defaultdict(collections.Counter)
for m in ENG['materials']:
    d = materials.get(m['id'])
    by_ft[m['family']][(d['tier'] + ('_lower' if d['lower_bound'] else '')) if d else 'none'] += 1
n_tier = collections.Counter(d['tier'] for d in materials.values())
n_value = collections.Counter(d['tier'] for d in materials.values() if not d['lower_bound'])
TIERS = dict(
    comp='composition estimate: composition of the record (pure element, or alloy composition of its source)',
    name='composition estimate: nominal composition read from the alloy name, balance base metal',
    text='composition estimate: nominal composition stated in MIL-HDBK-5J, balance base metal',
    base='base-metal estimate: alloying additions not priced',
    product='product price: unit value of U.S. steel imports, a trade average and not a mill quote',
)
TIER_NOTE = dict(
    name='Only the elements in the name are priced; everything else is counted as base metal.',
    text='Only the elements the handbook sentence names are priced; everything else is counted as base metal.',
    product='It includes steelmaking and rolling, and excludes U.S. import duties, freight and insurance. No grade, product form or heat treatment is told apart.',
    steel_base=f'The iron balance of a steel is priced as carbon steel (unit value of U.S. imports, {STEEL_YEAR}), not as scrap.',
    base='Price of the base metal alone. Too low where the additions are dearer than the base metal (a lower bound for high-value additions), slightly too high where they are cheaper.',
)
LABEL = 'raw-material estimate: element prices only, excludes melting, alloying, processing, scrap and margin'
LABEL_STEEL = 'raw-material estimate: element prices of the additions, iron balance at a carbon steel product price (which includes steelmaking and rolling); excludes alloying, further processing and margin'
LABEL_PRODUCT = 'product-price estimate: average Customs value of imported steel mill products; includes steelmaking and rolling, excludes U.S. import duties, freight, distribution and margin'
NOTE = (f'Prices: USGS MCS 2026 ({FX_YEAR} averages, mostly USGS estimates); steel: unit values of U.S. imports {STEEL_YEAR} (Census FT-900A); INR at {rate:.2f} per USD (Fed H.10, {FX_YEAR} mean). '
        'Taken when this explorer was built; current prices vary.')
out = dict(
    meta=dict(
        built=datetime.date.today().isoformat(), retrieved=RETRIEVED, label=LABEL, label_product=LABEL_PRODUCT, label_steel=LABEL_STEEL, note=NOTE,
        rules=['latest year with a number (2025 unless stated)', 'first listed metal series of the chapter (U.S. market price); other series kept as alt',
               'exact unit factors only', 'compound or concentrate prices divided by the mass fraction of the element (atomic masses of elements.json): Estimate',
               'another product form printed by USGS and used unchanged: Estimate, form named', 'no row, no price: the element is absent',
               'display values rounded to 2 significant figures; usd_kg_raw keeps the unrounded number',
               'material estimate = sum of mass fraction x usd_kg_raw over the priced elements of comp (engmat.json); lower_bound when an element is unpriced',
               'MIL-HDBK-5J metal records without comp: composition from the alloy name (tier name), else from a sentence of the handbook (tier text), balance = base metal of the chapter; else the base-metal price for aluminium, magnesium and beryllium records (tier base); else the steel product price for carbon and low-alloy steels (tier product); else no estimate',
               f'base-metal estimate: additions the handbook names (without amounts) are listed; when one is more than {DEAR_FACTOR} times dearer than the base metal the figure is a lower bound',
               'carbon in a steel stays in the iron balance; an element named without an amount stays in the balance and makes the estimate a lower bound',
               f'steel product price = Customs value / quantity of U.S. imports for consumption, annual {STEEL_YEAR} final (Census FT-900A), total of the exhibit minus ingots and blooms, billets and slabs; value in thousand dollars, quantity in metric tons; Exhibit 1c for carbon steels (handbook section 2.2), Exhibit 1a for low-alloy steels (section 2.3)',
               'iron balance of a steel (name and text tiers of the steel chapter) at the carbon steel product price; the element iron, and iron in any other composition, at the steel scrap price'],
        tiers=TIERS, tier_note=TIER_NOTE, none_why_text=NONE_WHY, none_why=none_why,
        dear_factor=DEAR_FACTOR, products=products, steel_base=STEEL_BASE,
        steel_sections={sec: dict(product=pk, heading=head) for sec, (pk, head) in PRODUCT_SEC.items()},
        steel_price=dict(found=True, source='census', usgs_checked='USGS MCS 2026, chapter IRON AND STEEL: the only Price statistic is "Producer price index, steel mill products (1982=100)" (unit: index); no steel product, semi-finished steel or pig iron price in dollars'),
        n_by_tier=dict(n_tier), n_value_by_tier=dict(n_value), n_by_family_tier={f: dict(c) for f, c in by_ft.items()},
        statements={a: dict(page=st['page'], quote=st['quote'], wt=st['wt']) for a, st in STATEMENTS.items()},
        mil=dict(file='raw/design/milhdbk5j/MIL_HDBK_5J.pdf', sha256=MIL_SHA, pdftotext=subprocess.run(['pdftotext', '-v'], capture_output=True).stderr.decode().split('\n')[0]),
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
                      file='raw/cost/' + FRED_F, sha256=PIN[FRED_F][0]),
            census=dict(report=f'FT-900A final report for December {STEEL_YEAR}', cite='U.S. Census Bureau, U.S. Imports for Consumption of Steel Products, FT-900A Supplement, final report for December 2025 (release CB 26-33, 19 February 2026), Exhibits 1, 1a, 1b and 1c',
                        url='https://www.census.gov/foreign-trade/Press-Release/steel_index.html', download=PIN[CENSUS_F][1], pdf=PIN[CENSUS_PDF][1],
                        licence='U.S. Government work, not subject to copyright in the United States (17 U.S.C. 105); the Census Bureau asks to be cited as the source',
                        file='raw/cost/' + CENSUS_F, sha256=PIN[CENSUS_F][0], pdf_file='raw/cost/' + CENSUS_PDF, pdf_sha256=PIN[CENSUS_PDF][0])),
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
    for k, P in products.items(): print(f"product {k}: {P['usd_kg_raw']} USD/kg ({P['usd_kg']}), {P['inr_kg']} INR/kg; Exhibit {P['exhibit']} {P['value']} k$ / {P['quantity']} t; all products {P['alt']['all_products']['usd_kg_raw']}")
    print(f"materials: {len(materials)} estimates; {n_tier_comp} of {n_comp} with comp; by tier {dict(n_tier)}; lower bounds {out['meta']['n_materials_lower_bound']}; none with reason {len(none_why)}")
    for f, c in by_ft.items(): print('   ', f, dict(c))
    for a, st in STATEMENTS.items(): print('    statement', a, st['wt'], 'p.', st['page'])
    old = {s: e.get('Price_USD_kg') for s, e in EL.items()}
    for s, e in out['elements'].items():
        ratio = e['usd_kg_raw'] / old[s] if old.get(s) else None
        flag = '' if ratio is None or 0.1 < ratio < 10 else '   <-- check'
        print(f"  {s:2s} {e['usd_kg']:>10g} USD/kg  {e['inr_kg']:>10g} INR/kg  {e['kind']:9s} {e['year']} {'e' if e['usgs_estimated'] else ' '} {e['row']['value']:>8s} {e['row']['unit']:24s} vs wiki x{ratio if ratio is None else round(ratio, 2)}{flag}")
