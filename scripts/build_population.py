"""Build data/vermont.json and data/us-age-sex.json from US Census Bureau files.

Usage: python scripts/build_population.py CACHE_DIR

Sources (public domain, US Census Bureau):
- ACS 2020-2024 5-year PUMS, Vermont person file (one row per surveyed person)
- ACS PUMS data dictionary 2020-2024 (occupation labels)
- Population Estimates 2024, Vermont towns
- 2020 census tract to 2020 PUMA relationship file
- Population Estimates 2024, United States by single year of age and sex

Identical rows are merged; survey weights are summed. No name or address
exists in any of these files.
"""

import collections
import csv
import io
import json
import pathlib
import sys
import urllib.request
import zipfile

BASE = "https://www2.census.gov/"
FILES = {
    "csv_pvt.zip": "programs-surveys/acs/data/pums/2024/5-Year/csv_pvt.zip",
    "dict.csv": "programs-surveys/acs/tech_docs/pums/data_dict/PUMS_Data_Dictionary_2020-2024.csv",
    "towns.csv": "programs-surveys/popest/datasets/2020-2024/cities/totals/sub-est2024_50.csv",
    "us_agesex.csv": "programs-surveys/popest/datasets/2020-2024/national/asrh/nc-est2024-agesex-res.csv",
    "tract_puma.txt": "geo/docs/maps-data/data/rel2020/2020_Census_Tract_to_2020_PUMA.txt",
}
OWN_CHILD = {"25", "26", "27"}  # biological, adopted, step
PARENT = {"20", "21", "22", "23", "24"}  # reference person, spouse or partner
DATA = pathlib.Path(__file__).resolve().parent.parent / "data"
OUTPUT = DATA / "vermont.json"


def fetch(cache, name):
    path = cache / name
    if not path.exists():
        urllib.request.urlretrieve(BASE + FILES[name], path)
    return path


def main():
    cache = pathlib.Path(sys.argv[1])
    cache.mkdir(parents=True, exist_ok=True)

    with zipfile.ZipFile(fetch(cache, "csv_pvt.zip")) as archive:
        with archive.open("psam_p50.csv") as raw:
            people = list(csv.DictReader(io.TextIOWrapper(raw, "utf-8")))

    child_ages = collections.defaultdict(collections.Counter)
    for person in people:
        if person["RELSHIPP"] in OWN_CHILD and int(person["AGEP"]) < 18:
            child_ages[person["SERIALNO"]][int(person["AGEP"])] += 1

    merged = collections.defaultdict(lambda: [0, 0])
    pumas = collections.Counter()
    for person in people:
        ages = child_ages[person["SERIALNO"]] if person["RELSHIPP"] in PARENT else {}
        same_age = max(ages.values(), default=0)
        key = (
            person["PUMA"],
            int(person["AGEP"]),
            int(person["SEX"]),  # 1 male, 2 female
            person["OCCP"],
            int(person["MAR"]),
            sum(ages.values()),
            same_age if same_age > 1 else 0,
        )
        weight = int(person["PWGTP"])
        merged[key][0] += weight
        merged[key][1] += 1
        pumas[person["PUMA"]] += weight

    used = {key[3] for key in merged if key[3]}
    occupations = {}
    with open(fetch(cache, "dict.csv"), encoding="utf-8-sig", newline="") as handle:
        for row in csv.reader(handle):
            if len(row) > 6 and row[0] == "VAL" and row[1] == "OCCP" and row[4] in used:
                occupations[row[4]] = row[6]
    missing = used - occupations.keys()
    if missing:
        raise SystemExit(f"Occupation codes without a label: {sorted(missing)}")

    county_puma = collections.defaultdict(set)
    with open(fetch(cache, "tract_puma.txt"), encoding="utf-8-sig", newline="") as handle:
        for row in csv.DictReader(handle):
            if row["STATEFP"] == "50":
                county_puma[row["COUNTYFP"]].add(row["PUMA5CE"])

    towns = []
    with open(fetch(cache, "towns.csv"), encoding="latin-1", newline="") as handle:
        for row in csv.DictReader(handle):
            population = int(row["POPESTIMATE2024"])
            if row["SUMLEV"] == "061" and population > 0:
                (puma,) = county_puma[row["COUNTY"]]  # fails if a county spans two PUMAs
                towns.append([row["NAME"], puma, population])

    result = {
        "source": "US Census Bureau, ACS 2020-2024 5-year PUMS and Population Estimates 2024",
        "state": "Vermont",
        "respondents": len(people),
        "population": sum(pumas.values()),
        "pumas": dict(sorted(pumas.items())),
        "towns": sorted(towns),
        "occupations": dict(sorted(occupations.items())),
        "columns": ["puma", "age", "sex", "occupation", "marital", "children",
                    "sameAgeChildren", "weight", "records"],
        "rows": [[*key, *value] for key, value in sorted(merged.items())],
    }
    OUTPUT.parent.mkdir(exist_ok=True)
    OUTPUT.write_text(json.dumps(result, separators=(",", ":")) + "\n", encoding="utf-8", newline="\n")
    print(f"{len(people)} respondents, {result['population']} people, "
          f"{len(result['rows'])} rows, {len(towns)} towns, {OUTPUT.stat().st_size} bytes")

    by_sex = {"1": {}, "2": {}}
    with open(fetch(cache, "us_agesex.csv"), encoding="utf-8-sig", newline="") as handle:
        for row in csv.DictReader(handle):
            if row["SEX"] in by_sex and row["AGE"] != "999":
                by_sex[row["SEX"]][int(row["AGE"])] = int(row["POPESTIMATE2024"])
    national = {
        "source": "US Census Bureau, Population Estimates 2024",
        "male": [by_sex["1"][age] for age in range(101)],  # index = age, 100 means 100+
        "female": [by_sex["2"][age] for age in range(101)],
    }
    (DATA / "us-age-sex.json").write_text(
        json.dumps(national, separators=(",", ":")) + "\n", encoding="utf-8", newline="\n")
    print(sum(national["male"]) + sum(national["female"]), "people in the United States")


if __name__ == "__main__":
    main()
