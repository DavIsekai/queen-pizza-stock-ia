"""Cliente REST liviano para Supabase PostgREST y Auth sobre requests.

Compatible tanto con llaves JWT legadas (`eyJ...`) como con las nuevas llaves
`sb_secret_...` y `sb_publishable_...`.
"""

from __future__ import annotations

import os
from typing import Any, Mapping, Optional

import requests

try:
    from dotenv import load_dotenv

    load_dotenv()
except ImportError:
    pass


class SupabaseRestError(Exception):
    """Error controlado en llamadas HTTP hacia Supabase REST o Auth."""

    def __init__(self, status_code: int, message: str, detail: Any = None) -> None:
        super().__init__(message)
        self.status_code = int(status_code)
        self.message = message
        self.detail = detail


_SUPABASE_PATH_SUFFIXES = ("/rest/v1", "/auth/v1", "/storage/v1", "/realtime/v1")


def normalize_supabase_url(raw_url: str) -> str:
    """Normaliza la URL base de Supabase eliminando barras y sufijos de API accidentales."""
    cleaned = (raw_url or "").strip().rstrip("/")
    if not cleaned:
        return ""
    while True:
        lower = cleaned.lower()
        matched = False
        for suffix in _SUPABASE_PATH_SUFFIXES:
            if lower.endswith(suffix):
                cleaned = cleaned[: -len(suffix)].rstrip("/")
                matched = True
                break
        if not matched:
            break
    return cleaned


def get_supabase_url() -> str:
    """Obtiene la URL base de Supabase desde variables de entorno."""
    url = normalize_supabase_url(
        os.getenv("SUPABASE_URL") or os.getenv("VITE_SUPABASE_URL") or ""
    )
    if not url:
        raise SupabaseRestError(500, "Falta configurar SUPABASE_URL en el entorno.")
    return url


def get_service_role_key() -> str:
    """Obtiene la llave administrativa de servidor desde SUPABASE_SERVICE_ROLE_KEY."""
    key = (os.getenv("SUPABASE_SERVICE_ROLE_KEY") or "").strip()
    if not key:
        raise SupabaseRestError(500, "Falta configurar SUPABASE_SERVICE_ROLE_KEY en el entorno.")
    return key


def get_auth_api_key() -> str:
    """Obtiene la llave apikey para validar JWT en /auth/v1/user."""
    key = (
        os.getenv("SUPABASE_SERVICE_ROLE_KEY")
        or os.getenv("VITE_SUPABASE_ANON_KEY")
        or ""
    ).strip()
    if not key:
        raise SupabaseRestError(
            500,
            "Falta configurar SUPABASE_SERVICE_ROLE_KEY o VITE_SUPABASE_ANON_KEY.",
        )
    return key


def build_admin_headers(
    service_key: Optional[str] = None,
    extra: Optional[Mapping[str, str]] = None,
) -> dict[str, str]:
    """Construye encabezados administrativos para PostgREST (/rest/v1/...).

    Regla de compatibilidad Supabase:
    - Siempre envia `apikey: <service_key>`.
    - Solo agrega `Authorization: Bearer <service_key>` si la llave empieza con `eyJ`
      (JWT legado). Las llaves nuevas `sb_secret_...` NO deben enviarse en
      `Authorization: Bearer` porque PostgREST las rechaza.
    """
    key = (service_key if service_key is not None else get_service_role_key()).strip()
    if not key:
        raise SupabaseRestError(500, "Llave administrativa de Supabase vacia.")

    headers: dict[str, str] = {
        "apikey": key,
        "Content-Type": "application/json",
        "Accept": "application/json",
    }

    if key.startswith("eyJ"):
        headers["Authorization"] = f"Bearer {key}"

    if extra:
        headers.update(extra)

    return headers


def build_user_auth_headers(
    user_jwt: str,
    api_key: Optional[str] = None,
) -> dict[str, str]:
    """Construye encabezados para validar el JWT de un usuario en /auth/v1/user."""
    resolved_api_key = (api_key if api_key is not None else get_auth_api_key()).strip()
    return {
        "apikey": resolved_api_key,
        "Authorization": f"Bearer {user_jwt.strip()}",
        "Accept": "application/json",
    }


def _parse_response_body(response: requests.Response) -> Any:
    """Decodifica JSON cuando existe contenido; de lo contrario retorna texto."""
    if not response.content:
        return None
    try:
        return response.json()
    except ValueError:
        return response.text


