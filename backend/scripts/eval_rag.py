"""K8 golden-question RAG evaluation runner against an isolated temporary SQLite database."""

import argparse
import json
import os
from pathlib import Path
import tempfile


def main() -> int:
    parser = argparse.ArgumentParser(description="Run the K8 golden-question RAG evaluation.")
    parser.add_argument(
        "--report",
        type=Path,
        help="Optional path to write the JSON evaluation report.",
    )
    args = parser.parse_args()

    with tempfile.TemporaryDirectory(prefix="mfg-k8-eval-") as tmp:
        root = Path(tmp)
        os.environ.update(
            DATABASE_URL=f"sqlite:///{root / 'eval.db'}",
            SQLITE_FALLBACK_URL=f"sqlite:///{root / 'eval.db'}",
            POSTGRES_URL="",
            STORAGE_DIR=str(root / "storage"),
            DEV_MODE="true",
            SECRET_KEY="k8-eval-only-signing-key",
            TEST_USE_POSTGRES="0",
        )
        from app.config import get_settings

        get_settings.cache_clear()
        import app.models  # noqa: F401  (register ORM tables on Base.metadata)
        from app.database import Base, SessionLocal, engine, refresh_vector_mode

        try:
            Base.metadata.create_all(bind=engine)
            refresh_vector_mode(engine)
            from app.knowledge.evaluation import prepare_corpus, run_evaluation

            with SessionLocal() as db:
                workspace = prepare_corpus(db, root / "storage")
                report = run_evaluation(db, workspace)
        finally:
            engine.dispose()

    for case in report["cases"]:
        status = "PASS" if case["passed"] else "FAIL"
        print(f"{status} {case['name']}: {'; '.join(case['failure_reasons']) or 'ok'}")
    metrics = report["metrics"]
    print(
        "metrics:",
        json.dumps(metrics, sort_keys=True),
    )
    print(
        f"{'PASS' if report['passed'] else 'FAIL'} K8 golden RAG evaluation "
        f"({metrics['total_cases']} cases)"
    )
    if args.report:
        args.report.parent.mkdir(parents=True, exist_ok=True)
        args.report.write_text(
            json.dumps(report, indent=2, sort_keys=True) + "\n", encoding="utf8"
        )
        print(f"report: {args.report}")
    return 0 if report["passed"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
