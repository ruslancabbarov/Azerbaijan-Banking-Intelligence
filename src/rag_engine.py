import json
import os
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from dotenv import load_dotenv
from openai import OpenAI
from pypdf import PdfReader
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import cosine_similarity

ROOT = Path(__file__).resolve().parent.parent
ENV_PATH = ROOT / ".env"

if ENV_PATH.exists():
    _raw_env = ENV_PATH.read_text(encoding="utf-8-sig")
    ENV_PATH.write_text(_raw_env, encoding="utf-8")

load_dotenv(dotenv_path=ENV_PATH, override=True)

DOCS_DIR = ROOT / "app" / "static" / "rag_docs"
DOCS_DIR.mkdir(parents=True, exist_ok=True)

SCAN_DIRS = [
    ROOT / "docs",
    ROOT / "policy",
    DOCS_DIR,
]

_CLIENT: Optional[OpenAI] = None
_CHUNKS: List[Dict[str, str]] = []
_VECTORIZER: Optional[TfidfVectorizer] = None
_TFIDF_MATRIX = None
_SOURCES: List[str] = []


def _get_client() -> Tuple[OpenAI, str]:
    global _CLIENT
    if ENV_PATH.exists():
        raw = ENV_PATH.read_text(encoding="utf-8-sig")
        ENV_PATH.write_text(raw, encoding="utf-8")
    load_dotenv(dotenv_path=ENV_PATH, override=True)

    groq_key = os.getenv("GROQ_API_KEY", "").strip()
    if groq_key:
        if _CLIENT is None:
            _CLIENT = OpenAI(
                base_url="https://api.groq.com/openai/v1",
                api_key=groq_key,
            )
        return _CLIENT, "llama-3.3-70b-versatile"

    raise RuntimeError("GROQ_API_KEY tapılmadı! .env və ya Render Environment Variables bölməsini yoxla.")


def _read_file(filepath: Path, max_pages: int = 120) -> str:
    ext = filepath.suffix.lower()
    text = ""
    try:
        if ext == ".pdf":
            reader = PdfReader(str(filepath))
            total_p = len(reader.pages)
            limit = min(total_p, max_pages)
            print(f"[RAG] Oxunur: {filepath.name} ({limit}/{total_p} səhifə)...", flush=True)
            for i in range(limit):
                extracted = reader.pages[i].extract_text() or ""
                if extracted.strip():
                    text += f"\n[Səhifə {i + 1}]\n{extracted}"
        elif ext in {".md", ".txt", ".yaml", ".yml", ".json"}:
            print(f"[RAG] Oxunur: {filepath.name}...", flush=True)
            text = filepath.read_text(encoding="utf-8-sig")
    except Exception as e:
        print(f"[RAG Xəta] {filepath.name} oxunmadı: {e}", flush=True)
    return text


def _chunk_text(text: str, chunk_size: int = 1600, overlap: int = 250) -> List[str]:
    chunks = []
    start = 0
    while start < len(text):
        part = text[start : start + chunk_size].strip()
        if len(part) > 60:
            chunks.append(part)
        start += chunk_size - overlap
    return chunks


def load_all_chunks(force_rebuild: bool = False) -> Tuple[List[Dict[str, str]], List[str]]:
    global _CHUNKS, _VECTORIZER, _TFIDF_MATRIX, _SOURCES

    if not force_rebuild and _CHUNKS and _TFIDF_MATRIX is not None:
        return _CHUNKS, _SOURCES

    print("[RAG] Sənədlər oxunur və vektor indeksi qurulur...", flush=True)
    chunks = []
    sources_set = set()

    for folder in SCAN_DIRS:
        if not folder.exists():
            continue
        category = "POLICY (Daxili Bank Qaydaları)" if folder.name == "policy" else "REGULATION & DOCS"
        for filepath in folder.iterdir():
            if not filepath.is_file():
                continue
            raw_text = _read_file(filepath)
            if not raw_text.strip():
                continue
            sources_set.add(filepath.name)
            for part in _chunk_text(raw_text):
                chunks.append({
                    "text": part,
                    "source": filepath.name,
                    "category": category,
                })

    _CHUNKS = chunks
    _SOURCES = sorted(list(sources_set))

    if _CHUNKS:
        texts = [c["text"] for c in _CHUNKS]
        _VECTORIZER = TfidfVectorizer(ngram_range=(1, 2), max_features=25000)
        _TFIDF_MATRIX = _VECTORIZER.fit_transform(texts)
        print(f"[RAG] İndeks hazırdır: {len(_CHUNKS)} parça, {len(_SOURCES)} mənbə.", flush=True)

    return _CHUNKS, _SOURCES


