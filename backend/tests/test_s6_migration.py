from pathlib import Path

from alembic import command
from alembic.config import Config
from sqlalchemy import MetaData, create_engine, inspect, select

from app.models import utcnow


def test_existing_order_survives_upgrade(isolated_url):
    root = Path(__file__).resolve().parents[1]
    cfg = Config(str(root / "alembic.ini"))
    cfg.set_main_option("script_location", str(root / "alembic"))
    command.upgrade(cfg, "0005_asset_component_metadata")
    engine = create_engine(isolated_url)
    try:
        old = MetaData()
        old.reflect(engine)
        now = utcnow()
        with engine.begin() as conn:
            def add(table, **values):
                return conn.execute(old.tables[table].insert().values(**values)).inserted_primary_key[0]

            plan = add("plans", name="Basic")
            org = add("organizations", name="Legacy", plan_id=plan)
            plant = add("plants", org_id=org, code="MAIN", name="Legacy")
            kind = add("asset_types", org_id=org, name="Pump", category="Pump", model_key="legacy", code="L")
            asset = add("assets", org_id=org, plant_id=plant, asset_type_id=kind, tag="X", name="Pump", created_at=now)
            common = dict(org_id=org, plant_id=plant, asset_id=asset, tier="EMERGENCY_4H", created_at=now, title="Old")
            alert = add("alerts", **common, status="ACKNOWLEDGED", summary="Old")
            order = add("work_orders", **common, alert_id=alert, status="CLOSED", closed_at=now, updated_at=now,
                        evidence_urls=["/api/v1/evidence/old.jpg"], ai_compliance_summary="Legacy QA note")
            add("audit_log", org_id=org, plant_id=plant, entity="work_order", entity_id=order, action="qa_close",
                summary="Old", created_at=now)
            tables = [old.tables[t] for t in ("work_orders", "alerts", "audit_log")]
            before = [conn.execute(select(t)).all() for t in tables]
        command.upgrade(cfg, "head")
        with engine.connect() as conn:
            assert before == [conn.execute(select(t)).all() for t in tables]
            assert conn.exec_driver_sql("SELECT source, created_by, qa_notes FROM work_orders").one() == (
                "telemetry", None, None)
            assert any(k["constrained_columns"] == ["created_by"] for k in inspect(conn).get_foreign_keys("work_orders"))
        command.downgrade(cfg, "0005_asset_component_metadata")
        with engine.connect() as conn:
            assert before == [conn.execute(select(t)).all() for t in tables]
    finally:
        engine.dispose()
