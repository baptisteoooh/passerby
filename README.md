# Medical text anonymizer (working title)

Clinicians post case notes online to ask for advice. Removing the name is not enough: a job, a town and a hobby can be enough to recognize someone.

This project checks a note before it is posted, on the reader's own computer. Built for ForgeHacks December 2026. Work in progress.

- **Clinical checks** (`src/engine/guard.ts`): plain code that refuses a rewrite when it changes a dose, a side, a negation, an age group or who a finding belongs to.
- **Census data** (`data/`): Vermont and national population files from the US Census Bureau, and disease rates from Orphadata (CC BY 4.0). Rebuilt by `scripts/`.
- **Next**: a small model that runs in the browser, a fictional Vermont to count who could match, a web page and a Chrome extension.

Every patient in this repository is fictional.

```
npm install
npm test
```
