import json
import re
from collections.abc import Mapping, Sequence
from fractions import Fraction
from typing import Any

from app.config import DATA_PATH


def load_curriculum() -> list[dict[str, Any]]:
    with DATA_PATH.open("r", encoding="utf-8") as f:
        payload = json.load(f)
    return payload.get("topics", [])


def get_topic(topic_id: str) -> dict[str, Any]:
    for topic in load_curriculum():
        if topic.get("id") == topic_id:
            return topic
    raise ValueError(f"Unknown topic: {topic_id}")


# ─── Topic detection ─────────────────────────────────────────────────────────

_ALIASES: dict[str, tuple[str, ...]] = {
    "fractions": (
        "fraction", "fractions", "numerator", "denominator", "numerators", "denominators",
        "½", "¼", "¾", "1/2", "1/4", "3/4",
        "ଭଗ୍ନାଂଶ", "ଲବ", "ହର",
    ),
    "force": (
        "force", "forces", "motion", "friction", "push", "pull", "pushes", "pulls",
        "newton", "newtons", "velocity", "acceleration", "inertia",
        "ବଳ", "ଗତି", "ଘର୍ଷଣ", "ତ୍ୱରଣ",
    ),
    "cell-structure": (
        "cell", "cells", "nucleus", "chloroplast", "membrane", "cytoplasm",
        "organelle", "organelles", "mitochondria", "ribosome", "vacuole",
        "କୋଷ", "ନ୍ୟୁକ୍ଲିୟସ", "ହରିତଲବକ", "କୋଷଝିଲ୍ଲୀ", "କେନ୍ଦ୍ରକ",
    ),
    "biodiversity": (
        "biodiversity", "ecosystem", "ecosystems", "producer", "consumer",
        "species", "habitat", "food chain", "food web", "ecology",
        "ଜୀବବିବିଧତା", "ପରିବେଶ", "ଉତ୍ପାଦକ", "ଖାଦ୍ୟ ଶୃଙ୍ଖଳ",
    ),
    "gravitation": (
        "gravity", "gravitation", "gravitational", "weight", "fall", "falling",
        "planet", "orbit", "satellite", "free fall",
        "ମାଧ୍ୟାକର୍ଷଣ", "ଗୁରୁତ୍ୱାକର୍ଷଣ", "ଓଜନ",
    ),
}

_FOLLOW_UP_MARKERS = (
    "can you give an example", "give an example", "another example", "show me an example",
    "explain that", "explain it", "explain more", "tell me more",
    "more about it", "why is that", "why does it", "how does it",
    "step by step", "what do you mean", "i don't understand", "can you clarify",
    "ଏହା", "ତାହା", "କାହିଁକି", "କିପରି", "ଉଦାହରଣ", "ଆଉ", "ପୁଣି", "ବୁଝାନ୍ତୁ",
)

_SHORT_FOLLOW_UPS = {"why", "how", "example", "more", "elaborate", "again", "please"}


def find_topic_for_question(
    question: str,
    history: Sequence[Mapping[str, str]] = (),
    language: str = "or",
) -> dict[str, Any] | None:
    normalized = question.casefold()

    # Direct keyword match against current question
    for topic in load_curriculum():
        terms = (topic["title"].casefold(), *_ALIASES.get(topic["id"], ()))
        if any(term in normalized for term in terms):
            return topic

    last_assistant = next(
        (message.get("content", "") for message in reversed(history) if message.get("role") == "assistant"),
        "",
    )
    for topic in load_curriculum():
        practice = topic.get("language", {}).get(language, {}).get("practice", [])
        for index, item in enumerate(practice):
            if item["question"] in last_assistant and evaluate_agent_answer(topic, language, question, index).get("is_answer"):
                return topic

    # Detect follow-up intent and resolve from conversation history
    is_short_follow_up = normalized.strip(" ?.!") in _SHORT_FOLLOW_UPS
    is_follow_up_phrase = any(marker in normalized for marker in _FOLLOW_UP_MARKERS)

    if is_short_follow_up or is_follow_up_phrase:
        for message in reversed(history):
            if not message:
                continue
            content = message.get("content", "").casefold()
            for topic in load_curriculum():
                terms = (topic["title"].casefold(), *_ALIASES.get(topic["id"], ()))
                if any(term in content for term in terms):
                    return topic

    return None


# ─── Answer evaluation ────────────────────────────────────────────────────────

def _normalize_answer(text: str) -> str:
    """Lower-case, strip whitespace, remove trailing punctuation."""
    return re.sub(r"[.!?,;]+$", "", text.strip().lower())


