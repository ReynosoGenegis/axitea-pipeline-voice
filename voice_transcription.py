"""Transcribe short audio clips on the application server without an external API."""

import importlib.util
import json
import os
import subprocess
import tempfile
import threading
from pathlib import Path

MODEL_NAME = "vosk-model-small-it-0.22"
SAMPLE_RATE = 16000
MAX_SECONDS = 45
MODEL_ROOT = Path(__file__).resolve().parent / "instance" / "voice-models"
_model = None
_transcription_lock = threading.Lock()


def model_path():
    return Path(os.environ.get("VOSK_MODEL_PATH", str(MODEL_ROOT / MODEL_NAME)))


def model_ready():
    return (
        (model_path() / "am" / "final.mdl").is_file()
        and importlib.util.find_spec("vosk") is not None
        and importlib.util.find_spec("imageio_ffmpeg") is not None
    )


class TranscriptionBusy(Exception):
    pass


def transcribe_audio(audio):
    """Decode browser-recorded M4A/WebM/etc. into PCM and transcribe it in Italian."""
    global _model
    if not model_ready():
        raise RuntimeError("Motore vocale locale non installato.")
    if not _transcription_lock.acquire(blocking=False):
        raise TranscriptionBusy("Il motore vocale è occupato. Riprova tra pochi secondi.")
    try:
        import imageio_ffmpeg
        from vosk import Model, KaldiRecognizer, SetLogLevel

        # MP4/M4A may require a seekable input. Keep the temporary file outside public uploads.
        with tempfile.TemporaryDirectory(prefix="pipeline-voice-") as temp:
            input_path = Path(temp) / "clip"
            input_path.write_bytes(audio)
            result = subprocess.run(
                [imageio_ffmpeg.get_ffmpeg_exe(), "-nostdin", "-hide_banner", "-loglevel", "error",
                 "-i", str(input_path), "-vn", "-t", str(MAX_SECONDS), "-threads", "1",
                 "-ar", str(SAMPLE_RATE), "-ac", "1", "-f", "s16le", "pipe:1"],
                capture_output=True, timeout=20, check=False,
            )
        if result.returncode or not result.stdout:
            raise ValueError("Il file audio è vuoto o non leggibile.")

        if _model is None:
            SetLogLevel(-1)
            _model = Model(str(model_path()))
        recognizer = KaldiRecognizer(_model, SAMPLE_RATE)
        segments = []
        for offset in range(0, len(result.stdout), 4000):
            if recognizer.AcceptWaveform(result.stdout[offset:offset + 4000]):
                segments.append(json.loads(recognizer.Result()).get("text", ""))
        segments.append(json.loads(recognizer.FinalResult()).get("text", ""))
        return " ".join(text for text in segments if text).strip()
    finally:
        _transcription_lock.release()
