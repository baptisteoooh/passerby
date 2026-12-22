"""Teach a small Qwen model to rewrite one sentence of a note (LoRA), then merge the result.

Usage: python training/train.py PAIRS.jsonl OUT_DIR [--model Qwen/Qwen3.5-2B] [--epochs 2] [--minutes 0]

PAIRS.jsonl holds {"system", "user", "assistant"} lines written by export-pairs.ts, so the
prompt is exactly the one used in the browser. Only the assistant's words count in the loss.
OUT_DIR receives the adapter and a merged model ready for conversion.
"""

import argparse
import gc
import json
import math
import os
import random
import time
from pathlib import Path

# Optional remote accelerators do not run on Windows: use the plain PyTorch layers.
os.environ["USE_HUB_KERNELS"] = "0"

import torch
from peft import LoraConfig, get_peft_model
from transformers import AutoModelForCausalLM, AutoTokenizer

parser = argparse.ArgumentParser()
parser.add_argument("pairs")
parser.add_argument("out")
parser.add_argument("--model", default="Qwen/Qwen3.5-2B")
parser.add_argument("--epochs", type=float, default=2)
parser.add_argument("--rank", type=int, default=16)
parser.add_argument("--lr", type=float, default=2e-4)
parser.add_argument("--batch", type=int, default=4)
parser.add_argument("--accumulate", type=int, default=2, help="batches added up before each weight update")
parser.add_argument("--memory", type=float, default=0.75, help="share of the graphics memory PyTorch may keep")
parser.add_argument("--save", type=int, default=50, help="steps between two restart points")
parser.add_argument("--steps", type=int, default=0, help="stop early, for a quick trial")
args = parser.parse_args()

random.seed(7)
torch.manual_seed(7)
tokenizer = AutoTokenizer.from_pretrained(args.model)


def encode(pair):
    messages = [{"role": "system", "content": pair["system"]}, {"role": "user", "content": pair["user"]}]
    prompt = tokenizer.apply_chat_template(messages, tokenize=False, add_generation_prompt=True, enable_thinking=False)
    start = tokenizer(prompt, add_special_tokens=False)["input_ids"]
    answer = tokenizer(pair["assistant"] + "<|im_end|>\n", add_special_tokens=False)["input_ids"]
    return start + answer, [-100] * len(start) + answer


def collate(batch):
    longest = max(len(ids) for ids, _ in batch)
    pad = tokenizer.pad_token_id
    ids = torch.tensor([row + [pad] * (longest - len(row)) for row, _ in batch])
    labels = torch.tensor([row + [-100] * (longest - len(row)) for _, row in batch])
    mask = torch.tensor([[1] * len(row) + [0] * (longest - len(row)) for row, _ in batch])
    return ids.cuda(), mask.cuda(), labels.cuda()


rows = [encode(json.loads(line)) for line in open(args.pairs, encoding="utf-8") if line.strip()]
random.shuffle(rows)
held = rows[: max(16, len(rows) // 20)]
rows = rows[len(held):]
print(len(rows), "examples to learn,", len(held), "held out; longest", max(len(ids) for ids, _ in rows), "tokens", flush=True)

# Without a limit PyTorch hoards the whole card, and Windows backs all of it with main memory.
torch.cuda.set_per_process_memory_fraction(args.memory)
model = AutoModelForCausalLM.from_pretrained(args.model, dtype=torch.bfloat16).cuda()
gc.collect()
model.config.use_cache = False
model.gradient_checkpointing_enable()
model.enable_input_require_grads()
model = get_peft_model(model, LoraConfig(r=args.rank, lora_alpha=args.rank * 2, lora_dropout=0.05, target_modules="all-linear", task_type="CAUSAL_LM"))
model.print_trainable_parameters()

weights = [p for p in model.parameters() if p.requires_grad]
optimizer = torch.optim.AdamW(weights, lr=args.lr, weight_decay=0.01)
total = args.steps or math.ceil(len(rows) / args.batch / args.accumulate * args.epochs)
schedule = torch.optim.lr_scheduler.LambdaLR(
    optimizer, lambda step: min(1, (step + 1) / 10) * (0.1 + 0.9 * 0.5 * (1 + math.cos(math.pi * min(1, step / total)))))


@torch.no_grad()
def held_out_loss():
    model.eval()
    losses = [model(input_ids=ids, attention_mask=mask, labels=labels).loss.item()
              for ids, mask, labels in (collate(held[i:i + args.batch]) for i in range(0, len(held), args.batch))]
    model.train()
    return sum(losses) / len(losses)


state = Path(args.out) / "state.pt"
state.parent.mkdir(parents=True, exist_ok=True)
step = 0
if state.exists():
    saved = torch.load(state, map_location="cpu")
    with torch.no_grad():
        for weight, value in zip(weights, saved["weights"], strict=True):
            weight.copy_(value)
    optimizer.load_state_dict(saved["optimizer"])
    schedule.load_state_dict(saved["schedule"])
    step = saved["step"]
    random.seed(7 + step)  # other order than the first pass
    del saved
    print(f"starting again from step {step}", flush=True)
print(f"before: held-out loss {held_out_loss():.3f}", flush=True)
model.train()
started = time.time()
while step < total:
    random.shuffle(rows)
    # Similar lengths together: less padding, faster steps.
    order = [sorted(rows[i:i + args.batch * 16], key=lambda row: len(row[0])) for i in range(0, len(rows), args.batch * 16)]
    batches = [chunk[i:i + args.batch] for chunk in order for i in range(0, len(chunk), args.batch)]
    random.shuffle(batches)
    for i in range(0, len(batches) - args.accumulate + 1, args.accumulate):
        for batch in batches[i:i + args.accumulate]:
            ids, mask, labels = collate(batch)
            loss = model(input_ids=ids, attention_mask=mask, labels=labels).loss
            (loss / args.accumulate).backward()
        torch.nn.utils.clip_grad_norm_(weights, 1.0)
        optimizer.step()
        schedule.step()
        optimizer.zero_grad(set_to_none=True)
        step += 1
        if step % 20 == 0 or step == total:
            minutes = (time.time() - started) / 60
            print(f"step {step}/{total} loss {loss.item():.3f} {minutes:.1f} min, {torch.cuda.max_memory_allocated() / 1e9:.1f} GB", flush=True)
        if step % args.save == 0:  # the same command starts again from here if the run is cut
            torch.save({"step": step, "weights": [w.detach().cpu() for w in weights], "optimizer": optimizer.state_dict(), "schedule": schedule.state_dict()}, state.with_suffix(".tmp"))
            state.with_suffix(".tmp").replace(state)
        if step >= total:
            break
print(f"after: held-out loss {held_out_loss():.3f}", flush=True)

out = Path(args.out)
model.save_pretrained(out / "adapter")
merged = model.merge_and_unload()
merged.config.use_cache = True
merged.save_pretrained(out / "merged")
tokenizer.save_pretrained(out / "merged")
state.unlink(missing_ok=True)
print("saved", out, flush=True)
