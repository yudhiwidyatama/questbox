#!/usr/bin/env python3
"""Render the coach's spoken lines to mp3 with edge-tts (Microsoft Edge neural voices).

    pip install -r tools/requirements.txt
    node tools/speech-manifest.mjs          # writes audio/speech/manifest.json
    python3 tools/gen_speech.py             # renders the missing audio/speech/<id>.mp3 files

Options: --voice NAME (default: the voice in manifest.json), --force (re-render everything),
--prune (delete mp3 files that are no longer in the manifest), --jobs N (parallel requests).
List voices with: edge-tts --list-voices
"""
import argparse
import asyncio
import json
import sys
from pathlib import Path

import edge_tts

OUT = Path(__file__).resolve().parent.parent / "audio" / "speech"


def rate_string(rate: float) -> str:
    """VoiceCoach rate 1.1 -> edge-tts '+10%'."""
    return f"{round((rate - 1) * 100):+d}%"


async def render(clip: dict, voice: str, sem: asyncio.Semaphore, force: bool) -> bool:
    path = OUT / f"{clip['id']}.mp3"
    if path.exists() and path.stat().st_size > 0 and not force:
        return False
    async with sem:
        for attempt in range(1, 4):
            try:
                await edge_tts.Communicate(clip["text"], voice, rate=rate_string(clip["rate"])).save(str(path))
                if path.stat().st_size == 0:
                    raise RuntimeError("empty audio")
                print(f"  ok   {path.name}  {clip['text'][:60]!r}")
                return True
            except Exception as exc:  # network hiccup / throttling: retry
                print(f"  retry {attempt}/3 {path.name}: {exc}", file=sys.stderr)
                await asyncio.sleep(2 * attempt)
    raise SystemExit(f"failed to render {clip['text']!r}")


async def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--voice")
    ap.add_argument("--force", action="store_true")
    ap.add_argument("--prune", action="store_true")
    ap.add_argument("--jobs", type=int, default=4)
    args = ap.parse_args()

    manifest = json.loads((OUT / "manifest.json").read_text(encoding="utf-8"))
    voice = args.voice or manifest["voice"]
    sem = asyncio.Semaphore(args.jobs)
    done = await asyncio.gather(*(render(c, voice, sem, args.force) for c in manifest["clips"]))
    print(f"{sum(done)} rendered, {len(done) - sum(done)} already present, voice {voice}")

    if args.prune:
        keep = {f"{c['id']}.mp3" for c in manifest["clips"]}
        for f in OUT.glob("*.mp3"):
            if f.name not in keep:
                f.unlink()
                print(f"  pruned {f.name}")


if __name__ == "__main__":
    asyncio.run(main())
