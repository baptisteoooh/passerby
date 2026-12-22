# Results of the rewriting model (22 December 2026)

Model: Qwen3.5-2B, LoRA, 2,761 training sentences written by Gemma 12B and filtered by code. 4-bit GGUF, 1.29 GB. All notes are fictional.

"Code" means the checks in `src/engine` accept the rewrite. "Code and judge" adds a second opinion by Gemma 12B, which is also the teacher and sometimes refuses good rewrites.

| Exam | Tries | Code | Code and judge |
|---|---|---|---|
| dev (57), untrained model | 1 | not measured with the final checks | |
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
