"""Checks DENSITY of build_ipcc_ghg_factors.py against the "Fuel properties" sheet of each edition.
Usage: python check_density.py <repo root> <out csv> year=workbook [...]   (.xls, .xlsx or .xlsm)
A workbook may also hold a "Historic fuel properties" sheet; every (fuel, year) pair found is compared."""
import csv, importlib.util, re, sys
from pathlib import Path
root = Path(sys.argv[1]); out = sys.argv[2]; files = dict(a.split('=', 1) for a in sys.argv[3:])
spec = importlib.util.spec_from_file_location('b', root / 'carbonless_backend/emissions/data/build_ipcc_ghg_factors.py')
b = importlib.util.module_from_spec(spec); spec.loader.exec_module(b)
want = {b.DENSITY_ROWS[f].lower(): f for f in b.DENSITY_FUELS}
want.update({'diesel': 'diesel', 'petrol': 'petrol'})      # 2014 and 2015 editions have one diesel and one petrol row

def sheets(path):
    if path.lower().endswith('.xls'):
        import xlrd
        wb = xlrd.open_workbook(path)
        for sn in wb.sheet_names():
            if 'fuel properties' in sn.lower():
                sh = wb.sheet_by_name(sn); yield sn, [[None if c == '' else c for c in sh.row_values(i)] for i in range(sh.nrows)]
    else:
        import openpyxl
        wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
        for sn in wb.sheetnames:
            if 'fuel properties' in sn.lower(): yield sn, [list(r) for r in wb[sn].iter_rows(values_only=True)]

res = []
for y, path in sorted(files.items()):
    y = int(y)
    for sn, rows in sheets(path):
        dcol = ycol = None
        for r in rows:
            txt = [str(c).strip().lower() if isinstance(c, str) else c for c in r]
            for i, c in enumerate(txt):
                if isinstance(c, str) and c.replace(' ', '') in ('kg/m3', 'densitykg/m3') and dcol is None: dcol = i
                if isinstance(c, str) and c == 'year' and ycol is None: ycol = i
            name = next((c for c in txt if isinstance(c, str) and c in want), None)
            if name is None or dcol is None: continue
            row_year = y                                   # the year printed on the row itself, when there is one
            for c in r:
                try: v = float(c)
                except (TypeError, ValueError): continue
                if v == int(v) and 2010 <= v <= 2030: row_year = int(v); break
            if row_year not in b.DENSITY or not isinstance(r[dcol], (int, float)): continue
            fuel = want[name]; plat = float(b.DENSITY[row_year][b.DENSITY_FUELS.index(fuel)]); src = float(r[dcol])
            res.append([fuel, row_year, plat, src, f'{Path(path).name} / {sn}', 'OK' if abs(round(src, 3) - plat) < 5e-4 else 'MISMATCH'])
csv.writer(open(out, 'w', newline='', encoding='utf-8')).writerows([['fuel', 'year', 'platform_kg_m3', 'source_kg_m3', 'workbook / sheet', 'status']] + sorted(res, key=lambda x: (x[1], x[0], x[4])))
from collections import Counter
print(Counter((r[1], r[5]) for r in res)); [print(r) for r in res if r[5] != 'OK']
