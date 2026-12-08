# Stage 10: calculations and factors re-checked against the five sources (2026-12-04)

A check only. Nothing in the application was changed. State checked: `main` at `bec67c3`.

## What was checked, and the result

| Check | How | Result |
|---|---|---|
| DEFRA values, every edition 2014–2026 | `audit/stage8/tools/check_defra.py` re-run against the 13 gov.uk flat files | 1,820 of 1,820 equal |
| IPCC / GHG Protocol values | `check_ipcc_ghg.py` re-run (IPCC 2006 tables × GWP document, Aug 2024) | 360 of 360 equal |
| Turkish grid forms | The ministry's page and its four PDFs read again on 2026-12-04 | 2020: 0.427 / 0.462, 2021: 0.445 / 0.479, 2022: 0.445 / 0.478, 2023: 0.436 / 0.469 — all equal to the platform |
| Database after the production seed sequence | Fresh SQLite, `build.sh` order; rows compared with the checked values | 2,180 standard rows and 242 catalogue rows, all as seeded; withheld rows inactive. This is a fresh database: production holds more rows, see "Production" |
| Row chosen for a year | Every catalogue source × 4 standards × inventory years 2013–2027 | 14,100 of 14,100 as the rule says; a later edition is never used |
| Arithmetic of the lookup | Every activity/unit pair × 4 standards × 6 years through `resolve_factor_and_amount`; `calculate_by_slug` for every source | amount × factor in all 831 combinations that have a factor (catalogue 432 of 432; DEFRA 267, IPCC 66, GHG Protocol 66). The other 897 are sources the standard does not publish: not calculated, as designed |
| Per-gas columns | Every row with a split | 1,494 add up to the factor. Of the 149 sources that take an official row, 8 (refrigerant gases) had a split on the catalogue row and have none on the DEFRA row; the report places them by gas name |
| Worked values | natural gas 10,000 m³ in 2025 = 20,667.2 kg; GHG Protocol LPG 2023 = 1.586495, natural gas 2023 = 2.142848, road diesel 2024 = 2.688215, petrol 2024 = 2.345875 | equal |
| Form list vs saved entry | The list of `?entry_year=` against `factor_for_entry` | same row; several editions of one source are reduced to the year's by the form (`EmissionsTab.jsx`, `factorsForYear`) |

## Findings

Found by an independent reading of the code. Findings 1–3, 5–8 and 10–13 were confirmed by reading the cited lines; 4 and 9 are reported, not confirmed. None of them is a wrong factor value of a standard; they are in what is multiplied by what.

### A number that is wrong

1. **Two supplier declarations in one purchase category each take the whole quantity** — `questionnaire/step_entries.py:715-733`. 10,000 kg with declarations of 2.0 and 3.0 kg CO2e/kg gives 50,000 kg CO2e.
2. **Total waste (K3C5-2b): the question promises 467 kg CO2e/tonne, the calculation uses another row** — `step_entries.py:1162-1167`, `questions.js:5141`. 12,000 kg in a 2025 inventory: promised 5,604 kg, calculated 6,246.4 kg (`landfill`, DEFRA 2025, 0.520533).
3. **Business travel (K3C6-2): the "apply RFI?" answer and the hotel class are collected and not used.** Flights are always with radiative forcing; every hotel night is the Türkiye row.
4. **Workspace rows for fuel, electricity and travel are not removed when the answer is changed to something that cannot be calculated** — `questionnaire/workspace_views.py` (not confirmed by a second reading).

### A number that may be wrong (needs the owner or the source)

