#!/usr/bin/env python3
"""Export the trained DQN weights as little-endian float32 for the browser game."""

import argparse
import struct
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from UI.ai_agent import AIAgent


EXPECTED_SIZES = {
    "w0": 256 * 9,
    "b0": 256,
    "w2": 256 * 256,
    "b2": 256,
    "w4": 9 * 256,
    "b4": 9,
}


def flatten(values):
    if hasattr(values, "tolist"):
        values = values.tolist()
    if isinstance(values, (list, tuple)):
        for value in values:
            yield from flatten(value)
    else:
        yield float(values)


def export(output_path):
    agent = AIAgent()
    if agent.native_weights is None:
        raise RuntimeError("Could not load native weights from tictactoe_model.pth")

    output_path.parent.mkdir(parents=True, exist_ok=True)
    with output_path.open("wb") as output:
        for name, expected_size in EXPECTED_SIZES.items():
            values = list(flatten(agent.native_weights[name]))
            if len(values) != expected_size:
                raise ValueError(f"{name} has {len(values)} values; expected {expected_size}")
            for start in range(0, len(values), 4096):
                chunk = values[start:start + 4096]
                output.write(struct.pack(f"<{len(chunk)}f", *chunk))

    print(f"Exported {sum(EXPECTED_SIZES.values())} float32 values to {output_path}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=ROOT / "web" / "model.bin")
    args = parser.parse_args()
    export(args.output)
