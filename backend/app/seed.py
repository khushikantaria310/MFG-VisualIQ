import argparse
import secrets
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database import SessionLocal
from app.manifests_loader import load_all_manifests
from app.models import (
    Asset,
    AssetType,
    Organization,
    Plan,
    Plant,
    Rule,
    RuleCondition,
    TypeMetric,
    TypePart,
    User,
)
from app.security import hash_password

SEED_PLANS = [
    {
        "name": "Starter",
        "max_users": 5,
        "max_assets": 5,
        "max_documents": 20,
        "max_storage_mb": 500,
        "is_active": True,
    },
    {
        "name": "Professional",
        "max_users": 25,
        "max_assets": 50,
        "max_documents": 200,
        "max_storage_mb": 5120,
        "is_active": True,
    },
    {
        "name": "Enterprise",
        "max_users": None,
        "max_assets": None,
        "max_documents": None,
        "max_storage_mb": None,
        "is_active": True,
    },
]


def _seed_type(db: Session, org_id: int, manifest: dict) -> AssetType | None:
    # Custom types can reuse a model. Never pick an arbitrary sibling.
    candidates = db.scalars(select(AssetType).where(
        AssetType.org_id == org_id, AssetType.model_key == manifest["model_key"]
    )).all()
    if len(candidates) <= 1:
        return candidates[0] if candidates else None
    for candidate in candidates:
        if candidate.code == manifest["code"]:
            return candidate
    raise ValueError("Multiple asset types share a demo model without its canonical code.")


def seed_manifest_parts(db: Session, asset_type: AssetType, manifest: dict) -> None:
    """Insert only missing component rows. The caller owns the transaction."""
    existing_parts_by_id = {
        p.component_id: p
        for p in db.scalars(
            select(TypePart).where(TypePart.asset_type_id == asset_type.id)
        ).all()
    }
    for part_data in manifest.get("parts", []):
        ev = [float(x) for x in part_data.get("explode_vector", [0.0, 0.0, 0.0])]
        existing_part = existing_parts_by_id.get(part_data["component_id"])
        if existing_part is None:
            db.add(
                TypePart(
                    asset_type_id=asset_type.id,
                    component_id=part_data["component_id"],
                    label=part_data["label"],
                    parent_component_id=part_data.get("parent_component_id"),
                    explode_vector=ev,
                )
            )


def seed_database(db: Session) -> None:
    plans_by_name: dict[str, Plan] = {}
    for p_data in SEED_PLANS:
        existing = db.scalar(select(Plan).where(Plan.name == p_data["name"]))
        if existing is None:
            plan = Plan(**p_data)
            db.add(plan)
            db.flush()
            plans_by_name[plan.name] = plan
        else:
            plans_by_name[existing.name] = existing

    starter = plans_by_name["Starter"]
    org = db.scalar(select(Organization).order_by(Organization.id))
    if org is None:
        org = Organization(name="Default Organization", plan_id=starter.id)
        db.add(org)
        db.flush()

    main_plant = db.scalar(
        select(Plant).where(Plant.org_id == org.id, Plant.code == "MAIN")
    )
    if main_plant is None:
        main_plant = Plant(
            org_id=org.id,
            name="Main plant",
            code="MAIN",
            location="Primary facility",
            is_active=True,
        )
        db.add(main_plant)
        db.flush()

    for manifest in load_all_manifests():
        existing_type = _seed_type(db, org.id, manifest)
        if existing_type is None:
            asset_type = AssetType(
                org_id=org.id,
                name=manifest["name"],
                code=manifest["code"],
                category=manifest["category"],
                description=manifest.get("description"),
                model_key=manifest["model_key"],
                source_type=manifest.get("source_type", "CAD_STEP"),
                model_url=manifest.get("model_url"),
                manifest_json=manifest,
                is_active=True,
            )
            db.add(asset_type)
            db.flush()
        else:
            asset_type = existing_type
            if asset_type.manifest_json is None:
                asset_type.manifest_json = manifest
            elif manifest["model_key"] == "nis_50_32_160":
                # Extend the stored snapshot without replacing user-edited part metadata.
                snapshot = asset_type.manifest_json
                stored = snapshot.get("parts", [])
                known = {part["component_id"] for part in stored}
                missing = [part for part in manifest["parts"] if part["component_id"] not in known]
                if missing:
                    asset_type.manifest_json = {**snapshot, "parts": stored + missing}
            if asset_type.model_url is None and manifest.get("model_url"):
                asset_type.model_url = manifest["model_url"]

        seed_manifest_parts(db, asset_type, manifest)

        existing_metric_keys = {
            m.key
            for m in db.scalars(
                select(TypeMetric).where(TypeMetric.asset_type_id == asset_type.id)
            ).all()
        }
        for metric_data in manifest.get("default_metrics", []):
            if metric_data["key"] not in existing_metric_keys:
                db.add(
                    TypeMetric(
                        asset_type_id=asset_type.id,
                        key=metric_data["key"],
                        label=metric_data["label"],
                        unit=metric_data["unit"],
                        min_value=float(metric_data["min_value"]),
                        max_value=float(metric_data["max_value"]),
                    )
                )

    db.commit()


