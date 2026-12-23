# Passerby

Website: https://passerby-seven.vercel.app · Models: https://huggingface.co/baptisteoooh/passerby

**Share the case, not the patient.**

Doctors post hard cases online to ask colleagues for help. They remove the name. It is often not enough: *"29M, snowboard instructor in Ludlow, one of identical twins"* matches 16 residents of our fictional Vermont, before anyone looks for the twin.

Passerby is a Chrome extension. Before the doctor posts, it finds the phrases that could reveal the patient, counts how many people still match, and rewrites those phrases. Two small models that we fine-tuned do the work **on the doctor's own computer**. The note is never sent anywhere.

Built for ForgeHacks December 2026. Every patient in this repository is fictional.

## Results

Each final exam was taken once, by a frozen model, on notes it had never seen. The full story, with the errors, is in [training/RESULTS.md](training/RESULTS.md).

| | Before our training | After |
|---|---|---|
| **Finder**: clues found, final exam | 5 of 50 (our rules alone) | **48 of 50** |
| **Writer**: rewrites accepted by our checks, first try, 57 development sentences | 4 (the original Qwen3.5 2B) | **37** |
| **Writer**: final exam, with up to four tries | not measured | **41 of 47** |

The whole tool on 40 unseen notes with 50 clues, next to cloud models that rewrote the same notes:

| | Clues left | Medical values lost (of 122) | Does the note leave your computer? |
|---|---|---|---|
| Claude Haiku 5.5 | 21 | 0 | yes |
| **Passerby** | **10** | **0** | **no** |
| Claude Sonnet 5.6 | 1 | 0 | yes |
| Claude Opus 5.6 | 0 | 0 | yes |

Only 2 of the 50 clues slipped through without a warning: Passerby flagged the other 8 for the doctor. A large cloud model still rewrites better. It has to receive the patient's note first.

## How it works

1. **Find** (`src/engine/survey.ts`, `clue-model.ts`): rules, plus ModernBERT (150 million weights) fine-tuned on 1,351 fictional notes. It marks jobs, places, family, events. 164 MB, 0.06 s per note with a graphics card.
2. **Count** (`town.ts`, `trace.ts`): a fictional Vermont of 647,106 residents, built from census records. Plain code filters them by sex, age, town and job. No model ever invents a number.
3. **Rewrite** (`rewrite.ts`): Qwen3.5 2B, fine-tuned with LoRA on 2,761 fictional sentences. 1.3 GB, about 1 s per sentence with a graphics card.
4. **Check** (`guard.ts`): plain code refuses a rewrite that changes a dose, a side, a "not", an age group, or whose symptom it is. A refused sentence goes back to the model, up to four times.
5. **Ask**: when a clue is also a symptom, or when a sentence looks like an order to the AI, Passerby stops and the doctor chooses.

## What it does not do

- It lowers the risk. It does not make a note anonymous, and it is not legal advice. The count uses sex, age, town, job and the illnesses whose public rate we have; the others are not counted.
- No doctor has tested it yet.
- On the final notes, 10 clues of 50 were left. 8 of them were in sentences it handed to the doctor with the reason; 2 stayed without a warning.
- A larger model agreed with only 29 of the 41 accepted rewrites. That is why the doctor approves every note before posting.
- English only. The count covers Vermont only. The exam labels were written by an AI assistant, not by a clinician.

## Run it

You need Node 22 or later and Chrome 137 or later, on a computer.

```
npm install
npm test
npm run build:extension
```

Then open `chrome://extensions`, turn on *Developer mode*, choose *Load unpacked* and pick `extension/dist`. The first use downloads the two models (about 1.5 GB). After that, it works without internet.

## Data and earlier work

- US Census Bureau: ACS 2020-2024 public use records and 2024 population estimates. Rare disease rates: Orphadata, CC BY 4.0. Rebuilt by `scripts/`.
- Base models: [ModernBERT](https://huggingface.co/answerdotai/ModernBERT-base) and [Qwen3.5 2B](https://huggingface.co/Qwen/Qwen3.5-2B), both Apache 2.0. The training examples were written by Gemma 12B and filtered by our code.
- In the browser: [wllama](https://github.com/ngxson/wllama) and [ONNX Runtime Web](https://onnxruntime.ai/).
- Rewriting a text until an AI can no longer guess its author is not our idea: see [Staab et al.](https://arxiv.org/abs/2402.13846). Measuring that risk on a population: see [RAT-Bench](https://arxiv.org/abs/2602.12806).
