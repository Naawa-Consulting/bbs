"""Carga a Postgres de los datos a nivel respondiente de un estudio.

Por qué existe: `journey_metrics`/`touchpoint_metrics` están agregadas a (estudio × marca),
así que en modo `supabase` los filtros demográficos de la Scope Bar no tienen sobre qué
operar. Estas dos tablas llevan a Postgres lo mismo que el camino `legacy` lee de parquet,
para que la segmentación se pueda calcular al vuelo. Ver `supabase/sql/031`.

Por qué escribe directo a Postgres y no por el callback a Vercel: el Push manda un solo
JSON a una función serverless, cuyo límite de cuerpo son 4.5 MB. Las respuestas a nivel
respondiente del corpus completo pesan ~640 MB en ese formato — 140 veces por encima. Este
módulo usa PostgREST con la misma service-role key que ya se usa para el RPC de rate models
(`app/storage/postgres_rpc.py`), en lotes, sin agregar un driver de Postgres ni un secreto
nuevo.
"""
from __future__ import annotations

import logging
import math
import time
from typing import Iterator

import httpx
import pandas as pd

from app.core.config import get_settings
from app.data.demographics import load_demographics_config, normalize_demographics_config, respondents_key
from app.data.warehouse import blob_exists, read_parquet_blob

logger = logging.getLogger(__name__)

# Lotes de 20000 filas: ~2 MB de JSON por request, bien por debajo de cualquier límite y
# lo bastante grande para que el costo por request no domine. Subirlo más no acelera mucho
# y empeora el reintento cuando uno falla.
CHUNK_ROWS = 20000
MAX_ATTEMPTS = 4


class RespondentPushError(RuntimeError):
    pass


def _client() -> tuple[httpx.Client, str, dict]:
    settings = get_settings()
    if not settings.supabase_url or not settings.supabase_service_role_key:
        raise RespondentPushError("SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY no configuradas.")
    base = settings.supabase_url.rstrip("/")
    headers = {
        "Authorization": f"Bearer {settings.supabase_service_role_key}",
        "apikey": settings.supabase_service_role_key,
        "Content-Type": "application/json",
    }
    return httpx.Client(timeout=httpx.Timeout(180.0)), base, headers


def _request(client: httpx.Client, method: str, url: str, headers: dict, **kwargs) -> httpx.Response:
    last: Exception | None = None
    for attempt in range(MAX_ATTEMPTS):
        try:
            resp = client.request(method, url, headers=headers, **kwargs)
            if resp.status_code < 400:
                return resp
            # 429/5xx son transitorios; 4xx de esquema no lo son y no vale reintentar.
            if resp.status_code not in (429, 500, 502, 503, 504):
                raise RespondentPushError(f"{method} {url} -> {resp.status_code}: {resp.text[:400]}")
            last = RespondentPushError(f"{resp.status_code}: {resp.text[:200]}")
        except httpx.HTTPError as exc:
            last = exc
        time.sleep(0.5 * (attempt + 1))
    raise RespondentPushError(f"{method} {url} falló tras {MAX_ATTEMPTS} intentos: {last}")


def _chunks(rows: list[dict], size: int) -> Iterator[list[dict]]:
    for start in range(0, len(rows), size):
        yield rows[start : start + size]


def _clean(value: object) -> object:
    """NaN/NaT de pandas no son JSON válido; PostgREST los rechaza con un 400 poco claro."""
    if value is None:
        return None
    if isinstance(value, float) and math.isnan(value):
        return None
    if value is pd.NaT:
        return None
    return value


def _text(value: object) -> str | None:
    cleaned = _clean(value)
    if cleaned is None:
        return None
    text = str(cleaned).strip()
    return text or None