class SupabaseRestClient:
    """Cliente HTTP minimalista para operar tablas y RPCs en Supabase."""

    def __init__(
        self,
        base_url: Optional[str] = None,
        service_key: Optional[str] = None,
        timeout: int = 15,
    ) -> None:
        self.base_url = normalize_supabase_url(base_url) if base_url else get_supabase_url()
        self.service_key = (
            service_key.strip() if service_key is not None else get_service_role_key()
        )
        self.timeout = timeout

    def _request(
        self,
        method: str,
        path: str,
        params: Optional[Mapping[str, Any]] = None,
        json_body: Any = None,
        extra_headers: Optional[Mapping[str, str]] = None,
    ) -> Any:
        url = f"{self.base_url}{path}"
        headers = build_admin_headers(service_key=self.service_key, extra=extra_headers)
        try:
            response = requests.request(
                method=method,
                url=url,
                params=params,
                json=json_body,
                headers=headers,
                timeout=self.timeout,
            )
        except requests.Timeout as exc:
            raise SupabaseRestError(504, "Tiempo de espera agotado al consultar Supabase.", str(exc)) from exc
        except requests.RequestException as exc:
            raise SupabaseRestError(502, "Error de red al comunicarse con Supabase.", str(exc)) from exc

        body = _parse_response_body(response)
        if response.status_code >= 400:
            msg = "Error en consulta PostgREST."
            if isinstance(body, dict):
                msg = body.get("message") or body.get("error_description") or body.get("error") or msg
            raise SupabaseRestError(response.status_code, str(msg), detail=body)

        return body

    def rpc(self, fn_name: str, payload: Optional[Mapping[str, Any]] = None) -> Any:
        """Ejecuta una funcion RPC de PostgreSQL via POST /rest/v1/rpc/<fn_name>."""
        return self._request("POST", f"/rest/v1/rpc/{fn_name}", json_body=dict(payload or {}))

    def select(self, table: str, params: Optional[Mapping[str, Any]] = None) -> list[dict[str, Any]]:
        """Consulta filas de una tabla via GET /rest/v1/<table>."""
        data = self._request("GET", f"/rest/v1/{table}", params=params)
        return data if isinstance(data, list) else ([] if data is None else [data])

    def insert(
        self,
        table: str,
        payload: Any,
        returning: bool = True,
    ) -> list[dict[str, Any]]:
        """Inserta uno o varios registros via POST /rest/v1/<table>."""
        prefer = "return=representation" if returning else "return=minimal"
        data = self._request(
            "POST",
            f"/rest/v1/{table}",
            json_body=payload,
            extra_headers={"Prefer": prefer},
        )
        if isinstance(data, list):
            return data
        return [data] if isinstance(data, dict) else []

    def update(
        self,
        table: str,
        params: Mapping[str, Any],
        payload: Mapping[str, Any],
        returning: bool = True,
    ) -> list[dict[str, Any]]:
        """Actualiza registros que cumplan el filtro via PATCH /rest/v1/<table>."""
        prefer = "return=representation" if returning else "return=minimal"
        data = self._request(
            "PATCH",
            f"/rest/v1/{table}",
            params=params,
            json_body=dict(payload),
            extra_headers={"Prefer": prefer},
        )
        if isinstance(data, list):
            return data
        return [data] if isinstance(data, dict) else []


def rpc(fn_name: str, payload: Optional[Mapping[str, Any]] = None) -> Any:
    """Atajo de modulo para ejecutar un RPC usando credenciales del entorno."""
    return SupabaseRestClient().rpc(fn_name, payload=payload)


def select(table: str, params: Optional[Mapping[str, Any]] = None) -> list[dict[str, Any]]:
    """Atajo de modulo para consultar una tabla usando credenciales del entorno."""
    return SupabaseRestClient().select(table, params=params)


def insert(table: str, payload: Any, returning: bool = True) -> list[dict[str, Any]]:
    """Atajo de modulo para insertar registros usando credenciales del entorno."""
    return SupabaseRestClient().insert(table, payload=payload, returning=returning)


def update(
    table: str,
    params: Mapping[str, Any],
    payload: Mapping[str, Any],
    returning: bool = True,
) -> list[dict[str, Any]]:
    """Atajo de modulo para actualizar registros usando credenciales del entorno."""
    return SupabaseRestClient().update(table, params=params, payload=payload, returning=returning)
