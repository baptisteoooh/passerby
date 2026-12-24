# Microsoft Presidio with its default settings, on the same 40 `final` notes (presidio-analyzer 2.2.366, en_core_web_lg 3.8.0).
# Usage: python training/cloud/presidio.py training/eval/clues-final.json training/cloud/presidio.json
import json, sys
from importlib.metadata import version
from presidio_analyzer import AnalyzerEngine
from presidio_anonymizer import AnonymizerEngine
notes = json.load(open(sys.argv[1], encoding="utf-8"))
analyzer, anonymizer = AnalyzerEngine(), AnonymizerEngine()
out, kinds = {}, {}
for case in notes:
    found = analyzer.analyze(text=case["note"], language="en")
    for f in found: kinds[f.entity_type] = kinds.get(f.entity_type, 0) + 1
    out[case["id"]] = anonymizer.anonymize(text=case["note"], analyzer_results=found).text
json.dump(out, open(sys.argv[2], "w", encoding="utf-8", newline="\n"), indent=1, ensure_ascii=False)
print(version("presidio-analyzer"), version("en_core_web_lg"), kinds)
