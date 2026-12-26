from datetime import date, datetime
from typing import TYPE_CHECKING

from sqlalchemy import (
    JSON,
    Boolean,
    false,
    true,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base

from .types import utcnow

if TYPE_CHECKING:
    from .document import Document
    from .org import Plant
    from .rules import Rule
    from .telemetry import TelemetryStream
    from .work_order import Alert, WorkOrder


class AssetType(Base):
    __tablename__ = "asset_types"
    __table_args__ = (UniqueConstraint("org_id", "code", name="uq_asset_types_org_code"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    org_id: Mapped[int] = mapped_column(ForeignKey("organizations.id"), nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    code: Mapped[str] = mapped_column(String(64), nullable=False)
    category: Mapped[str] = mapped_column(String(120), nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    model_key: Mapped[str] = mapped_column(String(64), nullable=False)
    source_type: Mapped[str] = mapped_column(String(32), default="CAD_STEP", server_default="CAD_STEP", nullable=False)
    geometry_is_illustrative: Mapped[bool] = mapped_column(Boolean, default=True, server_default=true())
    model_url: Mapped[str | None] = mapped_column(String(255), nullable=True)
    manifest_json: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)

    parts: Mapped[list["TypePart"]] = relationship(
        back_populates="asset_type", cascade="all, delete-orphan", order_by="TypePart.id"
    )
    metrics: Mapped[list["TypeMetric"]] = relationship(
        back_populates="asset_type", cascade="all, delete-orphan", order_by="TypeMetric.id"
    )
    documents: Mapped[list["Document"]] = relationship(back_populates="asset_type", cascade="all, delete-orphan")
    assets: Mapped[list["Asset"]] = relationship(back_populates="asset_type")


class TypePart(Base):
    __tablename__ = "type_parts"
    __table_args__ = (UniqueConstraint("asset_type_id", "component_id", name="uq_type_parts_component"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    asset_type_id: Mapped[int] = mapped_column(
        ForeignKey("asset_types.id", ondelete="CASCADE"), nullable=False, index=True
    )
    component_id: Mapped[str] = mapped_column(String(120), nullable=False)
    label: Mapped[str] = mapped_column(String(160), nullable=False)
    parent_component_id: Mapped[str | None] = mapped_column(String(120), nullable=True)
    function: Mapped[str | None] = mapped_column(Text)
    material: Mapped[str | None] = mapped_column(Text)
    notes: Mapped[str | None] = mapped_column(Text)
    explode_vector: Mapped[list[float]] = mapped_column(JSON, default=lambda: [0.0, 0.0, 0.0], nullable=False)

    asset_type: Mapped["AssetType"] = relationship(back_populates="parts")
    documents: Mapped[list["Document"]] = relationship(back_populates="type_part")


class TypeMetric(Base):
    __tablename__ = "type_metrics"
    __table_args__ = (UniqueConstraint("asset_type_id", "key", name="uq_type_metrics_key"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    asset_type_id: Mapped[int] = mapped_column(
        ForeignKey("asset_types.id", ondelete="CASCADE"), nullable=False, index=True
    )
    key: Mapped[str] = mapped_column(String(80), nullable=False)
    label: Mapped[str] = mapped_column(String(120), nullable=False)
    unit: Mapped[str] = mapped_column(String(32), nullable=False)
    min_value: Mapped[float] = mapped_column(Float, nullable=False)
    max_value: Mapped[float] = mapped_column(Float, nullable=False)

    asset_type: Mapped["AssetType"] = relationship(back_populates="metrics")


class Asset(Base):
    __tablename__ = "assets"
    __table_args__ = (UniqueConstraint("org_id", "tag", name="uq_assets_org_tag"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    org_id: Mapped[int] = mapped_column(ForeignKey("organizations.id"), nullable=False, index=True)
    asset_type_id: Mapped[int] = mapped_column(ForeignKey("asset_types.id"), nullable=False, index=True)
    plant_id: Mapped[int] = mapped_column(ForeignKey("plants.id"), nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    tag: Mapped[str] = mapped_column(String(64), nullable=False)
    serial_no: Mapped[str | None] = mapped_column(String(120), nullable=True)
    is_demo: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false())
    rated_specs: Mapped[dict | None] = mapped_column(JSON(none_as_null=True))
    installed_on: Mapped[date | None] = mapped_column(Date, nullable=True)
    telemetry_stream_id: Mapped[str | None] = mapped_column(String(120), nullable=True)
    status: Mapped[str] = mapped_column(String(24), default="active", nullable=False)  # active | inactive
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    asset_type: Mapped["AssetType"] = relationship(back_populates="assets")
    plant: Mapped["Plant"] = relationship(back_populates="assets")
    rules: Mapped[list["Rule"]] = relationship(back_populates="asset", cascade="all, delete-orphan")
    machine_documents: Mapped[list["Document"]] = relationship(back_populates="asset", cascade="all, delete-orphan")
    telemetry_stream: Mapped["TelemetryStream | None"] = relationship(
        back_populates="asset", uselist=False, cascade="all, delete-orphan"
    )
    alerts: Mapped[list["Alert"]] = relationship(back_populates="asset", cascade="all, delete-orphan")
    work_orders: Mapped[list["WorkOrder"]] = relationship(back_populates="asset", cascade="all, delete-orphan")
