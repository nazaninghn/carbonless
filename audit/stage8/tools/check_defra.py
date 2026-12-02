"""Independent check of defra_factors.json against the gov.uk flat files (no code shared with the build script).

For every row of the JSON whose year has a flat file: find the DEFRA row named in `defra_row` in that
edition's "Factors by Category" sheet, read its "kg CO2e" value and compare with `defra_value`; check the
unit scaling to the platform unit and the CO2/CH4/N2O split.
Usage: python check_defra.py <repo root> <out csv> year=path [year=path ...]
"""
import csv, json, re, sys
from collections import defaultdict
from pathlib import Path
import openpyxl
root = Path(sys.argv[1]); out = sys.argv[2]
files = dict(a.split('=', 1) for a in sys.argv[3:])
n = lambda s: re.sub(r'\s+', ' ', str(s if s is not None else '')).strip().lower()
TOTAL = {'kg co2e', 'all gases (co2e)'}
GAS = {'co2': {'kg co2e of co2 per unit', 'kg co2e of co2', 'kg co2', 'co2'}, 'ch4': {'kg co2e of ch4 per unit', 'kg co2e of ch4', 'kg ch4', 'ch4'},
       'n2o': {'kg co2e of n2o per unit', 'kg co2e of n2o', 'kg n2o', 'n2o'}}
SCALE = {('kg', 'tonnes'): 0.001, ('gj', 'kWh (Net CV)'): 1000 / 3.6}

def sheet_rows(path):
    """Rows of the "Factors by Category" sheet; .xls through xlrd, .xlsx through openpyxl."""
    if path.lower().endswith('.xls'):
        import xlrd
        sh = xlrd.open_workbook(path).sheet_by_name('Factors by Category')
        return (sh.row_values(i) for i in range(sh.nrows))
    return openpyxl.load_workbook(path, read_only=True, data_only=True)['Factors by Category'].iter_rows(values_only=True)


def load(path):
    hdr = None; rows = []
    for r in sheet_rows(path):
        r = [None if c == '' else c for c in r]
        if hdr is None:
            v = [str(c).strip() if c is not None else '' for c in r]
            if 'Scope' in v and 'Level 1' in v:
                ix = {k: v.index(k) for k in ('Level 1', 'Level 2', 'Level 3', 'Level 4', 'Column Text', 'UOM')}
                ix['ghg'] = v.index('GHG/Unit') if 'GHG/Unit' in v else v.index('GHG')
                ix['f'] = [i for i, c in enumerate(v) if 'Conversion Factor' in c or c == 'Factor'][0]; hdr = ix
            continue
        f = r[hdr['f']]
        if not isinstance(f, (int, float)) or not r[hdr['Level 1']]: continue
        rows.append(([n(r[hdr[k]]) for k in ('Level 1', 'Level 2', 'Level 3', 'Level 4', 'Column Text')], n(r[hdr['UOM']]), n(r[hdr['ghg']]), float(f)))
    return rows

def subseq(need, have):
    it = iter(have); return all(any(x == h for h in it) for x in need)

data = json.load(open(root / 'carbonless_backend/emissions/data/defra_factors.json', encoding='utf-8'))['factors']
withheld = json.load(open(root / 'carbonless_backend/emissions/data/withheld_factors.json', encoding='utf-8'))
wh = json.dumps(withheld)
res = []; stat = defaultdict(int)
for y, path in sorted(files.items()):
    flat = load(path); y = int(y)
    for r in [x for x in data if x['year'] == y]:
        parts = [n(p) for p in r['defra_row'].split(' | ')]
        l1, mid, uom = parts[0], parts[1:-1], parts[-1]
        # the named item is Level 3 of the DEFRA row (so "Biogas" is not also matched as a Level 2 heading)
        def pick(mid):
            return [f for f in flat if f[0][0] == l1 and f[1] == uom and f[0][2] in mid and subseq(mid, [v for v in f[0][1:] if v])]
        cand = pick(mid); note_alias = ''
        if not cand and mid and mid[0] == 'hgv (non-refrigerated, all diesel)':      # Level 2 was renamed in later editions
            cand = pick(['hgv (all diesel)'] + mid[1:]); note_alias = 'Level 2 is "HGV (all diesel)" in this edition'
        if not cand and 'all hgvs' in mid:                                               # the 2026 edition names the row differently
            cand = pick([('average non-refrigerated hgvs' if x == 'all hgvs' else x) for x in mid]); note_alias = 'Level 3 is "Average non-refrigerated HGVs" in this edition'
        elif cand: pass
        elif l1 == 'refrigerant & other':                                 # editions without the Kyoto / non-Kyoto column text
            cand = pick(mid[:-1]); note_alias = 'edition has no Kyoto / non-Kyoto column text for this gas'
        ids = {tuple(f[0]) for f in cand}
        tot = sorted({round(f[3], 8) for f in cand if f[2] in TOTAL})
        note = [note_alias] if note_alias else []
        if not cand: status = 'ROW NOT FOUND'
        elif len(tot) != 1: status = 'AMBIGUOUS'; note.append(f'{len(ids)} DEFRA rows, values {tot[:6]}')
        else:
            src = tot[0]; scale = SCALE.get((r['unit'], r['defra_uom']), 1.0)
            # 2014 and 2015 give the calorific basis in the column text of the source row, with the unit "kWh"
            basis = {f[0][4] for f in cand}
            if r['defra_uom'] == 'kWh' and r['unit'] == 'gj' and basis == {'energy - net cv'}: scale = 1000 / 3.6
            ok_src = abs(src - r['defra_value']) <= 1e-8
            ok_fac = abs(src * scale - r['factor_kg_co2e']) <= max(1e-7, 1e-7 * abs(src * scale))
            status = 'OK' if ok_src and ok_fac else 'VALUE MISMATCH'
            if len(ids) > 1: note.append(f'{len(ids)} DEFRA rows share this value')
            if 'gas' in r and r['gas']:
                for g, labels in GAS.items():
                    gv = sorted({round(f[3], 8) for f in cand if f[2] in labels})
                    if len(gv) != 1 or abs(gv[0] * scale - r['gas'][g]) > max(1e-7, 1e-6 * abs(gv[0] * scale)):
                        status = 'GAS MISMATCH' if status == 'OK' else status; note.append(f'{g}: source {gv}, platform {r["gas"][g]}')
        stat[(y, status)] += 1
        res.append([r['slug'], y, r['unit'], r['factor_kg_co2e'], tot[0] if len(tot) == 1 else '', r['defra_uom'], r['defra_row'],
                    r['match'], 'withheld' if f'"{r["slug"]}"' in wh else '', status, '; '.join(note)])
csv.writer(open(out, 'w', newline='', encoding='utf-8')).writerows(
    [['slug', 'year', 'platform_unit', 'platform_factor', 'defra_flat_value', 'defra_uom', 'defra_row', 'match_kind', 'withheld', 'status', 'note']] + res)
for k in sorted(stat): print(k, stat[k])
for x in res:
    if x[-2] != 'OK': print(x)
