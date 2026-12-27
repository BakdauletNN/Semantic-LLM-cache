from prometheus_client import Counter, Histogram

CACHE_LOOKUPS = Counter(
    "ai_cache_lookups_total",
    "Cache lookup outcomes",
    labelnames=("outcome",),
)
LLM_TOKENS_USED = Counter(
    "ai_llm_tokens_used_total",
    "Input and output tokens reported by the provider",
)
CACHE_TOKENS_SAVED = Counter(
    "ai_cache_tokens_saved_total",
    "Provider tokens avoided by response-cache hits",
)
SHADOW_CONFIDENCE = Histogram(
    "ai_cache_shadow_confidence",
    "Classifier probability for a candidate cache match",
    buckets=(0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 0.95, 1.0),
)