5. **Catalogue factors whose unit looks wrong** (no official source; untouched by stage 9; used by an inventory on the platform catalogue only — under a factor standard these sources are not calculated): `waste-per-employee-default` 115 "kg/employee/year" used as kg CO2e; `office-space` 0.055, `warehouse` 0.035, `leased-building-downstream` 0.06 per m² described as "per m2/day"; `hotel-standard` 0.082 and `hotel-luxury-5star` 0.164 per night beside rows of 10–33.
6. **Upstream of fuel in an inventory on the platform catalogue**: all litres go on the diesel row (a DEFRA inventory splits by fuel; IPCC and GHG Protocol inventories do not calculate it) (`step_entries.py:821-823`). 10,000 L of LPG gives about 6,000 kg instead of 1,855 kg.
7. **T&D losses for Turkish electricity, inventory on the platform catalogue** (not calculated under a standard): the ministry's factors are consumption-point factors (they include the losses); K3C3 adds `transmission-losses` 0.02 kg/kWh on the same kWh (`step_entries.py:804-806`). 50,000 kWh: 1,000 kg more.
8. **CNG in vehicles is calculated on the LPG per-litre row** (`step_entries.py:544-548`).
9. **"2,500" or "2.500" is read as 2500** (reported, not confirmed) in amount fields, including the refrigerant refill (kg).
10. **Browser preview table** `src/lib/carboniq/emission-factors.js` (Workspace panels) still holds the old catalogue values: truck freight 0.823 against 0.0975 saved, natural gas 2.02 against 2.06672.
11. **Uncertainty total** counts entries of every status and leaves out form, chat and Workspace entries (`questionnaire/uncertainty.py:241`).
12. **ISO report, DEFRA inventory**: CH4, N2O and CO2 fire-suppression refills are printed in the HFC column (`iso_report_pdf.py:351-375`). The total is right.
13. `POST /api/emissions/calculate/` with `factor_id` returns the catalogue value, with `slug` + `year` the official one. No screen calls it.

### Documentation

14. `CLAUDE.md` still names "electricity 50,000 kWh ≈ 20,995 kg" as a guard. The 0.4199 row behind it is retired (inactive since migration 0025); the platform gives 23,450 kg (distribution, 2023 form and later).

## Production

On 2026-12-04 18:44 UTC the backend at Render still answered with the state before `bec67c3` (no official catalogue factors), 34 hours after the push. The same request against a local server at `bec67c3` returns 149 sources with the official factor, so the code is right and the deploy has not happened. Everything above describes `main`, not what users are served.

Production's catalogue also differs from a fresh seed: its public factor list has 294 rows against 240. The 54 extra rows are earlier copies of sources the catalogue still has, left under another reference year (`seed_factors` adds and updates rows, it never retires one). 53 of the 57 sources listed more than once have the same value in every copy, so no amount changes; the reference year printed for them can be the older copy's. One differs: `product-gas-use` has 56.211 (2019) beside the current 56.1 (2024), and an inventory of 2019–2023 on the catalogue takes the older one. The other three are the grid editions, which are meant to be several.

## Not covered

- The suite was not re-run (unchanged code since the green CI run of `bec67c3`).
- `check_density.py` was not re-run; its inputs and the build script are unchanged since stage 8.
- The IPCC EFDB and TUR_NID_2024 supply no row of any standard (stage 7), so there is nothing of theirs to compare.

## Fixes made on the owner's instruction (2026-12-04, branch `fix/stage10-calculation-findings`)

| Finding | What changed | A number changes? |
|---|---|---|
| 1 | A per-kg or per-unit supplier declaration is applied only when it is the one declaration of its category for the year. With more than one, the split of the quantity between suppliers is unknown: those declarations are not applied, each is noted (bilingual, "not calculated"), and the quantity is calculated as it is without a declaration. Declarations given as a total (t CO2e) are counted as before. `step_entries._shared_quantity_categories` | Yes, only for a category that had several per-quantity declarations |
| 2 | The question's wording no longer promises 467 kg CO2e/tonne; it says the landfill (general waste) factor of the inventory's standard and year is used. The calculation is unchanged: `landfill` is DEFRA's "Commercial and industrial waste", the row for a company's general waste (stage 7 re-review), and a test pins it | No |
| 3 | The two fields say what they are: the RFI preference and the hotel category are recorded only. The message states that the flight factors already include radiative forcing and that every hotel night uses one factor. The calculation is unchanged (it is pinned by `test_travel_hotel_turkey_and_no_rfi_multiplier`); honouring a "no RF" answer would need DEFRA's "without RF" rows, which the platform does not hold | No |
| 4 | Workspace sync removes the report's own Workspace rows that this run did not calculate (a cleared field, a shipment list emptied, a fuel or unit with no factor), instead of leaving the earlier amount in the totals. `workspace_views._write_workspace_entries` | Yes, a stale amount leaves the totals |

