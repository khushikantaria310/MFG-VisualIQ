"""Reproduce scoped S6 and S7 documents directly from FastAPI, without a server."""

import argparse
import json
from pathlib import Path

from app.main import app
from scripts.export_assets import references

ROOT = Path(__file__).resolve().parents[2] / ".planning" / "contracts"


def subset(name):
    full = app.openapi()
    paths = {
        url: methods
        for url, methods in full["paths"].items()
        if url.startswith("/api/v1/" + name)
        or (name == "work-orders" and url == "/api/v1/technician/work-orders/{id}/repair")
    }
    schemes = {}
    for methods in paths.values():
        for operation in methods.values():
            assert operation["security"] == [{"APIKeyCookie": []}, {"HTTPBearer": []}]
            for security in operation["security"]:
                for key in security:
                    schemes[key] = full["components"]["securitySchemes"][key]
    assert sum(map(len, paths.values())) == (10 if name == "work-orders" else 1)
    schemas = {}
    pending = list(references(paths))
    while pending:
        ref = pending.pop()
        assert ref.startswith("#/components/schemas/")
        key = ref.split("/")[-1]
        if key not in schemas:
            schemas[key] = full["components"]["schemas"][key]
            pending.extend(references(schemas[key]))
    return dict(
        openapi=full["openapi"],
        info=full["info"],
        paths=paths,
        components=dict(schemas=schemas, securitySchemes=schemes),
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    for name in ("work-orders", "dashboard"):
        path = ROOT / f"openapi-{name}.json"
        data = subset(name)
        if not args.check:
            path.write_text(
                json.dumps(data, indent=2, sort_keys=True, ensure_ascii=False) + "\n", encoding="utf8", newline="\n"
            )
        assert json.loads(path.read_text(encoding="utf8")) == data
        print("PASS", name, len(data["paths"]), "paths")
