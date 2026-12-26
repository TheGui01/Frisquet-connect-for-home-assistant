"""Boutons : envoyer les dates de vacances / annuler les vacances."""
from __future__ import annotations

from homeassistant.components.button import ButtonEntity
from homeassistant.helpers.entity import DeviceInfo
from homeassistant.helpers.update_coordinator import CoordinatorEntity

from .const import DOMAIN
from .vacances import async_cancel_vacances, async_send_vacances, build_timestamps


async def async_setup_entry(hass, entry, async_add_entities):
    coordinator = hass.data[DOMAIN][entry.entry_id]
    async_add_entities(
        [
            FrisquetVacationButton(
                coordinator, entry, "apply", "Vacances - Bouton envoyer les dates", "mdi:calendar-check"),
            FrisquetVacationButton(
                coordinator, entry, "cancel", "Vacances - Bouton annuler", "mdi:calendar-remove"),
        ]
    )


class FrisquetVacationButton(CoordinatorEntity, ButtonEntity):
    _attr_has_entity_name = False

    def __init__(self, coordinator, entry, action: str, name: str, icon: str) -> None:
        super().__init__(coordinator)
        self._entry = entry
        self._action = action
        self._boiler_id = coordinator.data["zone1"]["identifiant_chaudiere"]
        self._attr_name = f"{coordinator.data['nomInstall']} {name}"
        self._attr_unique_id = f"{self._boiler_id}_vacances_btn_{action}"
        self._attr_icon = icon

    @property
    def device_info(self) -> DeviceInfo:
        return DeviceInfo(identifiers={(DOMAIN, self._boiler_id)})

    async def async_press(self) -> None:
        if self._action == "apply":
            dep, ret = build_timestamps(self.coordinator)
            await async_send_vacances(self.hass, self._entry, self.coordinator, dep, ret)
        else:
            await async_cancel_vacances(self.hass, self._entry, self.coordinator)