Tests: `questionnaire/test_stage10_fixes.py` (7). `carboniq_labels.json` regenerated from `questions.js` (two labels); `carboniq_schema.json` reproduces unchanged.

Findings 5–14 are untouched.

## Second set of fixes (2026-12-04, branch `fix/stage10-upstream-td-cng`)

| Finding | What changed | A number changes? |
|---|---|---|
| 6 | An inventory on the platform catalogue puts the upstream of petrol, fuel oil and LPG on the DEFRA row of that fuel of the inventory year (`fuel-extraction-petrol`, `-fuel-oil`, `-lpg`), as a DEFRA inventory does. Diesel stays on the catalogue's source, which already takes DEFRA's diesel row. A fuel DEFRA has no row for at or before the year stays on the catalogue source, as before. `step_entries._upstream_energy`, `_resolve` | Yes, when the answers are saved again: 10,000 L of LPG in 2025 gives 1,855.1 kg instead of 6,110.1 kg |
| 7 | No T&D losses are added in Category 3 for electricity on the Turkish grid: the ministry's consumption-point factor used in Scope 2 already holds them. A method note on K3C3-INFO states the kWh concerned. Electricity on another country's grid keeps its T&D amount. `step_entries._turkish_grid_sites`, `turkish_grid_kwh` | Yes, catalogue inventories only (a standard never calculated this source): 50,000 kWh loses 1,000 kg |
| 8 | The fuel option "LPG / natural gas (CNG/LNG)" says that it is calculated with the LPG factor, in the option's label and in a method note on the vehicle question. The question takes litres or km only and one option covers both fuels, so a CNG amount cannot be told apart: the calculation is unchanged | No |

Three tests that pinned T&D losses on Turkish electricity and one that pinned a single upstream activity on the catalogue were updated to the values above. New tests: `UpstreamEnergyTests` in `questionnaire/test_stage10_fixes.py`.

Still open: findings 5 and 9–14, and CNG as a fuel of its own (it needs its own option and a unit in kg or m³).

## Third set (2026-12-04, branch `fix/stage10-gas-column-and-guard`)

| Finding | What changed | A number changes? |
|---|---|---|
| 12 | A fugitive row with no per-gas split that names methane, nitrous oxide or carbon dioxide is printed in that gas's own column of the ISO report, not under HFC. `iso_report_pdf.gas_column_for` | No total changes; the gas columns do |
| 14 | `CLAUDE.md` states the electricity guard the platform gives: 50,000 kWh on the Turkish grid, distribution, 2023 or later = 23,450 kg | No |

## Fourth set (2026-12-06, finding 10, on the owner's instruction)

The browser's preview table (`src/lib/carboniq/emission-factors.js`) now holds what the backend calculates for one unit in a 2025 inventory of a company in Türkiye on the platform catalogue, read from `resolve_factor_and_amount`, the function the Workspace save uses. No saved amount changes: only what is shown before saving.

| Preview | Was | Now (saved value) |
|---|---|---|
| Road freight, per tonne-km | 0.823134 | 0.10163 |
| Air freight, per tonne-km | 0.602 | 0.89939 |
| Rail freight, per tonne-km | 0.022 | 0.02779 |
| Short-haul flight, per km | 0.255 | 0.14253 |
| Long-haul flight, per km | 0.150 | 0.14253 |
| Domestic flight, per km | 0.232 | 0.22928 |
| Rental car, per km | 0.1698 | 0.16725 |
| Natural gas, m³ / kWh / GJ | 2.02 / 0.18316 / 56.211 | 2.06672 / 0.18296 / 56.1543 |
| Diesel, litre | 2.68 | 2.655172 |
| LPG, litre | 1.51468 | 1.55713 |
| Fuel oil, litre | 3.18 | 3.084414 |
| Coal, kg | 2.42 | 2.45 |

