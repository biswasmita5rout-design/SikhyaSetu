import json

import pytest

import app.gemini as gemini
from app.gemini import GeminiProviderError, generate_gemini_answer


class FakeResponse:
    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc_value, traceback):
        return False

    def read(self):
        return json.dumps({
            "candidates": [{
                "content": {"parts": [{"text": "A clear answer for class nine."}]},
            }],
        }).encode()


def test_gemini_request_keeps_key_out_of_url_and_includes_curriculum_context(monkeypatch) -> None:
    captured: dict[str, object] = {}

    def fake_urlopen(request, timeout):
        captured["request"] = request
        captured["timeout"] = timeout
        return FakeResponse()

    monkeypatch.setenv("GEMINI_API_KEY", "test-key-never-log")
    monkeypatch.setenv("GEMINI_MODEL", "gemini-test-model")
    monkeypatch.setattr(gemini, "urlopen", fake_urlopen)

    answer = generate_gemini_answer(
        question="Why do objects fall?",
        language="en",
        grade=9,
        history=[{"role": "assistant", "content": "We are learning gravitation."}],
        curriculum_context="Gravity pulls objects toward Earth.",
        mastery=42,
    )

    request = captured["request"]
    assert answer == "A clear answer for class nine."
    assert request.full_url.endswith("/gemini-test-model:generateContent")
    assert "test-key-never-log" not in request.full_url
    assert request.get_header("X-goog-api-key") == "test-key-never-log"
    assert captured["timeout"] == 12
    body = json.loads(request.data)
    assert body["systemInstruction"]["parts"][0]["text"].find("Class 9") >= 0
    assert "Gravity pulls objects toward Earth." in body["systemInstruction"]["parts"][0]["text"]
    assert "42%" in body["systemInstruction"]["parts"][0]["text"]
    assert body["contents"][0]["role"] == "model"
    assert body["contents"][-1]["parts"][0]["text"] == "Why do objects fall?"


def test_gemini_requires_a_server_side_key(monkeypatch) -> None:
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)

    with pytest.raises(GeminiProviderError, match="not configured"):
        generate_gemini_answer("Question", "en", 9, [], "", None)


def test_gemini_rejects_an_empty_provider_response(monkeypatch) -> None:
    class EmptyResponse(FakeResponse):
        def read(self):
            return json.dumps({"candidates": [{"content": {"parts": []}}]}).encode()

    monkeypatch.setenv("GEMINI_API_KEY", "test-key")
    monkeypatch.setattr(gemini, "urlopen", lambda request, timeout: EmptyResponse())

    with pytest.raises(GeminiProviderError, match="empty response"):
        generate_gemini_answer("Question", "en", 9, [], "", None)
