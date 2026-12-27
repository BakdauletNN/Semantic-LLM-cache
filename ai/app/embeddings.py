from functools import lru_cache
from typing import Tuple

EMBEDDING_MODEL = "sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2"
EMBEDDING_DIMENSION = 384


@lru_cache(maxsize=1)
def _load_model():
    from sentence_transformers import SentenceTransformer

    return SentenceTransformer(EMBEDDING_MODEL)


def embed_prompt(prompt: str) -> Tuple[float, ...]:
    vector = _load_model().encode(prompt, normalize_embeddings=True).tolist()
    if len(vector) != EMBEDDING_DIMENSION:
        raise ValueError(
            "Embedding model returned %d dimensions; expected %d"
            % (len(vector), EMBEDDING_DIMENSION)
        )
    return tuple(float(i) for i in vector)