Electricity (0.469), train (0.035) and sea freight were already equal. The retired grid value 0.4199 was still shown as "the value used in this system" in the electricity panel, the chat estimate and three help texts; they now state 0.469 (ministry form 2023, distribution line; 0.436 on the transmission line), in both languages.

`questionnaire/test_preview_factors.py` compares every preview line that is saved with the backend and fails when they differ.

Limits, stated in the module: the preview is for 2025 on the catalogue. Another inventory year or a factor standard can give another saved amount (a domestic flight is 0.272577 in 2023).

Seen while doing this, not changed:

- The Workspace offers units the save has no factor for: fuel oil, diesel, LPG and coal in GJ, fuel oil and LPG in kg, biomass in any unit, "other". The preview shows an amount; the save calculates nothing and says nothing (a log line only).
- The upstream transport panel has its own list of eleven modes with their own factors (HGV full 0.062, van 0.246, air short-haul 2.12 …). The save knows four activities: every road mode is calculated at 0.10163, every sea and inland-water mode at 0.01612, rail at 0.02779, air at 0.89939. The panel's total can differ from the saved total by a factor of two or more.

## Fifth set (2026-12-06, finding 9, on the owner's decision)

Confirmed, and it was deliberate: an amount with one separator and exactly three digits after it ("2,500", "2.500", "15.000") was read as thousands everywhere. For "15.000 kWh" that is what is meant; a refrigerant refill typed "2,500 kg" in the Turkish way is 2.5 kg and was saved as 2,500 kg. The text does not say which. The owner chose: such an amount is refused when it is entered.

| Where | What happens now |
|---|---|
| Questionnaire (plain amounts, amounts with a unit, fields of compound answers), in the browser and at the step endpoint | Refused with a message in the page's language: `"2,500" can be read two ways. For 2500, type it without a separator: 2500. For a decimal number, type 2.5000.` |
| Dashboard forms (entry, edit, custom request, own factor, Scope 3 entry, reduction target) and the four Workspace panels | Refused before saving, same message |
| Answers already saved | Unchanged and calculated as before (`"15.000"` is still 15,000): the rule is at entry only, pinned by a test |

Three faults of the same kind found on the way and fixed:

- The step endpoint accepted `"2.500"` as the number 2.5 (its range checks used 2.5) while the calculation read the same text as 2,500. It is refused now.
- A typed `2,1250` (2.125) was sent as `"2.125"`, which the calculation reads as 2,125. The browser now keeps a fourth decimal (`"2.1250"`), which is read as 2.125.
- The suggestion card of the Workspace chat read the value of a number input (always `2.125` for 2.125) with the localized parser, as 2,125. It reads it as the number it is.

Eleven test fixtures that submitted `'1.000 litre'` and one `'10.000 km'` now submit the same amounts as `'1000 litre'` and `'10000 km'`; no expected figure changed.

Not changed: the chat's free-text parser ("Ocak'ta 5.000 kWh elektrik kullandık") still reads a grouped amount as thousands. It proposes an entry that states the amount it read and is saved only on confirmation.

Tests: `questionnaire/test_ambiguous_amount.py` (9), three cases in `scripts/test-carboniq-validation.mjs`.

## Sixth set (2026-12-06, finding 11, on the owner's decision)

The uncertainty of an inventory now counts exactly what the inventory total counts (`questionnaire/uncertainty.py`).

