[![HACS Custom][hacs_shield]][hacs]
[![GitHub release](https://img.shields.io/github/release/TheGui01/Frisquet-connect-for-home-assistant?include_prereleases=&sort=semver&color=blue)](https://github.com/TheGui01/Frisquet-connect-for-home-assistant/releases/)



[hacs_shield]: https://img.shields.io/static/v1.svg?label=HACS&message=Custom&style=popout&color=orange&labelColor=41bdf5&logo=HomeAssistantCommunityStore&logoColor=white
[hacs]: https://hacs.xyz/docs/faq/custom_repositories
[releases_shield]:https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2TheGui01%2FFrisquet-connect-for-home-assistant%2Fmain%2Fcustom_components%2Ffrisquet_connect%2Fmanifest.json&query=%24.version&label=relea


# Frisquet Connect For Home Assistant

![Screenshot](FrisquetDeviceSample.png)
![Screenshot](FrisquetDeviceSample2.png)
![Screenshot](Boiler.png)

## Installation

### Marketplace (Ex HACS)

Frisquet connect is available in Marketplace (Ex HACS).

[![Open your Home Assistant instance and open a repository inside the Home Assistant Community Store.](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/hacs_repository/?owner=thegui01&repository=Frisquet-connect-for-home-assistant)

_or_

1. Go to Settings -> Marketplace
2. Search for "Frisquet"
3. Click the download button. ⬇️

### local install

1- Copy the folder frisquet_connect into your custom_components folder<br>
2- Restart HA and add the integration Frisquet connect from Device -> Add integration<br>
3- Enter your Username and Password<br>


## Features : Frisquet vs HA logic

- Supports Zone 1 & Zone 2, Water heater, provides temperature sensors associated and external temperature the sensor if available.
- HVAC Modes :
    - Auto means there are no derogation. It's following Cycles Réduit & Confort that are programmed. As soon as you have a derogation or a permanent state, you are either on HVAC mode Chauffe or OFF.<br>
    - Chauffe is activated if current temperature is lower than the temprature of the derogation you have set. You should see the state chauffe is not everytime immediate as we don't take in account the temperature of the mode, but another temperature adjusted in function of mode set directly on the boiler.<br>
    - Off is set if you are in a derogated mode and current temperature is higer than the temprature of the derogation you have set<br>

The swtich to Auto will cancel any derogation.<br>
Switch to OFF or Chauffe has no effect.<br>

- Preset Modes :
    - Réduit & Confort : Combinated with HVAC Mode Auto means you are in Auto and the preset decribes in which mode you are currently setup. Any switch between Réduit and Confort will activate a derogation mode : HVAC Mode will switch in Chauffe. This derogation will be kept until the next cycle.

    - Réduit Permanent, Confort Permanent, Hors Gel : If chosen, HVAC Mode = Chauffe or Off. Switch back HVAC mode to Auto to stop the "Permanent" mode

    - Boost Mode available

- Setpoints (Confort, Réduit, Hors gel) :<br>
Each zone has 3 number entities ("Consigne Zone 1 Confort", "Consigne Zone 1 Réduit", "Consigne Zone 1 Hors gel") to set the temperature of each mode, whatever the current mode is (5 to 30 °C, 0.5 °C step). The thermostat entity only changes the setpoint of the active mode.<br>
The boiler applies the new setpoint at its next sync with the Frisquet cloud (usually a few minutes).

- Hors gel periods in the schedule :<br>
The Frisquet schedule only knows Confort and Réduit; Hors gel is a mode. The schedule card has a third brush, "Hors gel", for 30-min slots kept by Home Assistant (service `frisquet_connect.set_hors_gel`, attribute `hors_gel` of the climate entity). At the start of a Hors gel period the zone switches to Hors gel, at the end it goes back to Auto. Only these two moments send an order: a mode chosen by hand during the period is kept, and a Hors gel set by hand is never cancelled. In the boiler schedule these slots stay in Réduit, which is the fallback if Home Assistant is stopped.

- Consumption :<br>
There are 2 sensors that retrieve total consumption (not on monthly basis).<br>
You can add them into your energy dashboard to gas consumption. Value will appear 1 day you add them into it :<br>
As Frisquet updates value only once per day, each sensor will be updated over the night.<br>
Please consider that values you will get will have 1 day offset : HA will record data at a D day whereas it is D-1 value.<br>
If you want more accurate values and you have a Gazpar Gas meter (France), I recommend you to see those 2 videos below :<br>
https://youtu.be/YMdMFE2ysZE?si=W_hLeRye67dGsnlm  &  https://youtu.be/mjTrnnkuIUk?si=RKshhFiMmjamkC3i This setup allows to have accurate data that will be recorded for every 30 minutes in your energy dashboard. You can also track instant consumption with a derivative sensor.

## Vacation mode

Vacation mode puts the boiler in frost protection (Hors gel setpoint) between a departure date and a return date. It is driven by two date inputs and two buttons, all attached to the boiler device in Home Assistant.

### Entities

| Entity | Type | Role |
|---|---|---|
| `Vacances 1 - départ` | Date | First day of the vacation |
| `Vacances 2 - retour` | Date | Last day of the vacation |
| `Vacances 3 - envoyer les dates` | Button | Sends both dates to Frisquet |
| `Vacances 4 - annuler` | Button | Cancels the vacation and clears both dates |

Entity names are prefixed with your installation name (for example `Maison Vacances 1 - départ`).

You only pick dates, not times:
- The departure is sent as **00:00** on the departure date.
- The return is sent as **23:59** on the return date.
- Times use the time zone configured in Home Assistant.

### How to use it

1. Set the **départ** and **retour** dates.
2. Do one of the following:
   - Press **envoyer les dates** to send the dates without touching the heating mode.
   - Or choose the **Vacances** preset on a climate entity: it sends the dates currently entered and activates the mode.
3. To stop, press **annuler**, or choose any other preset. Both send a cancellation to Frisquet and clear the two date inputs.

### Rules checked before sending

- Both dates must be filled in.
- The return date cannot be before the departure date.
- The return date cannot be in the past.
- A departure date in the past is allowed: the vacation then starts immediately.

If a rule is not respected, Home Assistant shows an error and nothing is sent to the boiler.

### Behaviour

- Vacation mode applies to the whole boiler, not to a single zone. Activating it from one zone activates it for all zones.
- While it is active, the climate entities show the **Vacances** preset and their target temperature is the Hors gel setpoint.
- If the departure date is in the future, the dates are stored by Frisquet and the preset switches to **Vacances** from the departure date.
- The date inputs are synchronised with Frisquet: they show the dates stored by the boiler at startup and after each refresh. Changing the dates in the official Frisquet app therefore appears in Home Assistant at the next refresh (up to 15 minutes, or immediately after the `frisquet_connect.reload` action).
- Dates you have typed but not yet sent are kept until the API reports different dates. They are lost if Home Assistant restarts.

## Order reliability

Orders sent to the boiler (preset, setpoint, hot water, vacation, schedule) are sent one at a time. A new order waits until the previous one is confirmed by the boiler (`ORDRE_OK` on the Frisquet WebSocket).

- If Frisquet refuses an order (HTTP status other than 200/201), a warning is logged and an error is shown.
- If the boiler does not confirm within 60 seconds, a warning is logged, a persistent notification appears, and the entities are refreshed from the real boiler state.

A command that changes several things at once (for example a preset change that also switches back to Auto) can therefore take a few seconds to complete.

## Lovelace cards

The integration ships two cards. They are installed with the integration: no extra repository and no manual resource are needed. The JavaScript resource `/frisquet_connect/frisquet-schedule-card.js` is registered automatically when Home Assistant starts.

> If you installed the old standalone `frisquet-schedule-card` repository, remove it (Marketplace download, custom repository, and the old resource in Settings > Dashboards > Resources), then restart Home Assistant and reload your browser with Ctrl+F5. Keep the resource provided by the integration.

### frisquet-schedule-card


Shows the weekly schedule of a zone (Confort / Réduit, plus Hors gel slots) and lets you edit the 30-minute slots directly from the dashboard. Edits are sent to Frisquet through the `frisquet_connect.set_programmation` action; Hors gel slots are kept by Home Assistant (`frisquet_connect.set_hors_gel`).

![Screenshot](ScheduleCards.png)

```yaml
type: custom:frisquet-schedule-card
entity: climate.maison_zone_1
```

### frisquet-day-card

Shows a zone for the current day: current temperature and mode, the day's Confort / Réduit ranges, the setpoints, and optionally the outside temperature and the water heater.
![Screenshot](DayCard.png)

```yaml
type: custom:frisquet-day-card
entity: climate.maison_zone_1
comfort_temp: maison_consigne_zone_1_confort
reduced_temp: maison_consigne_zone_1_reduit
frost_temp: maison_consigne_zone_1_hors_gel
```

| Option | Description |
|---|---|
| `entity` | The zone's climate entity (required) |
| `comfort_temp` | Confort setpoint number entity |
| `reduced_temp` | Réduit setpoint number entity |
| `frost_temp` | Hors gel setpoint number entity |

### Visual editor and display options

Both cards can be configured from the dashboard editor (add a card, search for "Frisquet"). The editor lets you:
- show or hide each part of the card;
- display the outside temperature sensor;
- display the water heater and its mode icons;
- change the colours;
- adjust the size of the card with the scaler.

Open the YAML view of the card in the editor to see the exact option names produced by these settings.