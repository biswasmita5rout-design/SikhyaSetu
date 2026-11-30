import base64
import json
import os
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen


class SarvamProviderError(RuntimeError):
    pass


def sarvam_is_configured() -> bool:
    return bool(os.getenv("SARVAM_API_KEY", "").strip())


def synthesize_sarvam(text: str, language: str) -> str:
    api_key = os.getenv("SARVAM_API_KEY", "").strip()
    if not api_key:
        raise SarvamProviderError("Sarvam speech is not configured.")
    if language != "or":
        raise SarvamProviderError("Sarvam speech is currently enabled for Odia only.")

    body = json.dumps({
        "text": text[:1500],
        "language_code": "od-IN",
        "model": os.getenv("SARVAM_TTS_MODEL", "bulbul:v3"),
        "speaker": os.getenv("SARVAM_TTS_SPEAKER", "priya"),
        "enable_preprocessing": True,
    }).encode("utf-8")
    request = Request(
        "https://api.sarvam.ai/text-to-speech",
        data=body,
        headers={"Content-Type": "application/json", "api-subscription-key": api_key},
        method="POST",
    )
    try:
        with urlopen(request, timeout=15) as response:
            payload = json.loads(response.read())
    except (HTTPError, URLError, TimeoutError, OSError, json.JSONDecodeError) as error:
        raise SarvamProviderError("Sarvam could not generate Odia speech right now.") from error

    try:
        audio = payload["audios"][0]
        base64.b64decode(audio, validate=True)
    except (KeyError, IndexError, TypeError, ValueError) as error:
        raise SarvamProviderError("Sarvam returned an invalid speech response.") from error
    return audio
