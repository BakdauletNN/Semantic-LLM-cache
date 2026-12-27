import csv
import re
from functools import lru_cache
from pathlib import Path
from typing import List, Tuple

from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

from app.embeddings import _load_model

SEED_DATASET = Path(__file__).resolve().parents[1] / "data" / "cache_match_examples.csv"
NUMBER_PATTERN = re.compile(r"(?<!\w)\d+(?:[.,]\d+)?(?!\w)")
IDENTIFIER_PATTERN = re.compile(r"(?<!\w)[a-zа-я]*\d+[a-zа-я0-9-]*(?!\w)", re.IGNORECASE)
TOKEN_PATTERN = re.compile(r"[a-zа-я0-9]+", re.IGNORECASE)
COLORS = {
    "black", "blue", "gray", "green", "red", "silver", "white", "yellow",
    "белый", "белая", "белое", "белые", "голубой", "голубая", "зеленый",
    "зеленая", "красный", "красная", "оранжевый", "розовый", "серебристый",
    "серый", "серая", "синяя", "синий", "черная", "черный",
}


def has_value_conflict(query: str, candidate: str) -> bool:
    query = query.casefold()
    candidate = candidate.casefold()
    for pattern in (NUMBER_PATTERN, IDENTIFIER_PATTERN):
        query_values = set(pattern.findall(query))
        candidate_values = set(pattern.findall(candidate))
        if query_values != candidate_values and (query_values or candidate_values):
            return True

    query_colors = set(TOKEN_PATTERN.findall(query)) & COLORS
    candidate_colors = set(TOKEN_PATTERN.findall(candidate)) & COLORS
    return query_colors != candidate_colors and bool(query_colors or candidate_colors)


def pair_features(query: str, candidate: str, similarity: float) -> List[float]:
    query_tokens = set(TOKEN_PATTERN.findall(query.casefold()))
    candidate_tokens = set(TOKEN_PATTERN.findall(candidate.casefold()))
    union = query_tokens | candidate_tokens
    intersection = query_tokens & candidate_tokens
    jaccard = len(intersection) / len(union) if union else 1.0
    containment = (
        len(intersection) / min(len(query_tokens), len(candidate_tokens))
        if query_tokens and candidate_tokens
        else 0.0
    )
    return [
        similarity,
        jaccard,
        containment,
        float(has_value_conflict(query, candidate)),
        float(query.strip().casefold() == candidate.strip().casefold()),
    ]


@lru_cache(maxsize=1)
def _trained_classifier():
    rows = []
    with SEED_DATASET.open(encoding="utf-8", newline="") as dataset:
        rows.extend(csv.DictReader(dataset))
    if not rows:
        raise ValueError("The reviewed cache-match seed dataset is empty")

    texts = []
    for row in rows:
        texts.extend((row["query"], row["cached_prompt"]))
    embeddings = _load_model().encode(texts, normalize_embeddings=True)

    features = []
    labels = []
    for index, row in enumerate(rows):
        similarity = float(embeddings[index * 2] @ embeddings[index * 2 + 1])
        features.append(
            pair_features(row["query"], row["cached_prompt"], similarity)
        )
        labels.append(int(row["reuse"]))
    if len(set(labels)) != 2:
        raise ValueError("The seed dataset must contain both reuse and reject examples")

    classifier = make_pipeline(
        StandardScaler(),
        LogisticRegression(class_weight="balanced", max_iter=1000),
    )
    classifier.fit(features, labels)
    return classifier


def shadow_confidence(query: str, candidate: str, similarity: float) -> float:
    probabilities = _trained_classifier().predict_proba(
        [pair_features(query, candidate, similarity)]
    )[0]
    return float(probabilities[1])
