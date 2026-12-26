from .const import DOMAIN, ORDER_API, WS_API
from .frisquetAPI import FrisquetGetInfo
import logging
from zoneinfo import ZoneInfo
import aiohttp  # type: ignore
import asyncio
from datetime import datetime, timedelta
from homeassistant.exceptions import ServiceValidationError
from homeassistant.util import dt as dt_util
from .vacances import (
    async_cancel_vacances,
    async_send_vacances,
    build_timestamps,
)
from .service import async_send_order
from homeassistant.components.climate.const import (
    ClimateEntityFeature,
    HVACMode,
    PRESET_COMFORT,
    PRESET_BOOST
)
from .const import (
    PRESET_MODE,
    HVACMode
)
from homeassistant.core import HomeAssistant, callback
from homeassistant.config_entries import ConfigEntry
from homeassistant.helpers.entity_platform import (
    AddEntitiesCallback,
    async_get_current_platform,

)

from homeassistant.helpers.entity import DeviceInfo
from homeassistant.components.climate import (
    ClimateEntity
)
from homeassistant.helpers.update_coordinator import (
    CoordinatorEntity,
    DataUpdateCoordinator,
)

from homeassistant.helpers.aiohttp_client import async_get_clientsession

from datetime import datetime
import time
from homeassistant.components import persistent_notification
from homeassistant.exceptions import HomeAssistantError
# async_send_order seulement si déjà importé
from .service import async_send_order, get_order_lock

ORDER_CONFIRM_TIMEOUT = 60  # secondes d'attente d'ORDRE_OK

# from .sensor import FrisquetThermometer
_LOGGER = logging.getLogger(__name__)


async def async_timeout():
    pass


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry, async_add_entities: AddEntitiesCallback):
    """Configuration des entités sensor à partir de la configuration
    ConfigEntry passée en argument"""
    _LOGGER.debug("In Climate.py async_setup_entry ")  # %s", entry.entry_id)
    coordinator = hass.data[DOMAIN][entry.entry_id]  # Utilise entry.entry_id

    _LOGGER.debug("In Climate.py asyncsetup entry2")  # %s'", coordinator.data)
    coordinator.data["timezone"] = hass.config.time_zone
    entitylist = []
    entity = FrisquetConnectEntity(
        entry, coordinator, "zone1", coordinator.data["nomInstall"])
    entitylist.append(entity)
    if "zone2" in coordinator.data:
        _LOGGER.debug(
            "In Climate.py asyncsetup entry zone2 found creating a 2nd climate")
        entity2 = FrisquetConnectEntity(
            entry, coordinator, "zone2", coordinator.data["nomInstall"])
        entitylist.append(entity2)
    if "zone3" in coordinator.data:
        _LOGGER.debug(
            "In Climate.py asyncsetup entry zone2 found creating a 3rd climate")
        entity3 = FrisquetConnectEntity(
            entry, coordinator, "zone3", coordinator.data["nomInstall"])
        entitylist.append(entity3)
    async_add_entities(entitylist, update_before_add=False)


async def async_setup_cleanup(hass: HomeAssistant, entry: ConfigEntry, async_add_entities: AddEntitiesCallback):
    _LOGGER.debug("In Climate.py asyncsetup cleanup ")