def _resolve_nse_labels(study_id: str, nse_var: str | None) -> dict[str, str]:
    """Códigos de NSE -> etiqueta cruda del estudio, igual que hace legacy al filtrar.

    Deliberadamente sin normalizar: legacy compara contra esta etiqueta tal cual, y la
    expansión de grupos (AB/C/DE) ya ocurre antes, en la capa de Next.
    """
    if not nse_var:
        return {}
    labels_key = f"warehouse/raw/study_id={study_id}/raw_value_labels.parquet"
    if not blob_exists(labels_key):
        return {}
    labels = read_parquet_blob(labels_key)
    if not {"var_code", "value_code", "value_label"}.issubset(labels.columns):
        return {}
    scoped = labels[labels["var_code"].astype(str) == str(nse_var)]
    return {
        str(row.value_code): str(row.value_label).strip()
        for row in scoped.itertuples()
        if _text(row.value_label)
    }


def build_respondent_rows(study_id: str) -> tuple[list[dict], list[dict]]:
    """Arma las filas de las dos tablas a partir de los parquet del estudio.

    Devuelve (demograficos, hechos). `respondent_no` es un entero denso asignado aquí; el
    id original viaja en la tabla de demográficos para poder rastrear una fila hasta el
    archivo fuente.
    """
    resp_key = respondents_key(study_id)
    curated_key = f"warehouse/curated/study_id={study_id}/fact_journey.parquet"
    if not blob_exists(resp_key):
        raise RespondentPushError(f"{study_id}: no existe respondents.parquet")
    if not blob_exists(curated_key):
        raise RespondentPushError(f"{study_id}: no existe fact_journey.parquet")

    respondents = read_parquet_blob(resp_key)
    if "respondent_id" not in respondents.columns:
        raise RespondentPushError(f"{study_id}: respondents.parquet sin respondent_id")

    config = normalize_demographics_config(load_demographics_config(study_id))
    nse_labels = _resolve_nse_labels(study_id, config.get("nse_var"))

    has = set(respondents.columns)
    numbering: dict[str, int] = {}
    demo_rows: list[dict] = []
    for position, row in enumerate(respondents.itertuples()):
        respondent_id = _text(getattr(row, "respondent_id", None))
        if respondent_id is None or respondent_id in numbering:
            continue
        numbering[respondent_id] = position

        survey_date = _text(getattr(row, "date", None)) if "date" in has else None
        year = None
        if survey_date:
            try:
                year = int(survey_date[:4])
            except ValueError:
                year = None

        nse_code = _text(getattr(row, "nse_code", None)) if "nse_code" in has else None
        age = _clean(getattr(row, "age", None)) if "age" in has else None
        weight = _clean(getattr(row, "weight", None)) if "weight" in has else None

        demo_rows.append(
            {
                "study_id": study_id,
                "respondent_no": position,
                "respondent_id": respondent_id,
                "gender": _text(getattr(row, "gender", None)) if "gender" in has else None,
                "nse": nse_labels.get(nse_code) if nse_code else None,
                "age": float(age) if age is not None else None,
                "survey_date": survey_date,
                "year": year,
                "weight": float(weight) if weight is not None else None,
            }
        )

    facts = read_parquet_blob(curated_key)
    fact_rows: list[dict] = []
    has_value_raw = "value_raw" in facts.columns
    has_touchpoint = "touchpoint" in facts.columns
    for row in facts.itertuples():
        respondent_id = _text(getattr(row, "respondent_id", None))
        number = numbering.get(respondent_id) if respondent_id else None
        if number is None:
            # Una respuesta cuyo respondiente no está en respondents.parquet no puede
            # filtrarse por demográficos; legacy la contaría en el total pero no en el
            # filtrado. Se omite, y el conteo se reporta para poder detectarlo.
            continue
        brand = _text(getattr(row, "brand", None))
        stage = _text(getattr(row, "stage", None))
        if not brand or not stage:
            continue
        value = _clean(getattr(row, "value", None))
        value_raw = _clean(getattr(row, "value_raw", None)) if has_value_raw else None
        fact_rows.append(
            {
                "study_id": study_id,
                "respondent_no": number,
                "stage": stage.lower(),
                "brand": brand,
                "touchpoint": _text(getattr(row, "touchpoint", None)) if has_touchpoint else None,
                "value": int(value) if value is not None else None,
                "value_raw": float(value_raw) if value_raw is not None else None,
            }
        )

    return demo_rows, fact_rows


