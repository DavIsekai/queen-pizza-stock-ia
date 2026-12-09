"""Guardia de autenticacion JWT y autorizacion por rol/sucursal."""

from __future__ import annotations

from typing import Any, Iterable, Mapping, Optional

import requests

from api._core.supabase_rest import (
    SupabaseRestClient,
    SupabaseRestError,
    build_user_auth_headers,
    get_auth_api_key,
    get_supabase_url,
)


class AuthError(Exception):
    """Error tipado de autenticacion (401) o autorizacion (403)."""

    def __init__(self, status_code: int, message: str, code: str = "AUTH_ERROR") -> None:
        super().__init__(message)
        self.status_code = int(status_code)
        self.message = message
        self.code = code


def extract_bearer_token(headers: Mapping[str, str]) -> str:
    """Extrae el JWT desde el encabezado Authorization: Bearer <token>."""
    if not headers:
        raise AuthError(401, "Falta el encabezado Authorization.", code="MISSING_AUTH_HEADER")

    auth_value = None
    for key, value in headers.items():
        if str(key).lower() == "authorization":
            auth_value = str(value).strip()
            break

    if not auth_value:
        raise AuthError(401, "Falta el encabezado Authorization.", code="MISSING_AUTH_HEADER")

    parts = auth_value.split(None, 1)
    if len(parts) != 2 or parts[0].lower() != "bearer" or not parts[1].strip():
        raise AuthError(
            401,
            "Formato invalido en Authorization. Use: Bearer <supabase_jwt>.",
            code="INVALID_AUTH_FORMAT",
        )

    return parts[1].strip()


def verify_request_auth(
    headers: Mapping[str, str],
    allowed_roles: Optional[Iterable[str]] = None,
    client: Optional[SupabaseRestClient] = None,
    timeout: int = 10,
) -> dict[str, Any]:
    """Valida el JWT contra Supabase Auth y verifica el perfil en public.profiles.

    Retorna:
        { user_id, role, branch_id, full_name }
    Lanza AuthError(401) si el token es invalido o AuthError(403) si el usuario
    esta inactivo o no posee el rol permitido.
    """
    token = extract_bearer_token(headers)

    try:
        base_url = client.base_url if client else get_supabase_url()
        auth_headers = build_user_auth_headers(token, api_key=get_auth_api_key())
        response = requests.get(
            f"{base_url}/auth/v1/user",
            headers=auth_headers,
            timeout=timeout,
        )
    except SupabaseRestError as exc:
        raise AuthError(500, exc.message, code="AUTH_CONFIG_ERROR") from exc
    except requests.Timeout as exc:
        raise AuthError(504, "Tiempo de espera agotado validando la sesion.", code="AUTH_TIMEOUT") from exc
    except requests.RequestException as exc:
        raise AuthError(502, "Error de conexion validando la sesion.", code="AUTH_NETWORK_ERROR") from exc

    if response.status_code != 200:
        raise AuthError(401, "Token de sesion invalido o expirado.", code="INVALID_TOKEN")

    try:
        user_payload = response.json()
    except ValueError as exc:
        raise AuthError(401, "Respuesta invalida de Supabase Auth.", code="INVALID_AUTH_RESPONSE") from exc

    user_id = str(user_payload.get("id") or "").strip()
    if not user_id:
        raise AuthError(401, "El token no corresponde a un usuario valido.", code="USER_NOT_FOUND")

    rest_client = client or SupabaseRestClient(base_url=base_url)
    try:
        profiles = rest_client.select(
            "profiles",
            params={
                "id": f"eq.{user_id}",
                "select": "id,role,branch_id,full_name,active",
                "limit": "1",
            },
        )
    except SupabaseRestError as exc:
        raise AuthError(500, f"No se pudo consultar el perfil del usuario: {exc.message}", code="PROFILE_LOOKUP_FAILED") from exc

    if not profiles:
        raise AuthError(403, "El usuario autenticado no tiene un perfil operativo asignado.", code="PROFILE_NOT_FOUND")

    profile = profiles[0]
    if not profile.get("active", False):
        raise AuthError(403, "La cuenta de usuario se encuentra inactiva.", code="PROFILE_INACTIVE")

    role = str(profile.get("role") or "").strip()
    if allowed_roles is not None:
        allowed_set = {str(r).strip() for r in allowed_roles}
        if role not in allowed_set:
            raise AuthError(
                403,
                f"El rol '{role}' no tiene permisos para ejecutar esta operacion.",
                code="ROLE_FORBIDDEN",
            )

    return {
        "user_id": user_id,
        "role": role,
        "branch_id": profile.get("branch_id"),
        "full_name": profile.get("full_name") or "",
    }


def assert_branch_access(auth_ctx: Mapping[str, Any], target_branch_id: str) -> None:
    """Verifica que un usuario de rol 'sucursal' solo acceda a su propia sucursal."""
    role = auth_ctx.get("role")
    if role == "sucursal":
        user_branch = str(auth_ctx.get("branch_id") or "")
        if not user_branch or user_branch != str(target_branch_id):
            raise AuthError(
                403,
                "Un usuario de sucursal no puede acceder ni auditar turnos de otra sucursal.",
                code="BRANCH_FORBIDDEN",
            )