| Part | Before | Now |
|---|---|---|
| Status | Entries of every status: an entry waiting for approval, a change waiting next to the approved value (so the same source twice) and drafts | Approved entries only, as the total |
| Entries made in the form, the chat or the Workspace | Left out: they have no question to record a data source on | Counted as an estimate (activity data ±20 %, the reading the specification already gives a question whose source is not chosen), with the uncertainty of their factor |
| Approved custom requests (in the total) | Left out | Counted as an estimate, factor base 30 % (an own factor) plus the add-on of its unit |

Such a row has no question: it is listed as "Entry outside the questionnaire" / "Approved custom request", raises no advisor item and does not stop a signature. The ISO report states how many amounts and what share of the emissions were entered outside the questionnaire, and no longer calls the total "questionnaire emissions". A figure recorded with an earlier signature is printed as it was signed.

No emission changes. The uncertainty percentage and interval of an inventory that has such entries, or entries waiting for approval, change.

Tests: `UncertaintyCountsWhatTheTotalCountsTests` in `questionnaire/test_stage10_fixes.py` (4).

## Seventh set (2026-12-08, finding 5, on the owner's decisions)

Six catalogue rows had a value that did not fit what it was used for, and no published source to correct it from.

| Row | Was | Now |
|---|---|---|
| `waste-per-employee-default` 115 (K3C5-1 "no data") | 115 kg CO2e per employee; the figure is a waste mass, "kg/employee/year" | Employees × 115 kg of waste, with the landfill (commercial and industrial waste) factor of the inventory's standard and year, the row the total-waste question uses. 2025, DEFRA 0.5205327: 59.9 kg CO2e per employee. A method note states the estimate in both languages. Under IPCC / GHG Protocol, which publish no landfill row, it is not calculated, as the total-waste question |
| `office-space` 0.055, `warehouse` 0.035 (K3C8-1), `leased-building-downstream` 0.06 (K3C13-1), per m² | 1,000 m² of office = 55 kg a year; the reference said "per m²/day" | An area alone is not calculated: no published factor per m². A bilingual note on the row asks for the building's annual energy (kWh); the declared-kWh path, calculated with the official factor of the energy, is unchanged. The question texts no longer promise an area estimate. The Scope 3 entry form no longer offers these three sub-types |
| `hotel-standard` 0.082, `hotel-luxury-5star` 0.164 per night (entry form) | Beside the DEFRA hotel rows of 10–33 kg | No longer offered. A hotel night uses the DEFRA hotel rows (the questionnaire always used `hotel-turkey`) |

The six rows are kept, inactive and not default, with their values unchanged (`seed_data.RETIRED_CATALOGUE`, applied by `seed_factors` on the next deploy; the frozen catalogue list and its baseline are untouched): entries may point at them. Saved amounts change only when their answers are saved again; unsigned legacy inventories are not recalculated automatically, signed ones never. The public factor list goes from 240 to 234 rows.

Tests: `Finding5Tests` in `questionnaire/test_stage10_fixes.py` (4). `carboniq_labels.json` regenerated from `questions.js`; `carboniq_schema.json` reproduces unchanged.

Seen, not changed: `hotel-global-avg` 20.6 and `hotel-luxury` 33.4 name DEFRA 2024 as their reference, but DEFRA publishes hotel nights by country only, with no global average and no luxury row.

## Eighth set (2026-12-08, finding 13, on the owner's instruction)

`POST /api/emissions/calculate/` named a source two ways and calculated it two ways: with `factor_id`, the row as it is (natural gas 10,000 m³ in 2025: 20,200 kg on the catalogue value 2.02); with `slug` + `country` + `category`, the official row (20,667.2 kg on DEFRA 2025). It now resolves both the way saving an entry does (`entry_standard.factor_for_entry`): the factor standard and the edition of the inventory that would hold the entry, and the official row of a catalogue source that has one. A standard that publishes no row for the source is refused with the same bilingual message as a save. Without a year it is the current year. The answer also states `slug`, `year` and `factor_standard`.

No screen calls this endpoint and nothing is saved by it, so no stored amount changes.

