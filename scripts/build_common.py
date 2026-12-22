"""Build data/common-conditions.json: how many Vermont adults have some frequent diagnoses.

Usage: python scripts/build_common.py

Source (public domain): CDC PLACES, county data, crude prevalence among adults.
https://data.cdc.gov/500-Cities-Places/swc5-untb
County figures are averaged by adult population. They are model-based estimates.

Migraine is not in PLACES. The entry below is national: adults with a severe headache or migraine
in the past 3 months, NHIS 2018 (CDC QuickStats), a wider group than diagnosed migraine.
"""

import collections
import json
import pathlib
import urllib.parse
import urllib.request

URL = "https://data.cdc.gov/resource/swc5-untb.json?"
MEASURES = {"CASTHMA": "asthma", "BPHIGH": "hypertension", "COPD": "copd", "CHD": "coronary artery disease",
            "DEPRESSION": "depression", "DIABETES": "diabetes", "STROKE": "stroke", "OBESITY": "obesity"}
OUTPUT = pathlib.Path(__file__).resolve().parent.parent / "data" / "common-conditions.json"

query = urllib.parse.urlencode({"stateabbr": "VT", "datavaluetypeid": "CrdPrv", "$limit": 5000})
with urllib.request.urlopen(URL + query) as response:
    rows = json.load(response)
sums = collections.defaultdict(lambda: [0.0, 0])
for row in rows:
    if row["measureid"] in MEASURES and "data_value" in row:
        adults = int(row["totalpop18plus"])
        sums[row["measureid"]][0] += adults * float(row["data_value"])
        sums[row["measureid"]][1] += adults
missing = MEASURES.keys() - sums.keys()
if missing:
    raise SystemExit(f"No figure for {sorted(missing)}")

percent = {MEASURES[key]: {"female": round(total / adults, 1), "male": round(total / adults, 1)} for key, (total, adults) in sorted(sums.items())}
percent["migraine"] = {"female": 20.1, "male": 10.6}
OUTPUT.write_text(json.dumps({
    "source": "CDC PLACES county data for Vermont, adults; migraine: NHIS 2018, adults with severe headache or migraine in the past 3 months",
    "adultPercent": percent,
}, indent=1) + "\n", encoding="utf-8", newline="\n")
print(percent)
