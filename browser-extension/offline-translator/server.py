#!/usr/bin/env python3
import json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import argostranslate.translate

HOST = "127.0.0.1"
PORT = 8765


def _build_translation(source_code: str, target_code: str):
    installed_languages = argostranslate.translate.get_installed_languages()

    source_lang = next((lang for lang in installed_languages if lang.code == source_code), None)
    target_lang = next((lang for lang in installed_languages if lang.code == target_code), None)

    if source_lang is None or target_lang is None:
        raise RuntimeError(
            f"Required language pair is not installed: {source_code}->{target_code}. "
            "Run install_dutch_model.py first."
        )

    translation = source_lang.get_translation(target_lang)
    if translation is None:
        raise RuntimeError(
            f"Installed languages found but translation pair is unavailable: {source_code}->{target_code}."
        )

    return translation


class TranslatorHandler(BaseHTTPRequestHandler):
    server_version = "ArgosLocalTranslator/1.0"

    def _set_headers(self, status_code=200):
        self.send_response(status_code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()

    def do_OPTIONS(self):
        self._set_headers(204)

    def do_POST(self):
        if self.path != "/translate":
            self._set_headers(404)
            self.wfile.write(json.dumps({"error": "Not found"}).encode("utf-8"))
            return

        content_length = int(self.headers.get("Content-Length", "0"))
        body = self.rfile.read(content_length)

        try:
            payload = json.loads(body.decode("utf-8") if body else "{}")
            source = str(payload.get("source", "nl")).strip() or "nl"
            target = str(payload.get("target", "en")).strip() or "en"

            q = payload.get("q", [])
            if isinstance(q, str):
                lines = [q]
                single = True
            elif isinstance(q, list):
                lines = [str(item) for item in q]
                single = False
            else:
                raise ValueError("Field 'q' must be a string or an array of strings")

            translation = _build_translation(source, target)
            translated = [translation.translate(text) for text in lines]

            response = {
                "translatedText": translated[0] if single else translated,
                "source": source,
                "target": target,
                "provider": "argoslocal",
            }

            self._set_headers(200)
            self.wfile.write(json.dumps(response).encode("utf-8"))
        except Exception as exc:
            self._set_headers(500)
            self.wfile.write(json.dumps({"error": str(exc)}).encode("utf-8"))

    def log_message(self, fmt, *args):
        print(f"[ArgosLocal] {self.address_string()} - {fmt % args}")


if __name__ == "__main__":
    print("Starting Argos local translator on http://127.0.0.1:8765/translate")
    print("Press Ctrl+C to stop.")
    server = ThreadingHTTPServer((HOST, PORT), TranslatorHandler)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
