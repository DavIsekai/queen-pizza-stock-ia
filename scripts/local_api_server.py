"""Servidor HTTP local para ejecutar las funciones serverless /api/*.py en desarrollo.

Uso:
    python scripts/local_api_server.py
"""

from __future__ import annotations

import os
import sys
import traceback
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from dotenv import load_dotenv

# Carga variables locales antes de importar modulos de /api
load_dotenv(ROOT_DIR / ".env.local", override=True)
load_dotenv(ROOT_DIR / ".env", override=False)

_raw_supabase_url = (os.getenv("SUPABASE_URL") or "").strip().rstrip("/")
if _raw_supabase_url.endswith("/rest/v1"):
    os.environ["SUPABASE_URL"] = _raw_supabase_url[: -len("/rest/v1")].rstrip("/")

from api._core.shift_loader import send_error_response
from api.audit_shift import handler as AuditShiftHandler
from api.export_excel import handler as ExportExcelHandler

ROUTES = {
    "/api/audit_shift": AuditShiftHandler,
    "/api/export_excel": ExportExcelHandler,
}


class LocalApiRouterHandler(BaseHTTPRequestHandler):
    """Enruta peticiones locales /api/* hacia los handlers de Vercel."""

    protocol_version = "HTTP/1.1"

    def _delegate(self, method: str) -> None:
        parsed = urlparse(self.path)
        route = parsed.path.rstrip("/") or "/"
        target_cls = ROUTES.get(route)
        if target_cls is None:
            send_error_response(
                self,
                404,
                "ENDPOINT_NOT_FOUND",
                f"Endpoint local no encontrado: {parsed.path}",
            )
            return

        method_fn = getattr(target_cls, f"do_{method}", None)
        if method_fn is None:
            send_error_response(
                self,
                405,
                "METHOD_NOT_ALLOWED",
                f"Metodo {method} no soportado para {parsed.path}",
            )
            return

        try:
            method_fn(self)
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            return
        except Exception:
            traceback.print_exc(file=sys.stderr)
            send_error_response(
                self,
                500,
                "LOCAL_API_ERROR",
                "Error interno inesperado en el servidor local /api.",
            )

    def do_OPTIONS(self) -> None:
        self._delegate("OPTIONS")

    def do_GET(self) -> None:
        self._delegate("GET")

    def do_POST(self) -> None:
        self._delegate("POST")

    def log_message(self, format: str, *args: object) -> None:
        sys.stdout.write(f"[api-local] {self.address_string()} - {format % args}\n")
        sys.stdout.flush()


def main() -> None:
    host = os.getenv("LOCAL_API_HOST", "127.0.0.1")
    port = int(os.getenv("LOCAL_API_PORT", "8000"))
    server = ThreadingHTTPServer((host, port), LocalApiRouterHandler)
    print(f"Servidor local Python /api activo en http://{host}:{port}")
    print("Rutas activas: POST /api/audit_shift | GET /api/export_excel")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nDeteniendo servidor local Python /api...")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