Tests: `CalculateEndpointTests` in `emissions/tests.py` (4): both ways equal the amount a saved entry gets, for 2025 and 2021, and on an inventory on the GHG Protocol.

## Ninth set (2026-12-08, the two hotel rows, on the owner's decision)

`hotel-global-avg` 20.6 and `hotel-luxury` 33.4 kg per night named "DEFRA 2024 – Hotel stay, global average / luxury" as their reference. DEFRA's hotel table, read in the 2024 and 2025 flat files, has 55 rows, all by country (UK, UK London, Turkey, United States, …), with no global average and no luxury row. Both are retired the same way as the rows of finding 5 (`RETIRED_CATALOGUE`: inactive, not default, values unchanged). `hotel-turkey` and `hotel-uk` stay and take DEFRA's row of the inventory year (2025: 32.1 and 10.4). The public factor list goes from 234 to 232 rows. Test: `Finding5Tests.test_the_five_rows_are_no_longer_offered` covers the eight retired rows.

## Production, corrected

The Render dashboard shows every commit deployed (`3ca8a2b` live). The earlier statement that the deploy had not happened was wrong. What is true: the public factor list of production still states no official factor, although 192 of its 294 rows are in `catalogue_official.json` with a matching unit, and the same request against a fresh database at the same commit states 149. The code looks for active rows of the DEFRA / GHG Protocol standards for those sources; in production it finds none. Whether those rows are missing or inactive in the production database can only be read there (Render shell or deploy log); it is not established.

### Cause and fix (2026-12-05, read in the Render shell and settings by the owner)

The production database held no row of any standard: DEFRA 0, IPCC 0, GHG Protocol 0. The service's Build Command was a hand-written command line, not `./build.sh`, so the seed commands added to `build.sh` later never ran in production. The owner ran `seed_defra_factors` and `seed_ipcc_ghg_factors` in the shell (DEFRA 1,820 rows, 1,651 active; IPCC 180; GHG Protocol 180) and set the Build Command to `./build.sh`; the deploy that followed succeeded.

Public factor list of production afterwards, `?entry_year=2025`: 294 rows, 192 with an official factor (154 DEFRA, 38 GHG Protocol), 102 without an official source and unchanged; natural gas 2.06672 kg per m³ (DEFRA 2025). Without a year the list gives the catalogue values, as designed. The earlier text of the Build Command was not recorded, so what else it left out is not known. Entries saved before this are not recalculated.

### Earlier copies of catalogue rows removed (2026-12-06, on the owner's instruction, in the Render shell)

Rule: an active catalogue row (`standard=''`) whose (source, country, year) the seed does not hold, while the seed holds the same source and country under another year and that row is active. Listed first without changing anything: 54 rows, one with another value than its current copy (`product-gas-use` 2019, 56.211 against 56.1). Then applied in one transaction: 49 deleted; 5 made inactive and non-default because entries point at them (`bus` 1, `diesel` 1, `fuel-oil` 1, `motorin-mobile` 2, `truck-freight` 1 — Türkiye rows of 2024; six entries, kept with their amounts). Active catalogue rows: 294 before, 240 after.

Most of the copies carried year 2024 beside a current row of 2006, 2019 or 2023, so an inventory of 2024 or later on the catalogue was given the copy; the values were equal.

Afterwards the public factor list of production equals the list of a fresh database at `296ca93` in every field but the row id, for `?entry_year=2025` (240 rows, 149 official), `?entry_year=2019` (240, 143) and without a year (240, 0). The same rule finds nothing on a fresh database.

Seen while testing, not changed: `seed_factors` reports the two `propane` rows as changed on every run (the seed value 2.99763233 has more decimals than the column) and clears their per-gas split; `seed_gas_splits`, which follows it in `build.sh`, sets it again.

Re-check at `3ca8a2b`: DEFRA 1,820 of 1,820, IPCC / GHG Protocol 360 of 360, selection 14,100 of 14,100, as before.

Still open: CNG as a fuel of its own; the two Workspace points under "Fourth set".
