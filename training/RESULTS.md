# Results of the rewriting model (22 December 2026)

Model: Qwen3.5-2B, LoRA, 2,761 training sentences written by Gemma 12B and filtered by code. 4-bit GGUF, 1.29 GB. All notes are fictional.

"Code" means the checks in `src/engine` accept the rewrite. "Code and judge" adds a second opinion by Gemma 12B, which is also the teacher and sometimes refuses good rewrites.

| Exam | Tries | Code | Code and judge |
|---|---|---|---|
| dev (57), untrained model, 16-bit | 1 | 4 | not measured |
| dev (57), trained, 16-bit | 1 | 37 | not measured |
| dev (57), trained, 8-bit | 1 | 36 | 27 |
| dev (57), trained, 8-bit | up to 4 rounds | 43 | 29 |
| dev (57), trained, 4-bit | up to 4 rounds | 45 | not measured |
| dev (57), Gemma 12B itself | 1 | 40 | 31 |
| **final (47), trained, 4-bit** | up to 4 rounds | **41** | **29** |

- `dev` guided the work, so its score is flattering. `final` was taken once, at commit 34a4bd5, by a frozen model.
- On the 14 `dev` sentences where code and judge disagreed, a person refused 3: 40 of 57 would then be good. That person did not review the other 29.
- Reading the 41 accepted `final` answers showed one dangerous error that code and judge both missed: the mother's heavy periods were told as the patient's. The check was fixed afterwards; the score above was not changed. Others invent or garble something (v17-6, v21-6, v26-2) or lose the cause of the illness (v02-1, v15-1).
- So a person must approve every rewrite.

Chrome, RTX 3060 (WebGPU): 8 s to load, 0.9 s per sentence, 1.0 s with the retry loop (median), 9 s at worst. Without a graphics card (12 threads): about 7.5 s per sentence.

# Results of the clue finder (22 December 2026)

Model: ModernBERT-base (150 million weights), trained 66 seconds on 1,351 fictional notes written and marked by Gemma 12B. 8-bit ONNX, 164 MB. It works together with the rules of `survey.ts`.

| Exam | Clues found | False alarms | Notes without clues left alone |
|---|---|---|---|
| dev (40 notes, 92 clues), rules only | 16 (17 %) | 4 | 10 of 10 |
| dev, model and rules | 87 (95 %) | 7 | 8 of 10 |
| final (40 notes, 50 clues), rules only | 5 (10 %) | 0 | 12 of 12 |
| **final, model and rules** | **48 (96 %)** | **7** | 10 of 12 |

- The target (85 % found, at most 12 false alarms) and the labels were fixed before any training. The labels were written by an AI assistant, not by a clinician.
- A clue is found when half of its letters are covered. Phrases labelled optional count neither way.
- `dev` guided the work. `final` was taken once, at commit 1c59644. No run of 7 words is shared between `final` and the training notes.
- Missed in `final`: arguing against the school budget at the town meeting, and "the whole town is asking how he's doing".

Chrome, one note (measured with an earlier training of the same size): 0.06 s with a graphics card (WebGPU), 0.8 s without.

# The whole tool, and cloud models on the same notes (22 December 2026)

40 `final` notes, run once at commit 91e96bb with both small models on this computer. "Ready" changes are accepted, sentences left to the person stay unchanged. The cloud models rewrote the same notes in one call, with a strict privacy prompt. Same measure for all: a clue is still told when half of its telling words remain.

| | Clues still told (of 50) | Median number of fictional residents who fit | Notes with fewer than 100 | Medical values lost (of 122) |
|---|---|---|---|---|
| Original notes | 50 | 3,392 | 11 | 0 |
| **This tool, offline, nobody helping** | **10** | **29,340** | **4** | **0** |
| Microsoft Presidio 2.2.366, default settings | 45 | 42,053 | 4 | 3 |
| Claude Haiku 5.5, cloud | 0 | 17,194 | 5 | 0 |
| Claude Sonnet 5.6, cloud | 1 | 36,526 | 3 | 0 |
| Claude Opus 5.6, cloud | 0 | 39,234 | 3 | 0 |

- 8 of the 10 clues left by this tool are in sentences it hands to the person, with the reason. 2 stay without a warning (v34, v36).
- **Correction, 23 December.** This table first gave 21 clues to Claude Haiku. That was our mistake: Haiku adds a list of its changes, which quotes the original words, and we had scored the list with the note. On the note alone, it leaves none. The prompt, the answers and the script are now in `training/cloud`.
- The measure comes from our own code (`stillTold` in `src/engine/rewrite.ts`): Passerby uses it to accept or refuse a rewrite, so it favors this tool.
- **24 December.** The original notes under 100 residents went from 10 to 11: the count now reads a town written after a comma ("8-month-old boy, St. Johnsbury"). No other number of this table changed.
- **Presidio** was added on 23 December. It looks for names, dates, places and numbers, not for jobs or family stories, so this measure is outside its main job. It takes most ages out as dates, which is why more residents fit its notes than ours, and it also hides delays such as "three weeks". Its 45 clues left are printed by `score.ts`. We used it as it comes, without tuning.
- These are the notes of the rewriting exam above. The models were frozen, but some checks in the code changed after that exam (commits 7afbc05 and 91e96bb), so this is not a first look at these notes.
- Cloud models had one try. This tool may try a sentence up to four times.
- Cloud models still rewrite better. They also receive the patient's note; this tool sends nothing.
- "Medical values" are numbers with a unit. They do not show every loss: in v17 "passed out" disappeared with the match, and nothing warned about it. The check was added afterwards, and the table was not changed.
- Notes that stay under 100 residents mostly name a very rare disease, which colleagues need to know.
