"""Build data/conditions.json: published point prevalence of rare diseases.

Usage: python scripts/build_conditions.py CACHE_DIR

Source: Orphadata, "Epidemiology: prevalence" (Orphanet, INSERM), CC BY 4.0.
https://www.orphadata.com/data/xml/en_product9_prev.xml

Only point prevalence is kept, for the United States, the world or Europe. The
lowest published value wins, because a group estimated too large is the
dangerous mistake for privacy. When only a class is published ("1-5 / 10 000")
its lower end is used. Diseases known only as "<1 / 1 000 000" have no usable
lower end: they are listed with a null rate so the app can still notice them.
"""

import json
import pathlib
import sys
import urllib.request
import xml.etree.ElementTree as ElementTree

URL = "https://www.orphadata.com/data/xml/en_product9_prev.xml"
SCOPES = ["UNITED STATES", "WORLDWIDE", "EUROPE"]
CLASS_LOWER_END = {  # per 100,000
    ">1 / 1000": 100, "6-9 / 10 000": 60, "1-5 / 10 000": 10,
    "1-9 / 100 000": 1, "1-9 / 1 000 000": 0.1,
}
OUTPUT = pathlib.Path(__file__).resolve().parent.parent / "data" / "conditions.json"


def main():
    cache = pathlib.Path(sys.argv[1])
    cache.mkdir(parents=True, exist_ok=True)
    path = cache / "orpha_prev.xml"
    if not path.exists():
        urllib.request.urlretrieve(URL, path)

    conditions = {}
    for disorder in ElementTree.parse(path).getroot().find("DisorderList"):
        rates = []
        listed = False
        for entry in disorder.iter("Prevalence"):
            scope = (entry.findtext("Country/Name")
                     or entry.findtext("PrevalenceContinent/Name") or "").upper()
            if entry.findtext("PrevalenceType/Name") != "Point prevalence" or scope not in SCOPES:
                continue
            listed = True
            rate = (float(entry.findtext("AverageValue") or 0)
                    or CLASS_LOWER_END.get(entry.findtext("PrevalenceClass/Name"), 0))
            if rate > 0:
                rates.append((rate, scope.title()))
        if listed:
            rate, scope = min(rates, default=(None, None))
            conditions[disorder.findtext("Name")] = [rate and round(rate, 4), scope, disorder.findtext("OrphaCode")]

    result = {
        "source": "Orphadata, epidemiology product 9, (c) INSERM, CC BY 4.0",
        "columns": ["per100k", "scope", "orphaCode"],
        "conditions": dict(sorted(conditions.items())),
    }
    OUTPUT.write_text(json.dumps(result, ensure_ascii=False, separators=(",", ":")) + "\n",
                      encoding="utf-8", newline="\n")
    print(len(conditions), "conditions,", OUTPUT.stat().st_size, "bytes")


if __name__ == "__main__":
    main()