def seed_demo_data(db: Session) -> None:
    """Idempotently seed demo users, plants, all 3 machine assets (incl. NIS), and 3-tier rules."""
    seed_database(db)
    org = db.scalar(select(Organization).order_by(Organization.id))
    assert org is not None

    # Ensure Professional plan so demo assets & users fit comfortably
    pro = db.scalar(select(Plan).where(Plan.name == "Professional"))
    if pro is not None and org.plan_id != pro.id and not db.scalar(select(Asset.id).where(Asset.org_id == org.id).limit(1)):
        org.plan_id = pro.id

    main_plant = db.scalar(select(Plant).where(Plant.org_id == org.id, Plant.code == "MAIN"))
    assert main_plant is not None

    plant_b = db.scalar(select(Plant).where(Plant.org_id == org.id, Plant.code == "PLANT-B"))
    if plant_b is None:
        plant_b = Plant(
            org_id=org.id,
            name="Plant B — Bottling",
            code="PLANT-B",
            location="South Packaging Wing",
            is_active=True,
        )
        db.add(plant_b)
        db.flush()

    demo_users = [
        ("plantadmin@plantguard.io", "Plant Admin", "plant_admin", main_plant.id, secrets.token_urlsafe(32)),
        ("admin@plantguard.io", "Shaman Krishna", "admin", None, "Admin123!"),
        ("approver@plantguard.io", "Priya Approver", "approver", main_plant.id, "Approver123!"),
        ("tech@plantguard.io", "Rohan Technician", "technician", main_plant.id, "Tech123!"),
    ]
    for email, name, role, pid, pw in demo_users:
        if db.scalar(select(User).where(User.email == email)) is None:
            db.add(
                User(
                    org_id=org.id,
                    plant_id=pid,
                    email=email,
                    full_name=name,
                    password_hash=hash_password(pw),
                    role=role,
                    is_active=True,
                    must_change_password=False,
                )
            )
    db.flush()

    types_by_key = {m["model_key"]: _seed_type(db, org.id, m) for m in load_all_manifests()}

    demo_assets = [
        (
            "fanel_mikser",
            main_plant.id,
            "Mixer Line 2",
            "MACHINE2034",
            "FM-2024-034",
            "Synthetic demo asset: primary sanitary hopper mixer.",
        ),
        (
            "chlf_12_20",
            main_plant.id,
            "Booster Pump 1",
            "PUMP-1",
            "CHLF-2024-101",
            "Synthetic demo asset: multistage centrifugal booster pump.",
        ),
        (
            "nis_50_32_160",
            main_plant.id,
            "Transfer Pump NIS-01",
            "NIS-01",
            "NIS-2025-055",
            "Synthetic demo asset: NIS(F)50-32-160 (0.55) end-suction transfer pump.",
        ),
    ]

    assets_by_tag: dict[str, Asset] = {}
    for mkey, pid, name, tag, serial, notes in demo_assets:
        at = types_by_key.get(mkey)
        if at is None:
            continue
        existing = db.scalar(select(Asset).where(Asset.org_id == org.id, Asset.tag == tag))
        if existing is None:
            existing = Asset(
                org_id=org.id,
                asset_type_id=at.id,
                plant_id=pid,
                name=name,
                tag=tag,
                serial_no=serial,
                status="active",
                notes=notes,
            )
            db.add(existing)
            db.flush()
        # A matching tag alone does not establish provenance for an operator-created asset.
        if existing.asset_type_id != at.id or (
            not existing.is_demo and existing.serial_no != serial and existing.notes != notes
        ):
            continue
        existing.is_demo = True
        if mkey == "nis_50_32_160" and existing.rated_specs is None:
            existing.rated_specs = {"motor_power_kw": 0.55}
        assets_by_tag[tag] = existing

    def _ensure_rule(
        asset: Asset,
        part_comp_id: str | None,
        rule_name: str,
        response: str,
        metric_key: str,
        op: str,
        val: float,
        duration_s: int,
        sla_h: int | None = None,
        auto_h: int | None = None,
        notify: list[str] | None = None,
    ) -> None:
        existing_r = db.scalar(
            select(Rule).where(Rule.asset_id == asset.id, Rule.name == rule_name)
        )
        if existing_r is not None:
            return
        part_id = None
        if part_comp_id:
            part = db.scalar(
                select(TypePart).where(
                    TypePart.asset_type_id == asset.asset_type_id,
                    TypePart.component_id == part_comp_id,
                )
            )
            part_id = part.id if part else None
        r = Rule(
            org_id=org.id,
            asset_id=asset.id,
            type_part_id=part_id,
            name=rule_name,
            response=response,
            match="all",
            sla_hours=sla_h,
            auto_approve_hours=auto_h,
            notify_roles=notify or [],
            is_enabled=True,
        )
        db.add(r)
        db.flush()
        db.add(
            RuleCondition(
                rule_id=r.id,
                metric_key=metric_key,
                operator=op,
                value=val,
                duration_seconds=duration_s,
            )
        )

    if "PUMP-1" in assets_by_tag:
        p1 = assets_by_tag["PUMP-1"]
        _ensure_rule(
            p1,
            "electricMotor",
            "Motor Winding Overheat (Emergency)",
            "emergency",
            "pump_temperature",
            "gt",
            85.0,
            60,
            sla_h=4,
        )
        _ensure_rule(
            p1,
            "pumpCasing",
            "Casing High Vibration (Work Order)",
            "workorder",
            "vibration",
            "gt",
            7.5,
            120,
            auto_h=24,
        )
        _ensure_rule(
            p1,
            "portPlugs",
            "Port Plug Pressure Drop (Inspection)",
            "inspection",
            "discharge_pressure",
            "lt",
            2.5,
            60,
            notify=["technician", "approver"],
        )

    if "NIS-01" in assets_by_tag:
        nis = assets_by_tag["NIS-01"]
        _ensure_rule(
            nis,
            "electricMotor",
            "NIS Motor Overcurrent (Emergency)",
            "emergency",
            "motor_current",
            "gt",
            14.0,
            30,
            sla_h=4,
        )
        _ensure_rule(
            nis,
            "adapterBracket",
            "Lantern Bracket Vibration (Work Order)",
            "workorder",
            "vibration",
            "gt",
            6.5,
            60,
            auto_h=24,
        )

    if "MACHINE2034" in assets_by_tag:
        fm = assets_by_tag["MACHINE2034"]
        _ensure_rule(
            fm,
            "leftPumpUnit",
            "Left Pump Overtemp (Emergency)",
            "emergency",
            "pump_temperature",
            "gt",
            82.0,
            60,
            sla_h=4,
        )
        _ensure_rule(
            fm,
            "hopperAndTray",
            "Low Hopper Level Advisory",
            "inspection",
            "hopper_level",
            "lt",
            15.0,
            60,
            notify=["technician"],
        )

    db.commit()


def main() -> None:
    parser = argparse.ArgumentParser(description="Seed PlantGuard CMMS database")
    parser.add_argument("--demo", action="store_true", help="Include synthetic demo users, assets, and rules")
    args = parser.parse_args()

    db = SessionLocal()
    try:
        if args.demo:
            seed_demo_data(db)
            print("Database seeded with synthetic demo data successfully.")
        else:
            seed_database(db)
            print("Database seeded successfully.")
    finally:
        db.close()


if __name__ == "__main__":
    main()
