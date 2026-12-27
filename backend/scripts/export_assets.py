"""Export only the S3 reads and their reachable FastAPI schema definitions."""

import json
from pathlib import Path

from app.main import app

BASE = "/api/v1/assets"
ENDPOINTS = {
    "": "AssetPage",
    "/{asset_id}": "AssetDetailOut",
    "/{asset_id}/components": "ComponentListOut",
    "/{asset_id}/components/{component_id}": "ComponentDetailOut",
}
TARGET = Path(__file__).resolve().parents[2] / ".planning" / "contracts" / "openapi-assets.json"


def references(value):
    if isinstance(value, dict):
        if "$ref" in value:
            yield value["$ref"]
        for child in value.values():
            yield from references(child)
    elif isinstance(value, list):
        for child in value:
            yield from references(child)


def asset_spec():
    full = app.openapi()
    paths = {BASE + suffix: {"get": full["paths"][BASE + suffix]["get"]} for suffix in ENDPOINTS}
    schemas = {}
    schemes = {}
    for suffix, expected in ENDPOINTS.items():
        op = paths[BASE + suffix]["get"]
        assert op["security"] == [{"APIKeyCookie": []}, {"HTTPBearer": []}]
        for requirement in op["security"]:
            for key in requirement:
                schemes[key] = full["components"]["securitySchemes"][key]
        params = {p["name"] for p in op["parameters"] if p["in"] == "query"}
        assert params == (
            set() if suffix else {"q", "plant_id", "model_key", "asset_type_id", "status", "sort", "page", "page_size"}
        )
        assert {p["name"] for p in op["parameters"] if p["in"] == "path"} == {
            name for name in ("asset_id", "component_id") if "{" + name + "}" in suffix
        }
        for code in ["200", "401", "403", "422", "500"] + (["404"] if suffix else []):
            schema = op["responses"][code]["content"]["application/json"]["schema"]
            assert schema["$ref"] == "#/components/schemas/" + (expected if code == "200" else "AssetError")

    pending = list(references(paths))
    while pending:
        ref = pending.pop()
        assert ref.startswith("#/components/schemas/")
        name = ref.rsplit("/", 1)[1]
        if name not in schemas:
            schemas[name] = full["components"]["schemas"][name]
            pending.extend(references(schemas[name]))
    return {
        "openapi": full["openapi"],
        "info": full["info"],
        "paths": paths,
        "components": {"securitySchemes": schemes, "schemas": schemas},
    }


if __name__ == "__main__":
    spec = asset_spec()
    text = json.dumps(spec, indent=2, ensure_ascii=False, sort_keys=True) + "\n"
    parsed = json.loads(text)
    for ref in references(parsed):
        node = parsed
        for name in ref[2:].split("/"):
            node = node[name]
    TARGET.write_text(text, encoding="utf-8", newline="\n")
    print("PASS", len(spec["paths"]), "GET operations,", len(spec["components"]["schemas"]), "schemas")
