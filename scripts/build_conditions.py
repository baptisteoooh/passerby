"""Build data/conditions.json: published point prevalence of rare diseases.

Usage: python scripts/build_conditions.py CACHE_DIR

Source: Orphadata, "Epidemiology: prevalence" (Orphanet, INSERM), CC BY 4.0.
https://www.orphadata.com/data/xml/en_product9_prev.xml

Only point prevalence is kept. Scope order: United States, Worldwide, Europe.
When a scope has several values the lowest is used, because a group estimated
too large is the dangerous mistake for privacy. Diseases published only as
"<1 / 1 000 000" get that upper limit (0.1 per 100,000).
"""

import json
import pathlib
import sys
import urllib.request
import xml.etree.ElementTree as ElementTree

URL = "https://www.orphadata.com/data/xml/en_product9_prev.xml"
ULTRA_RARE = "<1 / 1 000 000"
SCOPES = ["UNITED STATES", "WORLDWIDE", "EUROPE"]
OUTPUT = pathlib.Path(__file__).resolve().parent.parent / "data" / "conditions.json"


def main():
    cache = pathlib.Path(sys.argv[1])
    cache.mkdir(parents=True, exist_ok=True)
    path = cache / "orpha_prev.xml"
    if not path.exists():
        urllib.request.urlretrieve(URL, path)

    conditions = {}
    for disorder in ElementTree.parse(path).getroot().find("DisorderList"):
        values = {}
        for entry in disorder.iter("Prevalence"):
            rate = float(entry.findtext("AverageValue") or 0)
            if rate == 0 and entry.findtext("PrevalenceClass/Name") == ULTRA_RARE:
                rate = 0.1
            scope = (entry.findtext("Country/Name")
                     or entry.findtext("PrevalenceContinent/Name") or "").upper()
            if (entry.findtext("PrevalenceType/Name") == "Point prevalence"
                    and rate > 0 and scope in SCOPES):
                values.setdefault(scope, []).append(rate)
        for scope in SCOPES:
            if scope in values:
                conditions[disorder.findtext("Name")] = [
                    round(min(values[scope]), 4), scope.title(), disorder.findtext("OrphaCode")]
                break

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
