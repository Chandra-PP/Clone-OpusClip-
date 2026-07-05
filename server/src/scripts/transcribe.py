"""Transkripsi audio dengan faster-whisper (word-level timestamps).

Pemakaian: python transcribe.py <audio.wav> <model_size> [language|auto]
Output JSON ke stdout, progres "PROGRESS <detik>" ke stderr.
"""
import json
import sys

from faster_whisper import WhisperModel


def main() -> None:
    # stdout Windows default-nya cp1252 - paksa UTF-8 agar json.dump tidak
    # gagal pada karakter non-Latin (UnicodeEncodeError).
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")

    audio_path = sys.argv[1]
    model_size = sys.argv[2] if len(sys.argv) > 2 else "base"
    language = sys.argv[3] if len(sys.argv) > 3 else "auto"

    model = WhisperModel(model_size, device="cpu", compute_type="int8")
    segments, info = model.transcribe(
        audio_path,
        # Kunci bahasa secara eksplisit jauh mengurangi salah dengar fonem
        # (mis. z->j, k->p) dibanding deteksi otomatis.
        language=None if language == "auto" else language,
        beam_size=5,
        word_timestamps=True,
        vad_filter=True,
    )

    result = {"language": info.language, "duration": info.duration, "segments": []}
    for seg in segments:
        result["segments"].append(
            {
                "start": round(seg.start, 3),
                "end": round(seg.end, 3),
                "text": seg.text.strip(),
                "words": [
                    {"start": round(w.start, 3), "end": round(w.end, 3), "word": w.word}
                    for w in (seg.words or [])
                ],
            }
        )
        print(f"PROGRESS {seg.end}", file=sys.stderr, flush=True)

    json.dump(result, sys.stdout, ensure_ascii=False)


if __name__ == "__main__":
    main()
