"""Logique commune du mode vacances (dates, envoi, annulation, synchro API)."""
from __future__ import annotations

import time
from datetime import date, datetime, time as dtime

from homeassistant.exceptions import ServiceValidationError
from homeassistant.util import dt as dt_util

from .service import async_send_order


def _int(value) -> int:
    try:
        return int(value or 0)
    except (TypeError, ValueError):
        return 0


def _date_to_ts(d: date, fin_de_journee: bool) -> int:
    heure = dtime(23, 59) if fin_de_journee else dtime(0, 0)
    dt = datetime.combine(d, heure, tzinfo=dt_util.DEFAULT_TIME_ZONE)
    return int(dt.timestamp())


def _ts_to_date(ts: int) -> date | None:
    if not ts:
        return None
    return dt_util.as_local(dt_util.utc_from_timestamp(ts)).date()


def sync_from_api(coordinator) -> None:
    """Recopie les dates de l'API dans les inputs quand l'API a changé."""
    vac = (coordinator.data or {}).get("vacances") or {}
    dep = _int(vac.get("DATE_DEP_VACANCES"))
    ret = _int(vac.get("DATE_RET_VACANCES"))
    if coordinator.vacation_api_seen == (dep, ret):
        return
    coordinator.vacation_api_seen = (dep, ret)
    coordinator.vacation_dates["start"] = _ts_to_date(dep)
    coordinator.vacation_dates["end"] = _ts_to_date(ret)


def build_timestamps(coordinator) -> tuple[int, int]:
    """Valide les dates saisies et renvoie (départ 00:00, retour 23:59)."""
    start = coordinator.vacation_dates.get("start")
    end = coordinator.vacation_dates.get("end")
    if start is None or end is None:
        raise ServiceValidationError(
            "Renseignez la date de départ et la date de retour des vacances."
        )
    if end < start:
        raise ServiceValidationError(
            "La date de retour ne peut pas précéder la date de départ."
        )
    dep = _date_to_ts(start, False)
    ret = _date_to_ts(end, True)
    if ret <= time.time():
        raise ServiceValidationError("La date de retour est dans le passé.")
    return dep, ret


async def async_send_vacances(hass, entry, coordinator, dep: int, ret: int) -> None:
    """Envoie départ et retour en un POST (0/0 = annulation) et met à jour l'état."""
    orders = [
        {"cle": "DATE_DEP_VACANCES", "valeur": str(int(dep))},
        {"cle": "DATE_RET_VACANCES", "valeur": str(int(ret))},
    ]
    await async_send_order(hass, entry, coordinator, "zone1", orders)

    values = {
        "MODE_VACANCES": dep != 0 and dep <= time.time() < ret,
        "DATE_DEP_VACANCES": dep,
        "DATE_RET_VACANCES": ret,
    }
    coordinator.data.setdefault("vacances", {}).update(values)
    api = getattr(coordinator, "frisquet_api", None)
    if api is not None:
        api.set_cached_vacances(values)
    coordinator.async_update_listeners()


async def async_cancel_vacances(hass, entry, coordinator) -> None:
    """Annule côté API et vide les inputs de dates."""
    await async_send_vacances(hass, entry, coordinator, 0, 0)
    coordinator.vacation_dates["start"] = None
    coordinator.vacation_dates["end"] = None
    coordinator.async_update_listeners()