def _retrieve(query: str, top_k: int = 6) -> List[Dict[str, Any]]:
    load_all_chunks(force_rebuild=False)
    if not _CHUNKS or _VECTORIZER is None or _TFIDF_MATRIX is None:
        return []
    q_vec = _VECTORIZER.transform([query])
    scores = cosine_similarity(q_vec, _TFIDF_MATRIX).flatten()
    top_indices = scores.argsort()[::-1][:top_k]
    return [
        {**_CHUNKS[idx], "score": float(scores[idx])}
        for idx in top_indices
        if scores[idx] > 0.02
    ]


def ask_rag(
    question: str,
    role: str = "worker",
    lang: str = "az",
    customer_context: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    retrieved = _retrieve(question, top_k=6)

    context_blocks = []
    used_sources = set()
    for r in retrieved:
        context_blocks.append(f"[{r['category']} | Mənbə: {r['source']}]\n{r['text']}")
        used_sources.add(r["source"])

    context_str = (
        "\n\n---\n\n".join(context_blocks)
        if context_blocks
        else "Sənədlərdə uyğun məlumat tapılmadı."
    )

    model_context = "Hazırda aktiv kredit qiymətləndirmə (skoring) nəticəsi seçilməyib."
    if customer_context:
        model_context = (
            "Aktiv Kredit Skoring və SHAP Nəticəsi:\n"
            + json.dumps(customer_context, ensure_ascii=False, indent=2, default=str)
        )

    if role == "worker":
        role_instruction = (
            "Sən bankın Kredit Risk Analitikinin AI assistentisən (Worker View). "
            "Texniki terminlərdən (PD, LGD, Basel IRB, EBA, DTI, SHAP dəyərləri, zone_final) tam istifadə et, "
            "sənədlərə istinad ver və LightGBM/SHAP model qərarını bankın daxili siyasəti ilə əsaslandır."
        )
    else:
        role_instruction = (
            "Sən bankın Müştəri Xidmətləri AI assistentisən (Customer View). "
            "Müştəriyə nəzakətli, aydın və sadə dildə cavab ver. "
            "Gizli model əmsallarını və daxili PD faizini müştəriyə açıqlama; yalnız ümumi səbəbləri və bank şərtlərini izah et."
        )

    fallback_msg = (
        "Bilmirəm, bu barədə təqdim olunan bank sənədlərində məlumat yoxdur."
        if lang == "az"
        else "I don't know; this information is not available in the provided bank documents."
    )

    system_prompt = f"""Sən 'Azerbaijan Banking Intelligence' platformasının rəsmi AI assistentisən.
{role_instruction}

MƏCBURİ QAYDALAR:
1. İstifadəçi sadəcə salamlaşarsa ("salam", "hello" və s.), nəzakətlə salam ver və bank siyasəti, AMB/EBA standartları və ya kredit skoring nəticələri barədə kömək edə biləcəyini bildir.
2. Digər bütün suallarda cavabını YALNIZ aşağıdakı 'SƏNƏD KONTEKSTİ' və 'MODEL NƏTİCƏSİ' bölmələrinə əsaslandır.
3. Əgər soruşulan fakt sənədlərdə və ya model nəticəsində yoxdursa, təxmin etmə və dəqiq bu ifadəni yaz: "{fallback_msg}"
4. Cavab dili: {'Azərbaycan dili' if lang == 'az' else 'English'}.

MODEL NƏTİCƏSİ:
{model_context}

SƏNƏD KONTEKSTİ:
{context_str}
"""

    try:
        client, _ = _get_client()
        # Groq hesabında aktiv olan modelleri avtomatik yoxla
        preferred = [
            "llama-3.3-70b-versatile",
            "llama-3.1-8b-instant",
            "llama3-70b-8192",
            "llama3-8b-8192",
            "mixtral-8x7b-32768",
            "gemma2-9b-it",
        ]
        try:
            avail = [m.id for m in client.models.list().data if "whisper" not in m.id and "guard" not in m.id]
            models_to_try = [m for m in preferred if m in avail] + [m for m in avail if m not in preferred]
        except Exception:
            models_to_try = preferred

        answer_text = None
        last_err = None
        for m in models_to_try[:5]:
            try:
                completion = client.chat.completions.create(
                    model=m,
                    messages=[
                        {"role": "system", "content": system_prompt},
                        {"role": "user", "content": question},
                    ],
                    temperature=0.2,
                    max_tokens=1024,
                )
                answer_text = completion.choices[0].message.content
                break
            except Exception as err:
                last_err = err
                continue

        if answer_text is None:
            raise last_err
    except Exception as e:
        print(f"[RAG Chat Xəta]: {e}", flush=True)
        answer_text = f"API xətası: {str(e)}"