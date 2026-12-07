import base64
import gzip
import hashlib
import hmac
import json
import os
import subprocess
import sys
import tempfile
import time
import urllib.request
from http.server import BaseHTTPRequestHandler
from pathlib import Path

class handler(BaseHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        super().end_headers()

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header("Access-Control-Allow-Methods", "POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()

    def do_POST(self):
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 < length < 24000:
                raise ValueError("Invalid import request")
            ticket = json.loads(self.rfile.read(length))
            payload = ticket["payload"]
            signature = hmac.new(os.environ["BLOB_READ_WRITE_TOKEN"].encode(),
                                 ("pptx:" + payload).encode(), hashlib.sha256).hexdigest()
            if not hmac.compare_digest(signature, ticket["signature"]):
                raise ValueError("Invalid import ticket")
            job = json.loads(base64.urlsafe_b64decode(payload + "==="))
            if job["expires"] < time.time() * 1000:
                raise ValueError("Import expired. Select the file again.")
            with urllib.request.urlopen(job["source"], timeout=25) as response:
                data = response.read(12 * 1024 * 1024 + 1)
            if len(data) > 12 * 1024 * 1024:
                raise ValueError("The presentation exceeds 12 MB")
            parser = Path(__file__).resolve().parents[1] / "server" / "import-template-pptx.py"
            with tempfile.NamedTemporaryFile(suffix=".pptx") as source:
                source.write(data)
                source.flush()
                result = subprocess.run([sys.executable, str(parser), source.name], timeout=50,
                                        stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, check=True)
            converted = json.loads(result.stdout)
            if "error" in converted:
                raise ValueError(converted["error"])
            request = urllib.request.Request(job["dest"], method="PUT", data=gzip.compress(result.stdout),
                                             headers={"Content-Type": "application/octet-stream"})
            with urllib.request.urlopen(request, timeout=30):
                pass
            status, output = 200, {"converted": True}
        except ValueError as error:
            status, output = 400, {"error": str(error)[:400]}
        except Exception:
            status, output = 503, {"error": "Presentation conversion failed. Please retry."}
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(json.dumps(output).encode())