# El filtro va como parámetro y SIN comillas. PostgREST trata las comillas dobles como
# parte del valor, así que `study_id=eq."x"` no coincide con la fila cuyo study_id es `x`:
# devuelve 200 habiendo afectado cero filas. Se detectó porque ningún estudio quedaba
# marcado pese a cargar bien — y el mismo defecto en el DELETE habría duplicado las filas
# al recargar un estudio en vez de reemplazarlas. Los study_id son [a-z0-9_], así que sin
# comillas es correcto; httpx se encarga de codificar la URL.
def _delete_study(client: httpx.Client, base: str, headers: dict, study_id: str) -> None:
    for table in ("respondent_facts", "respondent_demographics"):
        _request(
            client,
            "DELETE",
            f"{base}/rest/v1/{table}",
            {**headers, "Prefer": "return=minimal"},
            params={"study_id": f"eq.{study_id}"},
        )


def _set_flag(client: httpx.Client, base: str, headers: dict, study_id: str, value: bool) -> None:
    """Marca el estudio y comprueba que la fila existió.

    Una escritura de PostgREST que no coincide con ninguna fila responde 200, no error. Sin
    esta comprobación un filtro mal formado pasa desapercibido, que es justo lo que ocurrió
    la primera vez.
    """
    resp = _request(
        client,
        "PATCH",
        f"{base}/rest/v1/study_catalog",
        {**headers, "Prefer": "return=representation"},
        params={"study_id": f"eq.{study_id}"},
        json={"has_respondent_data": value},
    )
    try:
        affected = len(resp.json())
    except ValueError:
        affected = 0
    if affected != 1:
        raise RespondentPushError(
            f"{study_id}: study_catalog no tiene fila para marcar has_respondent_data "
            f"(filas afectadas={affected}). El estudio debe publicarse antes de cargar sus "
            f"datos a nivel respondiente."
        )


def push_respondent_data(study_id: str) -> dict:
    """Reemplaza en Postgres los datos a nivel respondiente de un estudio.

    Borra primero y vuelve a insertar, igual que hace el Push con journey/touchpoints. Si
    algo falla a la mitad, deja el estudio SIN datos (no a medias) y con la marca en false,
    para que una consulta filtrada lo excluya en vez de mezclar números incompletos.
    """
    started = time.perf_counter()
    demo_rows, fact_rows = build_respondent_rows(study_id)
    client, base, headers = _client()
    try:
        _delete_study(client, base, headers, study_id)
        _set_flag(client, base, headers, study_id, False)
        try:
            for table, rows in (
                ("respondent_demographics", demo_rows),
                ("respondent_facts", fact_rows),
            ):
                for chunk in _chunks(rows, CHUNK_ROWS):
                    _request(
                        client,
                        "POST",
                        f"{base}/rest/v1/{table}",
                        {**headers, "Prefer": "return=minimal"},
                        json=chunk,
                    )
            _set_flag(client, base, headers, study_id, True)
        except Exception:
            logger.exception("respondent push falló para %s — revirtiendo", study_id)
            try:
                _delete_study(client, base, headers, study_id)
                _set_flag(client, base, headers, study_id, False)
            except Exception:
                logger.exception("no se pudo revertir la carga parcial de %s", study_id)
            raise
    finally:
        client.close()

    return {
        "study_id": study_id,
        "respondents": len(demo_rows),
        "facts": len(fact_rows),
        "seconds": round(time.perf_counter() - started, 1),
    }
