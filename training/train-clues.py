"""Teach a small encoder to mark the clues of a note, word by word, then score it and export it for the browser.

Usage: python training/train-clues.py OUT_DIR NOTES.jsonl [NOTES.jsonl ...] --model NAME [--epochs 4]

Each token gets a label: nothing, or the first/next token of a clue of some kind. Tokens that only the
teacher's second reading marked are doubtful: they do not count in the loss.
OUT_DIR receives the model and dev.json (predicted positions), read by evaluate-clues.ts.
"""

import argparse
import json
import math
import os
import random
import time
from pathlib import Path

os.environ["USE_HUB_KERNELS"] = "0"

import torch
from transformers import AutoModelForTokenClassification, AutoTokenizer

KINDS = ["job", "place", "family", "hobby", "event", "school", "origin", "look"]
LABELS = ["O"] + [f"{side}-{kind}" for kind in KINDS for side in "BI"]

parser = argparse.ArgumentParser()
parser.add_argument("out")
parser.add_argument("notes", nargs="+")
parser.add_argument("--model", required=True)
parser.add_argument("--epochs", type=float, default=4)
parser.add_argument("--lr", type=float, default=4e-5)
parser.add_argument("--batch", type=int, default=16)
parser.add_argument("--memory", type=float, default=0.7)
parser.add_argument("--sets", default="dev", help="hand-labelled sets to answer after the training")
args = parser.parse_args()

random.seed(7)
torch.manual_seed(7)
tokenizer = AutoTokenizer.from_pretrained(args.model)


def encode(row):
    piece = tokenizer(row["note"], truncation=True, max_length=512, return_offsets_mapping=True)
    labels = []
    for start, end in piece["offset_mapping"]:
        if start == end:
            labels.append(-100)
            continue
        while start < end and row["note"][start] == " ":
            start += 1
        label = 0
        for a, b, kind in row["spans"]:
            if start < b and end > a:
                label = 1 + 2 * KINDS.index(kind) + (0 if start <= a else 1)
        if label == 0 and any(start < b and end > a for a, b in row["doubtful"]):
            label = -100
        labels.append(label)
    return piece["input_ids"], labels


rows = [json.loads(line) for path in args.notes for line in open(path, encoding="utf-8") if line.strip()]
random.shuffle(rows)
held = [encode(r) for r in rows[: len(rows) // 20]]
rows = [encode(r) for r in rows[len(rows) // 20 :]]
print(len(rows), "notes to learn,", len(held), "held out", flush=True)

torch.cuda.set_per_process_memory_fraction(args.memory)
model = AutoModelForTokenClassification.from_pretrained(
    args.model, num_labels=len(LABELS), id2label=dict(enumerate(LABELS)), label2id={l: i for i, l in enumerate(LABELS)}, dtype=torch.float32
).cuda()
print(f"{sum(p.numel() for p in model.parameters()) / 1e6:.0f} million weights", flush=True)


def collate(batch):
    longest = max(len(ids) for ids, _ in batch)
    ids = torch.tensor([i + [tokenizer.pad_token_id] * (longest - len(i)) for i, _ in batch]).cuda()
    mask = torch.tensor([[1] * len(i) + [0] * (longest - len(i)) for i, _ in batch]).cuda()
    labels = torch.tensor([l + [-100] * (longest - len(l)) for _, l in batch]).cuda()
    return ids, mask, labels


def loss_of(batch):
    ids, mask, labels = collate(batch)
    with torch.autocast("cuda", dtype=torch.bfloat16):
        logits = model(input_ids=ids, attention_mask=mask).logits
    return torch.nn.functional.cross_entropy(logits.float().view(-1, len(LABELS)), labels.view(-1), ignore_index=-100)


optimizer = torch.optim.AdamW(model.parameters(), lr=args.lr, weight_decay=0.01)
total = math.ceil(len(rows) / args.batch * args.epochs)
schedule = torch.optim.lr_scheduler.LambdaLR(optimizer, lambda s: min((s + 1) / (0.1 * total), max(0.0, (total - s) / (0.9 * total))))
step, started = 0, time.time()
model.train()
while step < total:
    random.shuffle(rows)
    for i in range(0, len(rows), args.batch):
        if step >= total:
            break
        loss = loss_of(rows[i : i + args.batch])
        loss.backward()
        torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
        optimizer.step()
        schedule.step()
        optimizer.zero_grad(set_to_none=True)
        step += 1
        if step % 50 == 0 or step == total:
            model.eval()
            with torch.no_grad():
                check = sum(loss_of(held[j : j + args.batch]).item() for j in range(0, len(held), args.batch)) / math.ceil(len(held) / args.batch)
            model.train()
            print(f"step {step}/{total} loss {loss.item():.3f} held out {check:.3f} {time.time() - started:.0f} s", flush=True)

model.eval()
out = Path(args.out)
out.mkdir(parents=True, exist_ok=True)
model.save_pretrained(out)
tokenizer.save_pretrained(out)


def find(note, threshold=0.5):
    """Positions of the clues: neighbouring tokens whose chance of being a clue passes the threshold."""
    piece = tokenizer(note, truncation=True, max_length=512, return_offsets_mapping=True, return_tensors="pt")
    with torch.no_grad():
        chance = model(input_ids=piece["input_ids"].cuda(), attention_mask=piece["attention_mask"].cuda()).logits[0].float().softmax(-1)
    spans = []
    for (start, end), row in zip(piece["offset_mapping"][0].tolist(), chance.tolist()):
        if start == end or 1 - row[0] < threshold:
            continue
        begins = max(range(1, len(row)), key=row.__getitem__) % 2 == 1
        if spans and not begins and not note[spans[-1][1] : start].strip():
            spans[-1][1] = end
        elif spans and start == spans[-1][1] and note[start] != " ":
            spans[-1][1] = end
        else:
            spans.append([start + (note[start] == " "), end])
    return [s for s in spans if s[1] - s[0] > 2]


for name in args.sets.split(","):
    exam = json.load(open(f"training/eval/clues-{name}.json", encoding="utf-8"))
    for threshold in (0.3, 0.5, 0.7):
        answers = {x["id"]: find(x["note"], threshold) for x in exam}
        json.dump(answers, open(out / f"{name}-{int(threshold * 100)}.json", "w"))