def evaluate_student_response(
    question_data: dict[str, Any],
    student_response: str,
) -> tuple[bool, str]:
    """
    Check whether a student's free-text response matches the expected answer.
    Returns (is_correct, correct_answer).

    Supports:
    - Exact normalised match
    - Substring containment (student typed a longer answer containing the key word)
    - Choice-index match ("b", "2", etc.)
    """
    correct_answer = str(question_data.get("answer", "")).strip()
    choices: list[str] = question_data.get("choices", [])
    response_norm = _normalize_answer(student_response)
    answer_norm = _normalize_answer(correct_answer)

    # Direct normalised match
    if response_norm == answer_norm:
        return True, correct_answer

    try:
        if Fraction(response_norm) == Fraction(answer_norm):
            return True, correct_answer
    except (ValueError, ZeroDivisionError):
        pass

    # Accept a complete correct answer within a sentence, but not a partial match.
    if answer_norm and len(answer_norm) >= 3 and answer_norm in response_norm:
        return True, correct_answer

    # Index-based answer ("a"/"1", "b"/"2", …)
    if choices:
        letters = "abcde"
        for i, choice in enumerate(choices):
            if response_norm in (letters[i], str(i + 1)):
                return (_normalize_answer(choice) == answer_norm), correct_answer

    return False, correct_answer


# ─── Learning agent response builders ────────────────────────────────────────

def format_agent_explanation(topic: dict[str, Any], language: str, grade: int) -> str:
    """Return the full teaching response for a matched topic."""
    lesson = topic["language"][language]
    practice = lesson["practice"]

    if language == "or":
        sections = [
            f"ଶ୍ରେଣୀ {grade} ପାଇଁ ସରଳ ବ୍ୟାଖ୍ୟା:\n{lesson['concept']}",
            f"ପାଠର ଉଦାହରଣ:\n{practice[0]['question']}",
        ]
        if len(practice) > 1:
            sections.append(f"ଏବେ ଚେଷ୍ଟା କର:\n{practice[1]['question']}")
        sections.append(f"ସଂକ୍ଷେପରେ:\n{lesson.get('summary', topic['summary'])}")
    else:
        sections = [
            f"Simple explanation for Class {grade}:\n{lesson['concept']}",
            f"Example from your lesson:\n{practice[0]['question']}",
        ]
        if len(practice) > 1:
            sections.append(f"Try this:\n{practice[1]['question']}")
        sections.append(f"In short:\n{lesson.get('summary', topic['summary'])}")

    return "\n\n".join(sections)


def format_follow_up_question(topic: dict[str, Any], language: str, question_index: int = 0) -> str:
    """Return a follow-up practice question from the lesson."""
    lesson = topic["language"].get(language, {})
    practice = lesson.get("practice", [])
    idx = min(question_index, len(practice) - 1) if practice else -1
    if idx < 0:
        return ""
    q = practice[idx]
    choices_text = "\n".join(f"  {chr(65+i)}. {c}" for i, c in enumerate(q.get("choices", [])))
    if language == "or":
        return f"ଚେଷ୍ଟା କର:\n{q['question']}\n{choices_text}"
    return f"Try this question:\n{q['question']}\n{choices_text}"


def evaluate_agent_answer(
    topic: dict[str, Any],
    language: str,
    student_response: str,
    question_index: int = 0,
) -> dict[str, Any]:
    """
    Evaluate whether a student's chat message is answering a lesson question.
    Returns a dict with: is_answer, is_correct, correct_answer, feedback, next_question.
    """
    lesson = topic["language"].get(language, {})
    practice = lesson.get("practice", [])
    if not practice or question_index >= len(practice):
        return {"is_answer": False}

    q = practice[question_index]
    choices = q.get("choices", [])
    response_norm = _normalize_answer(student_response)

    answer_norm = _normalize_answer(str(q.get("answer", "")))
    choice_norms = [_normalize_answer(choice) for choice in choices]
    valid_labels = {chr(ord("a") + index) for index in range(min(len(choices), 5))}
    valid_numbers = {str(index + 1) for index in range(len(choices))}
    is_plausible_answer = (
        len(response_norm) <= 80
        and (
            response_norm == answer_norm
            or (len(answer_norm) >= 3 and answer_norm in response_norm)
            or response_norm in choice_norms
            or response_norm in valid_labels
            or response_norm in valid_numbers
        )
    )
    if not is_plausible_answer:
        return {"is_answer": False}

    is_correct, correct_answer = evaluate_student_response(q, student_response)
    concept = lesson.get("concept", "")

    if is_correct:
        if language == "or":
            feedback = f"ଠିକ୍ ଉତ୍ତର! ✅ '{correct_answer}' ଠିକ୍ ଅଟେ।"
        else:
            feedback = f"Correct! ✅ '{correct_answer}' is right."
    else:
        if language == "or":
            feedback = (
                f"ଠିକ୍ ଉତ୍ତର ନୁହେଁ। ✗ ଆପଣ ଦେଲେ '{student_response}', "
                f"ଠିକ୍ ଉତ୍ତର ହେଉଛି '{correct_answer}'।\n\n"
                f"ମନେ ରଖ: {concept}"
            )
        else:
            feedback = (
                f"Not quite. ✗ You answered '{student_response}', "
                f"but the correct answer is '{correct_answer}'.\n\n"
                f"Remember: {concept}"
            )

    # Point to next practice question if available
    next_q_index = question_index + 1
    next_question = ""
    if next_q_index < len(practice):
        next_question = format_follow_up_question(topic, language, next_q_index)

    return {
        "is_answer": True,
        "is_correct": is_correct,
        "correct_answer": correct_answer,
        "feedback": feedback,
        "next_question": next_question,
    }


