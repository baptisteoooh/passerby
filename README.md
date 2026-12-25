# Passerby (made for ForgeHacks December 2026)

**[Try it in your browser](https://passerby-seven.vercel.app/try.html)**, nothing to install · [Watch it work, 25 seconds in one take](https://passerby-seven.vercel.app/demo.mp4) · Website: https://passerby-seven.vercel.app · Models: https://huggingface.co/baptisteoooh/passerby

**Share the case, not the patient.**

Doctors post hard cases online to ask colleagues for help. They remove the name. It is often not enough: take *"29M, snowboard instructor in Ludlow, one of identical twins"*. By sex, age and town, only 16 residents of our fictional Vermont match, before anyone looks at his job or his twin.

Passerby is a Chrome extension. Before the doctor posts, it finds the phrases that could reveal the patient, counts how many people still match, and rewrites those phrases. Two small models that we fine-tuned do the work **on the doctor's own computer**. The note is never sent anywhere.

Built for ForgeHacks December 2026. Every patient in this repository is fictional.

## Why there is no server

A server would make Passerby lighter: nothing to download. But it would have to receive the patient's note, and that is the leak we want to avoid. So both models run inside Chrome. The price is one download of 1.5 GB. After that, Passerby works with the internet off.

## Results

Each final exam was taken once, by a frozen model, on notes it had never seen. The writer's exam and the comparison below use the same 40 notes, and some checks in our code changed between the two. The full story, with the errors, is in [training/RESULTS.md](training/RESULTS.md).

| | Before our training | After |
|---|---|---|
| **Finder**: clues found, final exam | 5 of 50 (our rules alone) | **48 of 50** |
| **Writer**: rewrites accepted by our checks, first try, 57 development sentences | 4 (the original Qwen3.5 2B) | **37** |
| **Writer**: final exam, with up to four tries | not measured | **41 of 47** |

The whole tool on 40 unseen notes with 50 clues, next to a well-known tool and to cloud models, on the same notes:

| | Clues left | Medical values lost (of 122) | Does the note leave your computer? |
|---|---|---|---|
| The original notes | 50 | 0 | |
| [Microsoft Presidio](https://github.com/microsoft/presidio), default settings | 45 | 3 | no |
| **Passerby** | **10** | **0** | **no** |
| Claude Haiku 5.5 | 0 | 0 | yes |
| Claude Sonnet 5.6 | 1 | 0 | yes |
| Claude Opus 5.6 | 0 | 0 | yes |

Only 2 of the 50 clues slipped through without a warning: Passerby flagged the other 8 for the doctor. Presidio is made for another job: it looks for names, dates, places and numbers, not for jobs or family stories. It takes most ages out, so more residents fit its notes than ours (median 42,053 and 29,340). A clue counts as left when half of its key words are still there. Passerby uses the same rule to accept its own rewrites, so the rule favors us. Cloud models still rewrite better. They have to receive the patient's note first. The prompt, every answer and the scoring script are in [training/cloud](training/cloud): run `npx tsx training/cloud/score.ts`.

## Close tools

We are not the first to look for more than names. What we add: a count of the people who still match, a check on every dose, and a test you can run again.

| | Made for | A job, a family story, an event | What it does about it |
|---|---|---|---|
| [Presidio](https://github.com/microsoft/presidio) | any text | not its job | replaces names, dates, places and numbers |
| [DeIDGuard](https://chromewebstore.google.com/detail/fedeeacgnfbpladkeajhnhklddfjbbcb), Chrome extension | health notes pasted into an AI tool | its page names employer, age, gender, diagnosis and place | flags what remains, the user reviews it |
| [Rescriber](https://arxiv.org/abs/2410.11876), research extension | messages to a chatbot | personal details found by a language model, which can run locally | hides them or makes them vaguer |
| **Passerby** | a case posted for other doctors | found by a model trained for it | counts who still matches, rewrites, and checks the medical facts |

We read the page of DeIDGuard and the paper of Rescriber on December 24, 2026. We did not test them.

## How it works

Before the first step, plain rules hide names, dates, phone and record numbers (`src/engine/redact.ts`, `names.ts`).

1. **Find** (`src/engine/survey.ts`, `clue-model.ts`): rules, plus ModernBERT (150 million weights) fine-tuned on 1,351 fictional notes. It marks jobs, places, family, events. 164 MB, 0.06 s per note with a graphics card.
2. **Count** (`town.ts`, `trace.ts`): a fictional Vermont of 647,106 residents, built from census records. Plain code filters them by sex, age, town and job. No model ever invents a number.
3. **Rewrite** (`rewrite.ts`): Qwen3.5 2B, fine-tuned with LoRA on 2,761 fictional sentences. 1.3 GB, about 1 s per sentence with a graphics card.
4. **Check** (`guard.ts`): plain code refuses a rewrite that changes a dose, a side, a "not", an age group, or whose symptom it is. A refused sentence goes back to the model, up to four times.
5. **Ask**: when a clue is also a symptom, Passerby stops and the doctor chooses. A sentence that looks like an order to the AI is taken out; if it holds a number, the doctor is asked first. This trap detector is a list of common phrases, so a clever one can pass.

## What it does not do

- It lowers the risk. It does not make a note anonymous, and it is not legal advice. The count uses sex, age, town, job and the illnesses whose public rate we have; the others are not counted.
- No doctor has tested it yet.
- On the final notes, 10 clues of 50 were left. 8 of them were in sentences it handed to the doctor with the reason; 2 stayed without a warning.
- A larger model agreed with only 29 of the 41 accepted rewrites. That is why the doctor approves every note before posting.
- Rules hide the common ways to write a name. A rare first name alone can pass, so read the note once before posting. The exam notes held no names: this part has tests, not a score.
- English only. The count covers Vermont only: a town of another state is marked as a clue, but not counted. The exam labels were written by an AI assistant, not by a clinician.

## Install it

1. Download [passerby.zip](https://github.com/baptisteoooh/passerby/releases/latest/download/passerby.zip) and extract it.
2. Open `chrome://extensions` in Chrome 137 or later and turn on *Developer mode*.
3. Click *Load unpacked* and choose the extracted folder.
4. Select a note on any page and click the Passerby icon. The first use downloads the two models (about 1.5 GB). After that, it works without internet.

A graphics card is recommended. No note at hand? Try this one, it is fictional:

> 29M, snowboard instructor in Ludlow, one of identical twins who both teach at the same resort. Crohn disease since age 21, on infliximab 5 mg/kg every eight weeks. His twin does not have the disease. Would you add azathioprine?

## Build it yourself

You need Node 22 or later.

```
npm install
npm test
npm run build:extension
```

Then load the folder `extension/dist` in Chrome, as above. `npm run build:trial` rebuilds the trial page of the website from the same code: on its three samples the answers of the models are a recording (`trial/recorded.json`), on your own note the finder runs live.

## Data and earlier work

- US Census Bureau: ACS 2020-2024 public use records and 2024 population estimates. Rare disease rates: Orphadata, CC BY 4.0. Rebuilt by `scripts/`.
- Base models: [ModernBERT](https://huggingface.co/answerdotai/ModernBERT-base) and [Qwen3.5 2B](https://huggingface.co/Qwen/Qwen3.5-2B), both Apache 2.0. The training examples were written by Gemma 12B and filtered by our code.
- In the browser: [wllama](https://github.com/ngxson/wllama) and [ONNX Runtime Web](https://onnxruntime.ai/).
- Rewriting a text until an AI can no longer guess its author is not our idea: see [Staab et al.](https://arxiv.org/abs/2402.13846). Measuring that risk on a population: see [RAT-Bench](https://arxiv.org/abs/2602.12806).
- Fonts: Gloock and Schibsted Grotesk, SIL Open Font License 1.1.
- Built with help from AI coding tools.

## License

The code is under the [MIT license](LICENSE). The data, the models and the fonts keep their own licenses, listed above.
