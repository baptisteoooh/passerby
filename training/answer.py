"""Answer the prompts written by evaluate.ts with a local model folder or a Hugging Face name.

Usage: python training/answer.py MODEL PROMPTS.json ANSWERS.json
"""

import json
import os
import sys

# Optional remote accelerators do not run on Windows: use the plain PyTorch layers.
os.environ["USE_HUB_KERNELS"] = "0"

import torch
from transformers import AutoModelForCausalLM, AutoTokenizer

name, prompts, out = sys.argv[1:4]
tokenizer = AutoTokenizer.from_pretrained(name, padding_side="left")
model = AutoModelForCausalLM.from_pretrained(name, dtype=torch.bfloat16).cuda().eval()
items = json.load(open(prompts, encoding="utf-8"))
texts = [tokenizer.apply_chat_template([{"role": "system", "content": i["system"]}, {"role": "user", "content": i["user"]}],
                                       tokenize=False, add_generation_prompt=True, enable_thinking=False) for i in items]
answers = {}
for start in range(0, len(items), 16):
    batch = tokenizer(texts[start:start + 16], return_tensors="pt", padding=True, add_special_tokens=False).to("cuda")
    with torch.no_grad():
        made = model.generate(**batch, max_new_tokens=200, do_sample=False)
    for item, row in zip(items[start:], made[:, batch["input_ids"].shape[1]:]):
        answers[item["id"]] = tokenizer.decode(row, skip_special_tokens=True).strip()
json.dump(answers, open(out, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print(len(answers), "answers")
