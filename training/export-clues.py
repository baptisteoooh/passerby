"""Split the trained clue finder for the browser: the reading part as GGUF, the small deciding part as plain numbers.

Usage: python training/export-clues.py MODEL_DIR LLAMA_CPP_DIR QUANTIZER
Writes MODEL_DIR/clues-f16.gguf, clues-q8.gguf and clue-head.json next to the model.
"""

import base64
import json
import subprocess
import sys
from pathlib import Path

import torch
from transformers import AutoModelForTokenClassification, AutoTokenizer

folder, llama, quantizer = Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3]
model = AutoModelForTokenClassification.from_pretrained(folder, dtype=torch.float32)
encoder = folder / "encoder"
model.model.config.architectures = ["ModernBertModel"]
model.model.save_pretrained(encoder)
AutoTokenizer.from_pretrained(folder).save_pretrained(encoder)


def pack(tensor):
    return base64.b64encode(tensor.detach().half().numpy().tobytes()).decode()


assert model.head.dense.bias is None and model.head.norm.bias is None and model.config.classifier_activation == "gelu"
json.dump(
    {
        "size": model.config.hidden_size,
        "labels": [model.config.id2label[i] for i in range(model.config.num_labels)],
        "eps": model.head.norm.eps,
        "dense": pack(model.head.dense.weight),
        "norm": pack(model.head.norm.weight),
        "weight": pack(model.classifier.weight),
        "bias": pack(model.classifier.bias),
    },
    open(folder / "clue-head.json", "w"),
)
full = folder / "clues-f16.gguf"
subprocess.run([sys.executable, llama / "convert_hf_to_gguf.py", encoder, "--outfile", full, "--outtype", "f16"], check=True)
subprocess.run([quantizer, full, folder / "clues-q8.gguf", "Q8_0"], check=True, stdout=subprocess.DEVNULL)
