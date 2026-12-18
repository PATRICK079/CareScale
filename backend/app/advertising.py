"""Offline cumulative reporting. No network calls or vendor mutations."""

import csv
from decimal import Decimal
from io import StringIO
from typing import Literal
from uuid import UUID

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field, ValidationError

from .main import query, require


class AdReport(BaseModel):
    model_config = ConfigDict(extra="forbid")
    centre: UUID | None = None
    content: str = Field(min_length=1, max_length=200000)


class Snapshot(BaseModel):
    model_config = ConfigDict(extra="forbid")
    platform: Literal["Meta Ads", "Google Ads"]
    account_id: str = Field(pattern=r"^[0-9]{1,32}$")
    external_id: str = Field(pattern=r"^[0-9]{1,32}$")
    spend: Decimal = Field(ge=0, max_digits=13, decimal_places=2)
    impressions: int = Field(ge=0, le=9007199254740991)
    clicks: int = Field(ge=0, le=9007199254740991)


def apply_report(ctx, data, acquisition):
    from .growth import centre

    db, u = ctx
    if acquisition:
        require(u, "admin")
        if data.centre:
            raise HTTPException(422, "Agency reports cannot specify a centre")
        table = "acquisition_campaigns"
    else:
        if not data.centre:
            raise HTTPException(422, "Select a centre")
        centre(ctx, data.centre, "campaigns")
        table = "campaigns"
    try:
        reader = csv.DictReader(StringIO(data.content.lstrip("\ufeff")), strict=True)
        if sorted(reader.fieldnames or []) != sorted(Snapshot.model_fields):
            raise HTTPException(
                422, "Expected platform,account_id,external_id,spend,impressions,clicks"
            )
        rows = []
        seen = set()
        for line, raw in enumerate(reader, 2):
            item = Snapshot.model_validate(raw)
            key = (item.platform, item.account_id, item.external_id)
            if key in seen:
                raise HTTPException(422, f"Duplicate campaign on row {line}")
            seen.add(key)
            rows.append(item)
    except (ValidationError, csv.Error) as exc:
        raise HTTPException(
            422, f"Invalid campaign data near CSV line {reader.line_num}"
        ) from exc
    if not 1 <= len(rows) <= 500:
        raise HTTPException(422, "Import 1 to 500 campaigns")
    changed = 0
    for line, item in sorted(
        enumerate(rows, 2),
        key=lambda x: (x[1].platform, x[1].account_id, x[1].external_id),
    ):
        params = dict(**item.model_dump(), agency=u.agency, c=data.centre)
        row = query(
            db,
            f"""select id,spend,impressions,clicks from {table} where agency=:agency
        and platform=:platform and account_id=:account_id and external_id=:external_id
        """
            + ("" if acquisition else " and centre=:c")
            + " for update",
            **params,
        ).first()
        if not row:
            raise HTTPException(
                422,
                f"No campaign mapping for row {line} in this workspace. Nothing imported.",
            )
        if (row.spend, row.impressions, row.clicks) == (
            item.spend,
            item.impressions,
            item.clicks,
        ):
            continue
        query(
            db,
            f"""update {table} set spend=:spend,impressions=:impressions,clicks=:clicks,
        metric_source='CSV',ad_updated=clock_timestamp() where agency=:agency and id=:id""",
            id=row.id,
            **params,
        )
        changed += 1
    return dict(updated=changed, unchanged=len(rows) - changed)
