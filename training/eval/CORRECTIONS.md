# Corrections of the exam labels (22 December 2026)

Each exam sentence lists the personal details to remove. Some lists held medical content by mistake, so a model was asked to damage the note.
Rule, fixed before editing: take out only what is clearly a diagnosis, a symptom, a test, a treatment or medical history. Anything debatable was left as it was.
A sentence with no detail left is no longer a test and was removed. No sentence was reworded and no detail was added.

`dev` was corrected after its results had been read; `final` had never been given to any trained model.

## dev.json

| Sentence | Detail | Now | Why |
|---|---|---|---|
| c01-2 | Graves disease was diagnosed six weeks ago | sentence removed | diagnosis and its date |
| c15-7 | relative energy deficiency in sport | sentence removed | diagnosis |
| c16-1 | twins | not listed any more | type of pregnancy |
| c16-2 | four cycles of IVF | not listed any more | treatment |
| c16-3 | twin | sentence removed | "twin" is part of the disease name |
| c16-4 | twin | sentence removed | "donor twin" is the medical name of the fetus |
| c17-3 | began with left optic neuritis nine years ago | sentence removed | first sign of the disease |
| c17-4 | received natalizumab 300 mg every four weeks for 27 infusions | sentence removed | drug, dose and duration |
| c23-2 | waving from a hay wagon, and fainted twenty minutes later | waving from a hay wagon | fainting and its delay are medical |
| c25-5 | viral | sentence removed | "viral" belongs to "viral load" |
| c33-5 | infant | sentence removed | "infant" belongs to "infantile spasms" |
| c33-11 | Eye follow-up has been arranged | sentence removed | planned medical follow-up |
| c38-7 | Her mother had a clot at 35 | at 35 | the mother's clot is family history; only her exact age is personal |

66 sentences before, 57 after.

## final.json

| Sentence | Detail | Now | Why |
|---|---|---|---|
| v06-7 | low weight (47 kg) | sentence removed | weight used to set the treatment |
| v09-2 | His big sister had Kawasaki disease at this same hospital two years ago | at this same hospital two years ago | the sister's disease is family history |
| v21-1 | started 3 weeks ago with fever | not listed any more | symptom and its date |
| v22-1 | walker | not listed any more | walking aid, functional state |
| v34-1 | fainted at the town meeting last month | at the town meeting last month | fainting is the symptom |
| v34-4 | ECG at our clinic | at our clinic | the ECG is a test |
| v35-2 | Menarche at 12 | sentence removed | gynecological history |
| v40-6 | Got amoxicillin at urgent care | at urgent care | the drug explains the rash |

49 sentences before, 47 after.
