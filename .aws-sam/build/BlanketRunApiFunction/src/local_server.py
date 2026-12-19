"""Local development API server (stdlib only). Same dispatcher as Lambda, backed by MemoryStore (+ JSON file).
Refuses to run in production, binds to 127.0.0.1 by default, and uses demo auth unless Cognito is configured."""
import base64
import json
import logging
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qsl, urlsplit

from .api import routes  # noqa: F401
from .api.app import ConfigError, Deps, _respond, build_deps, handle_event
from .config import Config


def make_handler(deps: Deps):
    max_body = deps.cfg.max_body_bytes
    max_image = deps.cfg.max_image_bytes

    class Handler(BaseHTTPRequestHandler):
        server_version = "BlanketRunLocal"
        sys_version = ""

        def _serve(self):
            parts = urlsplit(self.path)
            is_local_put = parts.path.startswith("/uploads/local/") and self.command == "PUT"
            limit = max_image if is_local_put else max_body
            try:
                length = int(self.headers.get("Content-Length") or 0)
            except ValueError:
                length = -1
            body = None
            is_b64 = False
            if length > limit or length < 0:        # never read oversized bodies into memory
                if is_local_put:
                    origin = self.headers.get("Origin")
                    res = _respond(
                        413,
                        {"error": {"code": "payload_too_large", "message": f"Uploaded file must be at most {limit} bytes"}},
                        origin,
                        deps.cfg,
                        uuid.uuid4().hex,
                    )
                    payload = res["body"].encode()
                    self.send_response(res["statusCode"])
                    for k, v in res["headers"].items():
                        self.send_header(k, v)
                    self.send_header("Content-Length", str(len(payload)))
                    self.end_headers()
                    self.wfile.write(payload)
                    return
                body = "x" * (max_body + 1)
            elif length:
                raw = self.rfile.read(length)
                if is_local_put:
                    body = base64.b64encode(raw).decode("ascii")
                    is_b64 = True
                else:
                    body = raw.decode("utf-8", "replace")
            event = {"httpMethod": self.command, "path": parts.path, "headers": dict(self.headers.items()),
                     "queryStringParameters": dict(parse_qsl(parts.query)) or None, "body": body, "isBase64Encoded": is_b64}
            res = handle_event(event, deps)
            payload = base64.b64decode(res["body"]) if res.get("isBase64Encoded") else res["body"].encode()
            self.send_response(res["statusCode"])
            for k, v in res["headers"].items():
                self.send_header(k, v)
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)

        do_GET = do_POST = do_PUT = do_OPTIONS = do_DELETE = do_PATCH = _serve

        def log_message(self, fmt, *args):  # request logging is done by the dispatcher (no tokens/bodies)
            pass
    return Handler


def serve(cfg: Config, host: str = "127.0.0.1", port: int = 3001, seed_if_empty: bool = False) -> None:
    if cfg.app_env == "production":
        raise ConfigError("The local server must not be used with APP_ENV=production")
    deps = build_deps(cfg)
    if seed_if_empty and not deps.ctx.store.scan("centres"):
        from .seed import seed
        print("Seeded demo data:", seed(deps.ctx.store, cfg))
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(message)s")
    mode = "DEMO AUTH (development only)" if cfg.demo_mode else "Cognito JWT"
    print(f"BlanketRun API on http://{host}:{port}  [{mode}]  store={cfg.store_backend}")
    ThreadingHTTPServer((host, port), make_handler(deps)).serve_forever()
