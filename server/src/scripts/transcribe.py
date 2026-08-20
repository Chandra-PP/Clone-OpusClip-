"""Transkripsi audio dengan faster-whisper (word-level timestamps) di GPU NVIDIA.

Pemakaian: python transcribe.py <audio.wav> <model_size> [language|auto]
Output JSON ke stdout, progres "PROGRESS <detik>" ke stderr.

Butuh GPU NVIDIA (CUDA) + library runtime:
    pip install faster-whisper nvidia-cublas-cu12 nvidia-cudnn-cu12
"""
import json
import os
import sys
from pathlib import Path


def _add_nvidia_dll_dirs() -> None:
    """Daftarkan folder DLL cuBLAS/cuDNN hasil `pip install nvidia-*-cu12`.

    Wheel NVIDIA menaruh DLL di site-packages/nvidia/<lib>/bin yang tidak ada
    di PATH, sehingga ctranslate2 gagal memuat cublas64_12.dll tanpa langkah ini.
    """
    if os.name != "nt":
        return
    for entry in sys.path:
        nvidia = Path(entry or ".") / "nvidia"
        if not nvidia.is_dir():
            continue
        for bin_dir in nvidia.glob("*/bin"):
            os.add_dll_directory(str(bin_dir))
            os.environ["PATH"] = str(bin_dir) + os.pathsep + os.environ.get("PATH", "")


_add_nvidia_dll_dirs()

from faster_whisper import WhisperModel


def main() -> None:
    # stdout Windows default-nya cp1252 - paksa UTF-8 agar json.dump tidak
    # gagal pada karakter non-Latin (UnicodeEncodeError).
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")

    audio_path = sys.argv[1]
    model_size = sys.argv[2] if len(sys.argv) > 2 else "base"
    language = sys.argv[3] if len(sys.argv) > 3 else "auto"

    try:
        model = WhisperModel(model_size, device="cuda", compute_type="float16")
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
    except RuntimeError as exc:
        if "cuda" in str(exc).lower() or "cublas" in str(exc).lower() or "cudnn" in str(exc).lower():
            print(
                "GPU (CUDA) tidak tersedia: " + str(exc) + "\n"
                "Aplikasi ini butuh GPU NVIDIA. Pastikan driver terpasang lalu jalankan:\n"
                "    pip install nvidia-cublas-cu12 nvidia-cudnn-cu12",
                file=sys.stderr,
            )
            sys.exit(1)
        raise

    json.dump(result, sys.stdout, ensure_ascii=False)


if __name__ == "__main__":
    main()