class FrisquetConnectEntity(ClimateEntity, CoordinatorEntity):
    """La classe de l'entité Frisquet"""

    data: dict = {}
    # data = []
    _hass: HomeAssistant

    def __init__(self, config_entry: ConfigEntry, coordinator: CoordinatorEntity, idx, site) -> None:
        """Initisalisation de notre entité"""
        # _LOGGER.debug("Climate INIT Coordinator : %s", coordinator)
        super().__init__(coordinator)
        self.hass = coordinator.hass

        self.idx = idx
        self.site = site
        self.coordinator = coordinator
        self._entry = config_entry
        # self.sites = config_entry.data["zone1"]["sites"]
        self.tz = coordinator.data["timezone"]
        # _LOGGER.debug("Init Entity='%s'", self.coordinator.data[self.idx] )
        self._attr_unique_id = str(
            self.coordinator.data[self.idx]["identifiant_chaudiere"]) + str(self.coordinator.data[self.idx]["numero"])
        self._attr_supported_features = ClimateEntityFeature.TARGET_TEMPERATURE | ClimateEntityFeature.PRESET_MODE
        self._attr_has_entity_name = False
        site_name = self.coordinator.data["nomInstall"]

        if self.coordinator.data[self.idx]["nom"] == site_name:
            self._attr_name = self.coordinator.data[self.idx]["nom"]
        else:
            self._attr_name = f"{site_name} {self.coordinator.data[self.idx]['nom']}"
        self._attr_native_temperature_unit = "°C"
        self._attr_native_target_temperature_low = 5
        self._attr_native_target_temperature_high = 25
        self._attr_hvac_modes = [HVACMode.HEAT, HVACMode.AUTO, HVACMode.OFF]
        self._attr_preset_modes = self.DefineavAilablePresetmodes(
            self.coordinator.data[self.idx]["boost_disponible"])
        self._attr_translation_key = "frisquet_connect"

        self.IDchaudiere = str(
            self.coordinator.data[self.idx]["identifiant_chaudiere"])
        self.zoneNR: str = self.coordinator.data[self.idx]["numero"]
        self.token = self.coordinator.data[self.idx]["token"]
        self.Devicename = self.coordinator.data[self.idx]["produit"]

        self.Mode = self.coordinator.data[self.idx]["MODE"]
        # 5 Auto, 6 Permanent
        self.Selecteur = self.coordinator.data[self.idx]["SELECTEUR"]
        self.Derogation = self.coordinator.data[self.idx]["DERO"]
        self.TimeLastOrder = time.time()
        self._attr_native_current_temperature = self.coordinator.data[self.idx]["TAMB"] / 10

        self._attr_preset_mode = self.defPreset(
            self.Selecteur, self.Mode, self.coordinator.data[self.idx]["ACTIVITE_BOOST"], self.Derogation)
        # _LOGGER.debug("Init climate  preset: %s",self._attr_preset_mode)

        self._attr_hvac_mode = self.modeFrisquetToHVAC(
            self.Mode, self.Derogation, self._attr_preset_mode, self.coordinator.data[self.idx]["CAMB"] / 10, self.coordinator.data[self.idx]["TAMB"] / 10)
        # _LOGGER.debug("Init climate  hvac_mode: %s",self._attr_hvac_mode)
        self._attr_native_target_temperature = self.defConsigneTemp(
            self._attr_preset_mode, self.coordinator.data[self.idx]["CONS_CONF"] / 10, self.coordinator.data[self.idx]["CONS_RED"] / 10, self.coordinator.data[self.idx]["CONS_HG"] / 10)

    @property
    def extra_state_attributes(self) -> dict:
        attributes = {
            "programmation": self.coordinator.data[self.idx].get("programmation", [])
        }
        hors_gel = getattr(self.coordinator, "frisquet_hors_gel", None)
        if hors_gel is not None and hors_gel.programmation(self.idx) is not None:
            attributes["hors_gel"] = hors_gel.programmation(self.idx)
        return attributes

    @property
    def device_info(self) -> DeviceInfo:
        """Return the device info."""
        return DeviceInfo(
            identifiers={
                # Serial numbers are unique identifiers within a specific domain
                (DOMAIN, self.coordinator.data[self.idx]
                 ["identifiant_chaudiere"])
            },
            name=self._attr_name,  # self.coordinator.data[self.idx]["nom"],
            manufacturer="Frisquet",
            model=self.coordinator.data[self.idx]["produit"],
            serial_number=self.coordinator.data[self.idx]["identifiant_chaudiere"],
        )

    @property
    def icon(self) -> str | None:
        return "mdi:home-thermometer-outline"

    # @property
    # def should_poll(self) -> bool:
    #    """Poll for those entities"""
    #    return True

    @callback
    def _handle_coordinator_update(self) -> None:
        _LOGGER.debug("In _handle_coordinator_update")
        data = self.coordinator.data[self.idx]

        self._attr_native_current_temperature = data["TAMB"] / 10
        self.Derogation = data["DERO"]
        self.token = data["token"]

        self._attr_preset_mode = self.defPreset(
            data["SELECTEUR"],
            data["MODE"],
            data["ACTIVITE_BOOST"],
            data["DERO"],
        )

        self._attr_hvac_mode = self.modeFrisquetToHVAC(
            data["MODE"],
            data["DERO"],
            self._attr_preset_mode,
            data["CAMB"] / 10,
            data["TAMB"] / 10,
        )

        self._attr_native_target_temperature = self.defConsigneTemp(
            self._attr_preset_mode,
            data["CONS_CONF"] / 10,
            data["CONS_RED"] / 10,
            data["CONS_HG"] / 10,
        )

        self.async_write_ha_state()

    async def async_set_hvac_mode(self, hvac_mode):
        """Set new target hvac mode."""
        # _LOGGER.debug("In async_set_hvac_mode request: '%s",hvac_mode)
        # _LOGGER.debug("In async_set_hvac_mode  current mode: '%s",self.hvac_mode)
        if hvac_mode == "auto" and (self._attr_preset_mode == "hors_gel" or self._attr_preset_mode == "reduit_permanent" or self._attr_preset_mode == "confort_permanent"):
            _key = "SELECTEUR_Z" + \
                str(self.coordinator.data[self.idx]["numero"])
            mode = 5
            await self.OrderToFrisquestAPI(_key, mode)
            # self.defPreset(self.data[self.idx]["SELECTEUR"], 5,self.data[self.idx]["ACTIVITE_BOOST"],False )
            self._attr_preset_mode = self.getPresetFromProgramation()
            self._attr_native_target_temperature = self.defConsigneTemp(
                self._attr_preset_mode, self.coordinator.data[self.idx]["CONS_CONF"] / 10, self.coordinator.data[self.idx]["CONS_RED"] / 10, self.coordinator.data[self.idx]["CONS_HG"] / 10)
            self.hvac_mode = "auto"

        elif hvac_mode == "auto" and (int(self.coordinator.data[self.idx]["SELECTEUR"]) != 5 or self.coordinator.data[self.idx]["DERO"] == True):
            _key = "MODE_DERO"
            mode = 0  # 5 #Auto
            await self.OrderToFrisquestAPI(_key, mode)
            self._attr_preset_mode = self.getPresetFromProgramation()
            self._attr_native_target_temperature = self.defConsigneTemp(self.getPresetFromProgramation(
            ), self.coordinator.data[self.idx]["CONS_CONF"] / 10, self.coordinator.data[self.idx]["CONS_RED"] / 10, self.coordinator.data[self.idx]["CONS_HG"] / 10)
            self.hvac_mode = "auto"
        elif hvac_mode == "auto" or self.coordinator.data[self.idx]["SELECTEUR"] + 5:
            self.hvac_mode = "auto"
        else:
            pass
        self.async_write_ha_state()

    async def async_set_temperature(self, **kwargs):
        _LOGGER.debug("In Async Set TEmp: '%s", kwargs["temperature"])
        if self._attr_preset_mode == PRESET_COMFORT or self._attr_preset_mode == "confort_permanent":
            _key = "CONS_CONF_Z"+str(self.coordinator.data[self.idx]["numero"])
            _LOGGER.debug("Key confort : %s", _key)
        elif self._attr_preset_mode == "reduit" or self._attr_preset_mode == "reduit_permanent":
            _key = "CONS_RED_Z"+str(self.coordinator.data[self.idx]["numero"])
        elif self._attr_preset_mode == "hors_gel" or self._attr_preset_mode == "vacances":
            _key = "CONS_HG_Z"+str(self.coordinator.data[self.idx]["numero"])
        else:
            pass

        _temp: int = kwargs["temperature"]*10
        _LOGGER.debug("Key : %s", _key)
        await self.OrderToFrisquestAPI(_key, _temp)
        self._attr_native_target_temperature = kwargs["temperature"]

    async def async_set_preset_mode(self, preset_mode):
        _LOGGER.debug("async_set_preset_mode requested: %s", preset_mode)
        _LOGGER.debug("async_set_preset_mode current %s",
                      self._attr_preset_mode)

        # --- Activation du mode vacances (validation des dates incluse) ---
        if preset_mode == "vacances":
            await self._async_activate_vacances()
            return

        # --- Sortie du mode vacances (en cours ou programmé) ---
        vac = self.coordinator.data.get("vacances") or {}
        if vac.get("MODE_VACANCES") is True or vac.get("DATE_DEP_VACANCES"):
            await self._async_cancel_vacances()

        _key = None
        mode = None

        if self.coordinator.data[self.idx]["SELECTEUR"] != 5:  # on repasse en auto
            _auto_key = "SELECTEUR_Z" + \
                str(self.coordinator.data[self.idx]["numero"])
            await self.OrderToFrisquestAPI(_auto_key, 5)

        # on desactive le boost
        if self.coordinator.data[self.idx]["ACTIVITE_BOOST"] == True and preset_mode != 'boost':
            _boost_key = "ACTIVITE_BOOST_Z" + \
                str(self.coordinator.data[self.idx]["numero"])
            await self.OrderToFrisquestAPI(_boost_key, 0)

        numero = str(self.coordinator.data[self.idx]["numero"])

        if preset_mode == 'reduit_permanent':
            mode = 7
            _key = "SELECTEUR_Z" + numero
            self._attr_native_target_temperature = self.coordinator.data[self.idx]["CONS_RED"] / 10

        elif preset_mode == 'confort_permanent':
            mode = 6
            _key = "SELECTEUR_Z" + numero
            self._attr_native_target_temperature = self.coordinator.data[self.idx]["CONS_CONF"] / 10

        elif preset_mode == 'reduit':
            mode = 7
            _key = "MODE_DERO"
            self._attr_native_target_temperature = self.coordinator.data[self.idx]["CONS_RED"] / 10

        elif preset_mode == 'comfort':
            mode = 6
            _key = "MODE_DERO"
            self._attr_native_target_temperature = self.coordinator.data[self.idx]["CONS_CONF"] / 10

        elif preset_mode == 'hors_gel':
            mode = 8
            _key = "SELECTEUR_Z" + numero
            self._attr_native_target_temperature = self.coordinator.data[self.idx]["CONS_HG"] / 10

        elif preset_mode == 'boost':
            mode = 1
            _key = "ACTIVITE_BOOST_Z" + numero
            self._attr_native_target_temperature = self.coordinator.data[self.idx]["CONS_CONF"] / 10

        if _key is None:
            _LOGGER.warning("Preset non géré : %s", preset_mode)
            return

        if _key == "MODE_DERO" or preset_mode in ('confort_permanent', 'hors_gel'):
            self.hvac_mode = self.modeFrisquetToHVAC(
                0, True, preset_mode,
                self.coordinator.data[self.idx]["CAMB"] / 10,
                self._attr_native_target_temperature)
        else:
            self.hvac_mode = self.modeFrisquetToHVAC(
                0, self.coordinator.data[self.idx]["DERO"], preset_mode,
                self.coordinator.data[self.idx]["CAMB"] / 10,
                self._attr_native_target_temperature)

        self._attr_preset_mode = preset_mode
        self.async_write_ha_state()
        await self.OrderToFrisquestAPI(_key, mode)

    def _validate_vacances_dates(self):
        """Vérifie que départ et retour existent et que le retour est dans le futur."""
        dates = getattr(self.coordinator, "vacation_dates", {})
        start, end = dates.get("start"), dates.get("end")
        now = dt_util.now()
        if start is None or end is None:
            raise ServiceValidationError(
                "Renseignez la date de départ et la date de retour avant d'activer le mode vacances."
            )
        if end <= now:
            raise ServiceValidationError(
                "La date de retour est dans le passé.")
        if end <= start:
            raise ServiceValidationError(
                "La date de retour doit être postérieure au départ.")
        return start, end

    async def _async_send_vacances(self, dep: int, ret: int) -> None:
        """Envoie départ et retour en un seul POST (0/0 = annulation)."""
        orders = [
            {"cle": "DATE_DEP_VACANCES", "valeur": str(int(dep))},
            {"cle": "DATE_RET_VACANCES", "valeur": str(int(ret))},
        ]
        await async_send_order(
            self.hass, self._entry, self.coordinator, self.idx, orders
        )
        now_ts = time.time()
        values = {
            "MODE_VACANCES": dep != 0 and dep <= now_ts < ret,
            "DATE_DEP_VACANCES": dep,
            "DATE_RET_VACANCES": ret,
        }

        self.coordinator.data.setdefault("vacances", {}).update(values)
        api = getattr(self.coordinator, "frisquet_api", None)
        if api is not None:
            api.set_cached_vacances(values)
        self.coordinator.async_update_listeners()

    async def _async_activate_vacances(self) -> None:
        dep, ret = build_timestamps(self.coordinator)
        await async_send_vacances(
            self.hass, self._entry, self.coordinator, dep, ret
        )
        self._handle_coordinator_update()

    async def _async_cancel_vacances(self) -> None:
        await async_cancel_vacances(self.hass, self._entry, self.coordinator)

    def DefineavAilablePresetmodes(self, boost: bool):
        _LOGGER.debug("defineaavailPresetMode")
        if boost == True:
            return [PRESET_COMFORT, PRESET_MODE.PRESET_REDUIT, PRESET_BOOST, PRESET_MODE.PRESET_HG, PRESET_MODE.PRESET_REDUITP, PRESET_MODE.PRESET_COMFORTP, PRESET_MODE.PRESET_VAC]
        else:
            return [PRESET_COMFORT, PRESET_MODE.PRESET_REDUIT, PRESET_MODE.PRESET_HG, PRESET_MODE.PRESET_REDUITP, PRESET_MODE.PRESET_COMFORTP, PRESET_MODE.PRESET_VAC]

    def _vacances_actives(self) -> bool:
        """Vacances en cours : drapeau API ou dates (départ <= maintenant < retour)."""
        vac = self.coordinator.data.get("vacances") or {}
        if vac.get("MODE_VACANCES") is True:
            return True
        dep = vac.get("DATE_DEP_VACANCES") or 0
        ret = vac.get("DATE_RET_VACANCES") or 0
        try:
            return 0 < int(dep) <= time.time() < int(ret)
        except (TypeError, ValueError):
            return False

    def defPreset(self, selecteur, mode, BOOST, Dero):
        _LOGGER.debug("defPreset selecteur: %s mode: %s BOOST: %s Dero: %s",
                      selecteur, mode, BOOST, Dero)
        # if BOOST == True:
        #    return  PRESET_BOOST
        if self._vacances_actives():
            return "vacances"
        if Dero == True:
            if selecteur == 5 and mode == 7:
                return "reduit"
            if selecteur == 5 and mode == 6:
                return PRESET_COMFORT
        elif selecteur == 5:
            return self.getPresetFromProgramation()
        elif selecteur == 6:
            if mode == 6:
                return "confort_permanent"
            else:
                return PRESET_COMFORT
        elif selecteur == 7:
            if mode == 7:
                return "reduit_permanent"
            else:
                return "reduit"
        elif selecteur == 8:
            return "hors_gel"
        else:
            return PRESET_COMFORT

    def defConsigneTemp(self, preset_mode, CONS_CONF, CONS_RED, CONS_HG):
        _LOGGER.debug("In DefconsigneTemp %s", preset_mode)

        if preset_mode == "comfort" or preset_mode == "confort_permanent":
            _LOGGER.debug("In DefconsigneTemp comfort is true: %s", CONS_CONF)
            return CONS_CONF
        elif preset_mode == "reduit" or preset_mode == "reduit_permanent":
            return CONS_RED
        elif preset_mode == "hors_gel" or preset_mode == "vacances":
            return CONS_HG

    def modeFrisquetToHVAC(self, mode: int, derog: bool, preset_mode, CAMB, TAMB):
        _LOGGER.debug("modeFrisquetToHVAC : derog %s & preset %s",
                      derog, preset_mode)
        if derog == True or preset_mode == 'Boost':
            if CAMB > TAMB:
                return HVACMode.HEAT
            else:
                return HVACMode.OFF
        elif derog == False and preset_mode != "hors_gel" and preset_mode != "confort_permanent" and preset_mode != "reduit_permanent":
            return HVACMode.AUTO

        elif CAMB > TAMB:
            return HVACMode.HEAT
        else:
            return HVACMode.OFF

    def getPresetFromProgramation(self):

        desired_timezone = ZoneInfo(self.tz)
        maintenant = datetime.now(desired_timezone)

        jour: int = maintenant.weekday() + 1
        if jour == 7:
            jour = 0
        minuit = maintenant.replace(hour=0, minute=0, second=0, microsecond=0)
        difference = maintenant - minuit
        nombre_demi_heures = int(difference.total_seconds() / 1800)
        # if len(self.data)== 0 :
        #    self.data = self.coordinator.data
        programation = self.coordinator.data[self.idx]["programmation"]
        for element in programation:
            if element["jour"] == int(jour):
                if element["plages"][nombre_demi_heures] == 1:
                    return PRESET_COMFORT
                else:
                    return "reduit"
            else:
                pass

    async def websocket_confirmation(self, timeout: int = ORDER_CONFIRM_TIMEOUT) -> bool:
        session = async_get_clientsession(self.hass)
        uri = f"{WS_API}?token={self.token}&identifiant_chaudiere={self.IDchaudiere}"
        _LOGGER.debug("In websocket_confirmation with url %s", uri)
        try:
            async with asyncio.timeout(timeout):
                async with session.ws_connect(uri) as ws:
                    await ws.send_json({"type": "ORDRE_EN_ATTENTE"})
                    async for msg in ws:
                        if msg.type == aiohttp.WSMsgType.TEXT:
                            try:
                                data = msg.json()
                            except Exception:
                                _LOGGER.debug(
                                    "WebSocket non JSON : %s", msg.data)
                                continue
                            msg_type = data.get("type") if isinstance(
                                data, dict) else None
                            if msg_type == "ORDRE_OK":
                                _LOGGER.debug("ORDRE_OK reçu")
                                return True
                            if msg_type == "ORDRE_EN_ATTENTE":
                                _LOGGER.debug("ORDRE_EN_ATTENTE")
                                continue
                        elif msg.type in (aiohttp.WSMsgType.CLOSED, aiohttp.WSMsgType.ERROR):
                            _LOGGER.warning(
                                "WebSocket Frisquet fermé avant ORDRE_OK")
                            return False
        except TimeoutError:
            _LOGGER.warning("Pas d'ORDRE_OK de Frisquet après %s s", timeout)
        except Exception as e:
            _LOGGER.warning("Erreur WebSocket Frisquet : %s", e)
        return False

    def _reflect_order(self, key: str, valeur: int) -> None:
        """Reporte un ordre accepté dans les données du coordinator.

        Sans cela, SELECTEUR / DERO / consignes restent à leur ancienne
        valeur jusqu'à la prochaine lecture de l'API (cache de 15 min) :
        l'entité climate et les entités number affichaient l'ancienne
        consigne après un changement, et les plages Hors gel
        (hors_gel.py) se seraient fiées à un mode périmé.
        """
        data = self.coordinator.data.get(self.idx)
        if data is None:
            return
        valeurs = {}
        if key.startswith("SELECTEUR_Z"):
            valeurs = {"SELECTEUR": valeur, "DERO": False}
            if valeur in (6, 7, 8):
                valeurs["MODE"] = valeur
        elif key == "MODE_DERO":
            valeurs = {"DERO": valeur != 0}
            if valeur != 0:
                valeurs["MODE"] = valeur
        elif key.startswith(("CONS_CONF_Z", "CONS_RED_Z", "CONS_HG_Z")):
            valeurs = {key.rsplit("_Z", 1)[0]: valeur}
        elif key.startswith("ACTIVITE_BOOST_Z"):
            valeurs = {"ACTIVITE_BOOST": valeur == 1}
        elif key == "DATE_DEP_VACANCES":
            self.coordinator.data.setdefault("vacances", {})["MODE_VACANCES"] = (
                valeur != 0 and valeur <= time.time()
            )
            return
        if not valeurs:
            return
        api = getattr(self.coordinator, "frisquet_api", None)
        for cle, value in valeurs.items():
            data[cle] = value
            if api is not None:
                api.set_cached_value(self.idx, cle, value)
        self.coordinator.async_update_listeners()

    async def OrderToFrisquestAPI(self, key, valeur):
        if key == "MODE_ECS":
            idx = "zone1"
        else:
            idx = self.idx

        lock = get_order_lock(self.coordinator)
        await lock.acquire()  # attend la confirmation de l'ordre précédent
        transferred = False
        try:
            session = async_get_clientsession(self.hass)
            url = f"{ORDER_API}{self.IDchaudiere}?token={self.token}"
            payload = [{"cle": key, "valeur": str(int(valeur))}]
            headers = {
                "Accept-Language": "FR",
                "Android-Version": "2.8.4",
                "Content-Type": "application/json; charset=UTF-8",
                "User-Agent": "okhttp/4.12.0",
            }
            _LOGGER.debug("OrderToFrisquestAPI %s", payload)
            async with session.post(url, headers=headers, json=payload) as resp:
                status = resp.status
                body = await resp.text()
            _LOGGER.debug("OrderToFrisquestAPI resp %s %s", status, body)

            if status not in (200, 201):
                _LOGGER.warning(
                    "Ordre %s=%s refusé par Frisquet (HTTP %s) : %s",
                    key, valeur, status, body,
                )
                await FrisquetConnectEntity._resync_after_failure(self)
                raise HomeAssistantError(
                    f"Ordre {key} refusé par l'API Frisquet (HTTP {status})"
                )

            self.TimeLastOrder = time.time()
            if isinstance(self, FrisquetConnectEntity):
                self._reflect_order(key, int(valeur))

            # la tâche de fond libère le verrou une fois ORDRE_OK reçu ou le délai écoulé
            self.hass.async_create_task(
                FrisquetConnectEntity._confirm_and_release(
                    self, key, valeur, lock)
            )
            transferred = True
        finally:
            if not transferred:
                lock.release()

    async def _confirm_and_release(self, key, valeur, lock):
        try:
            if await FrisquetConnectEntity.websocket_confirmation(self):
                return
            msg = (
                f"L'ordre {key}={valeur} n'a pas été confirmé par la chaudière "
                f"(pas d'ORDRE_OK sous {ORDER_CONFIRM_TIMEOUT} s). "
                "L'état affiché va être resynchronisé avec Frisquet."
            )
            _LOGGER.warning(msg)
            persistent_notification.async_create(
                self.hass, msg, title="Frisquet Connect",
                notification_id=f"frisquet_order_{key}",
            )
            await FrisquetConnectEntity._resync_after_failure(self)
        finally:
            lock.release()

    async def _resync_after_failure(self):
        """Invalide le cache de 15 min et relit l'état réel de la chaudière."""
        api = getattr(self.coordinator, "frisquet_api", None)
        if api is not None:
            api.data.pop("Lastcall", None)
        await self.coordinator.async_request_refresh()
