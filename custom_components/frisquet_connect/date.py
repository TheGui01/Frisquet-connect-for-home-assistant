"""Entités date de départ / retour des vacances."""
from __future__ import annotations

from datetime import date

from homeassistant.components.date import DateEntity
from homeassistant.helpers.entity import DeviceInfo
from homeassistant.helpers.update_coordinator import CoordinatorEntity

from .const import DOMAIN
from .vacances import sync_from_api


async def async_setup_entry(hass, entry, async_add_entities):
    coordinator = hass.data[DOMAIN][entry.entry_id]
    async_add_entities(
        [
            FrisquetVacationDate(coordinator, "start",
                                 "Vacances - date départ"),
            FrisquetVacationDate(coordinator, "end", "Vacances - date retour"),
        ]
    )


class FrisquetVacationDate(CoordinatorEntity, DateEntity):
    _attr_has_entity_name = False
    _attr_icon = "mdi:calendar"

    def __init__(self, coordinator, key: str, name: str) -> None:
        super().__init__(coordinator)
        self._key = key
        zone = coordinator.data["zone1"]
        self._boiler_id = zone["identifiant_chaudiere"]
        self._attr_name = f"{coordinator.data['nomInstall']} {name}"
        self._attr_unique_id = f"{self._boiler_id}_vacances_{key}"

    @property
    def device_info(self) -> DeviceInfo:
        return DeviceInfo(identifiers={(DOMAIN, self._boiler_id)})

    @property
    def native_value(self) -> date | None:
        return self.coordinator.vacation_dates.get(self._key)

    async def async_added_to_hass(self) -> None:
        await super().async_added_to_hass()
        sync_from_api(self.coordinator)
        self.async_write_ha_state()

    def _handle_coordinator_update(self) -> None:
        sync_from_api(self.coordinator)
        super()._handle_coordinator_update()

    async def async_set_value(self, value: date) -> None:
        self.coordinator.vacation_dates[self._key] = value
        self.coordinator.async_update_listeners()
