"""Download the lightweight Italian model during the Render build."""

import shutil
import tempfile
import urllib.request
import zipfile
from pathlib import Path

from voice_transcription import MODEL_NAME, model_path


def install_model():
    destination = model_path().resolve()
    if (destination / "am" / "final.mdl").is_file():
        print("Italian speech model already installed.")
        return
    destination.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=destination.parent) as temp:
        root = Path(temp).resolve()
        archive = root / "model.zip"
        url = f"https://alphacephei.com/vosk/models/{MODEL_NAME}.zip"
        with urllib.request.urlopen(url, timeout=120) as response, archive.open("wb") as output:
            shutil.copyfileobj(response, output)
        with zipfile.ZipFile(archive) as model_zip:
            for entry in model_zip.infolist():
                if not (root / entry.filename).resolve().is_relative_to(root):
                    raise ValueError("Invalid model archive path")
            model_zip.extractall(root)
        extracted = root / MODEL_NAME
        if not (extracted / "am" / "final.mdl").is_file():
            raise ValueError("Invalid Italian speech model archive")
        if destination.exists():
            raise RuntimeError("Incomplete model directory already exists. Set VOSK_MODEL_PATH to a new directory.")
        extracted.rename(destination)
    print("Italian speech model installed.")


if __name__ == "__main__":
    install_model()