# ─── Lesson and assessment builders ──────────────────────────────────────────

def build_lesson(topic_id: str, language: str = "or") -> dict[str, Any]:
    topic = get_topic(topic_id)
    lang_data = topic["language"].get(language)
    if lang_data is None:
        raise ValueError(f"Unsupported learning language: {language}")
    return {
        "id": topic["id"],
        "title": lang_data.get("title", topic["title"]),
        "summary": lang_data.get("summary", topic["summary"]),
        "skill": topic["skill"],
        "language": language,
        "concept": lang_data["concept"],
        "questions": lang_data["practice"],
    }


def evaluate_answers(topic_id: str, answers: dict[str, Any], language: str = "or") -> dict[str, Any]:
    topic = build_lesson(topic_id, language)
    questions = topic["questions"]
    correct = 0
    results = []
    for index, question in enumerate(questions):
        response = str(answers.get(str(index), "")).strip()
        valid_answer = str(question["answer"]).strip()
        is_correct, _ = evaluate_student_response(question, response)
        if is_correct:
            correct += 1
        results.append({
            "question": question["question"],
            "your_answer": response,
            "correct_answer": valid_answer,
            "is_correct": is_correct,
        })

    total = len(questions) or 1
    score = int(round((correct / total) * 100))
    if language == "or":
        recommendation = "ବହୁତ ଭଲ! ପରବର୍ତ୍ତୀ ଆହ୍ୱାନକୁ ଯାଆନ୍ତୁ।" if score >= 70 else "ଧାରଣାଟି ପୁଣି ପଢ଼ି ଅଭ୍ୟାସ ପ୍ରଶ୍ନ କରନ୍ତୁ।"
    else:
        recommendation = "Great job! Move to the next challenge." if score >= 70 else "Review the concept and retry the practice set."
    return {
        "score": score,
        "correct": correct,
        "total": total,
        "recommendation": recommendation,
        "results": results,
    }


def next_topic_for_student(progress_by_topic: dict[str, int], fallback: str) -> str:
    if not progress_by_topic:
        return fallback
    weakest_topic = min(progress_by_topic.items(), key=lambda item: item[1])[0]
    return weakest_topic


def build_recommendation(topic_id: str, mastery: int, language: str = "or") -> dict[str, Any]:
    lesson = build_lesson(topic_id, language)
    if mastery < 50:
        action = "practice"
        reason = "ଆଗକୁ ଯିବା ପୂର୍ବରୁ ଏହି ଧାରଣାକୁ ପୁଣି ପଢ଼ନ୍ତୁ।" if language == "or" else "This concept needs a focused review before moving ahead."
    elif mastery < 80:
        action = "assessment"
        reason = "ଆପଣ ଦକ୍ଷତାର ନିକଟରେ; ଏକ ଛୋଟ ପରୀକ୍ଷା ଅଭ୍ୟାସକୁ ମଜବୁତ କରିବ।" if language == "or" else "You are close to mastery; a short quiz will strengthen the skill."
    else:
        action = "challenge"
        reason = "ଆପଣ ନୂଆ ଆହ୍ୱାନ ଓ ଗଭୀର ଅଭ୍ୟାସ ପାଇଁ ପ୍ରସ୍ତୁତ।" if language == "or" else "You are ready for a new challenge and a deeper application task."

    return {
        "topic": lesson["title"],
        "topic_id": topic_id,
        "action": action,
        "reason": reason,
        "language": language,
        "summary": lesson["summary"],
    }
