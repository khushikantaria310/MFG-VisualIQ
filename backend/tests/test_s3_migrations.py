from pathlib import Path

from alembic import command
from alembic.config import Config
from alembic.script import ScriptDirectory
from sqlalchemy import MetaData, create_engine, inspect, select
from sqlalchemy.orm import Session

from app.models import Asset, AssetType, TypePart, User, utcnow
from app.seed import seed_demo_data

S1 = "0003_full_platform_schema"
S2 = "0004_plant_admin_and_scope"
S3 = "0005_asset_component_metadata"


def test_populated_upgrade_and_disposable_downgrade(isolated_url):
    root = Path(__file__).resolve().parents[1]
    cfg = Config(str(root / "alembic.ini"))
    cfg.set_main_option("script_location", str(root / "alembic"))
    graph = ScriptDirectory.from_config(cfg)
    assert graph.get_heads() == ["0006_knowledge_contract_fields"]
    assert graph.get_revision("0006_knowledge_contract_fields").down_revision == "s6_work_order_drafts"
    assert graph.get_revision("s6_work_order_drafts").down_revision == S3
    command.upgrade(cfg, S1)
    engine = create_engine(isolated_url)
    try:
        metadata = MetaData()
        metadata.reflect(engine)
        with engine.begin() as conn:

            def add(table, **values):
                return conn.execute(metadata.tables[table].insert().values(**values)).inserted_primary_key[0]

            plan = add("plans", name="Professional")
            main_ids = []
            for n in range(3):
                org = add("organizations", name=f"Org {n}", plan_id=plan)
                if n < 2:
                    main_ids.append(add("plants", org_id=org, code="MAIN", name=f"Plant {n}"))
                add(
                    "users",
                    org_id=org,
                    email=f"user{n}@example.com",
                    full_name="Legacy User",
                    password_hash="disabled",
                    role="technician",
                    created_at=utcnow(),
                )
                if n == 0:
                    add(
                        "users",
                        org_id=org,
                        email="owner@example.com",
                        full_name="Existing Admin",
                        password_hash="disabled",
                        role="admin",
                        created_at=utcnow(),
                    )
                    at = add(
                        "asset_types",
                        org_id=org,
                        code="NIS-50-32-160",
                        name="Edited type",
                        category="Pump",
                        model_key="nis_50_32_160",
                    )
                    part = add(
                        "type_parts",
                        asset_type_id=at,
                        component_id="pumpVolute",
                        label="Edited label",
                        explode_vector=[1, 2, 3],
                    )
                    asset = add(
                        "assets",
                        org_id=org,
                        plant_id=main_ids[0],
                        name="Edited name",
                        asset_type_id=at,
                        tag="NIS-01",
                        serial_no="NIS-2025-055",
                        notes="Edited notes",
                        created_at=utcnow(),
                    )
        command.upgrade(cfg, S2)
        with engine.connect() as conn:
            assert conn.execute(select(User.plant_id).order_by(User.id)).scalars().all() == [
                main_ids[0],
                None,
                main_ids[1],
                None,
            ]
        command.upgrade(cfg, S3)
        with Session(engine) as db:
            assert db.get(Asset, asset).is_demo is False
            assert db.get(Asset, asset).rated_specs is None
            assert db.get(AssetType, at).geometry_is_illustrative is True
            assert db.get(TypePart, part).material is None
            seed_demo_data(db)
            seed_demo_data(db)
            demo = db.get(Asset, asset)
            assert demo.is_demo and demo.rated_specs == {"motor_power_kw": 0.55}
            assert (demo.name, demo.notes) == ("Edited name", "Edited notes")
            assert db.get(AssetType, at).name == "Edited type"
            assert db.get(TypePart, part).label == "Edited label"
            assert db.get(TypePart, part).explode_vector == [1, 2, 3]
        command.downgrade(cfg, S2)
        assert "is_demo" not in {c["name"] for c in inspect(engine).get_columns("assets")}
        command.downgrade(cfg, S1)
        with engine.connect() as conn:
            assert conn.scalar(select(User.plant_id).where(User.email == "user0@example.com")) == main_ids[0]
        command.upgrade(cfg, "head")
    finally:
        engine.dispose()
