/**
 * Frisquet Day Card — programmation d'un jour en vue circulaire 24h.
 *
 * Lecture : attribut `programmation` de l'entité climate
 * (liste de {jour, plages}, jour 0 = dimanche ... 6 = samedi,
 * 48 créneaux de 30 min, 1 = Confort) et attribut optionnel `hors_gel`
 * (même format, 1 = Hors gel).
 *
 * Centre de l'anneau : une maison contenant la température actuelle
 * (attribut current_temperature) et l'icône du préréglage (preset_mode).
 * Un clic sur la maison ouvre le more-info du climate. La température
 * extérieure (sensor) est affichée sous la maison et ouvre son more-info.
 *
 * Les tuiles Confort / Réduit / Hors gel ouvrent le more-info de l'entité
 * de consigne associée. Le chauffe-eau (water_heater) est affiché entre
 * l'anneau et la légende s'il est configuré.
 *
 * Édition de la programmation : « Modifier » -> pinceau (Confort, Réduit,
 * Hors gel), clic / glissement sur l'anneau, « Enregistrer ».
 *
 * Configuration (aussi modifiable via l'éditeur visuel) :
 *   entity: climate.xxx                 (obligatoire)
 *   title / zone
 *   comfort_temp / reduced_temp / frost_temp
 *       (nombre, entity_id avec ou sans domaine, ou nom d'attribut)
 *   outdoor_temp: sensor.xxx            (température extérieure)
 *   water_heater: water_heater.xxx
 *   show_days / show_setpoints / show_legend / show_water_heater
 *       (true par défaut ; false pour masquer)
 *   preset_icons: { "Nom du préréglage": "mdi:icone" }
 *   service: frisquet_connect.set_programmation
 *   confort_color / reduit_color / hors_gel_color
 */

const DEFAULT_CONFORT_COLOR = "#ff5252";
const DEFAULT_REDUIT_COLOR = "#42a5f5";
const DEFAULT_HORS_GEL_COLOR = "#90a4ae";

// Valeur d'un créneau : 0 = Réduit, 1 = Confort, 2 = Hors gel.
const STATES = {
    0: { name: "Réduit", cls: "reduit" },
    1: { name: "Confort", cls: "confort" },
    2: { name: "Hors gel", cls: "horsgel" },
};

const TAB_LABELS = ["L", "M", "M", "J", "V", "S", "D"];
const DAY_NAMES = ["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"];

// Index d'affichage (0 = lundi) -> jour Frisquet (0 = dimanche)
const toFrisquetDay = (displayDay) => (displayDay + 1) % 7;
// Jour courant en index d'affichage (0 = lundi)
const todayIndex = () => (new Date().getDay() + 6) % 7;

const slotValue = (value) => {
    const n = Number(value);
    return n === 1 || n === 2 ? n : 0;
};

const toStr = (min) => {
    const m = ((min % 1440) + 1440) % 1440;
    return `${String(Math.floor(m / 60)).padStart(2, "0")}h${String(m % 60).padStart(2, "0")}`;
};

function safeColor(value, fallback) {
    if (typeof value !== "string" || value.trim() === "") return fallback;
    try {
        return CSS.supports("color", value.trim()) ? value.trim() : fallback;
    } catch (_) {
        return fallback;
    }
}

function createElement(tag, className, text) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined && text !== null) el.textContent = String(text);
    return el;
}

const slugify = (value) =>
    String(value ?? "")
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9]+/g, "_")
        .replace(/^_+|_+$/g, "");

const CARD_STYLES = `
  :host {
    --frisquet-confort-color: ${DEFAULT_CONFORT_COLOR};
    --frisquet-reduit-color: ${DEFAULT_REDUIT_COLOR};
    --frisquet-horsgel-color: ${DEFAULT_HORS_GEL_COLOR};
  }

  ha-card {
    background: transparent;
    box-shadow: none;
    border: none;
    padding: 16px;
    color: var(--primary-text-color);
  }

  .title {
    text-align: center;
    font-size: 1.1em;
    font-weight: 600;
    margin-bottom: 12px;
  }

  .warn {
    color: var(--error-color, red);
    padding: 12px;
    overflow-wrap: anywhere;
  }

  .days {
    display: grid;
    grid-template-columns: repeat(7, 1fr);
    gap: 6px;
  }

  .day {
    border: none;
    border-radius: 8px;
    padding: 10px 0;
    font-size: 1.05em;
    background: rgba(127, 127, 127, 0.15);
    color: var(--primary-text-color);
    cursor: pointer;
    position: relative;
  }

  .day.active {
    background: rgba(127, 127, 127, 0.5);
    font-weight: 700;
  }

  .day.today::after {
    content: "";
    position: absolute;
    left: 50%;
    bottom: 3px;
    width: 5px;
    height: 5px;
    margin-left: -2.5px;
    border-radius: 50%;
    background: var(--accent-color, orange);
  }

  .modes {
    display: flex;
    justify-content: space-around;
    margin: 16px 4px 8px;
  }

  .mode {
    text-align: center;
    font-weight: 600;
    font-size: 0.9em;
  }

  .mode.clickable { cursor: pointer; }
  .mode.clickable:active .tile { filter: brightness(0.9); }

  .tile {
    width: 88px;
    padding: 10px 0;
    border-radius: 16px;
    color: #fff;
    font-size: 1.05em;
  }

  .tile ha-icon {
    --mdc-icon-size: 32px;
    display: block;
    margin: 0 auto 4px;
  }

  .mode.confort .tile { background: var(--frisquet-confort-color); }
  .mode.reduit .tile { background: var(--frisquet-reduit-color); }
  .mode.horsgel .tile { background: var(--frisquet-horsgel-color); }
  .mode.confort .name { color: var(--frisquet-confort-color); }
  .mode.reduit .name { color: var(--frisquet-reduit-color); }
  .mode.horsgel .name { color: var(--frisquet-horsgel-color); }
  .name { margin-top: 6px; }

  .daytitle {
    text-align: center;
    font-weight: 600;
    margin: 8px 0 4px;
  }

  .donutwrap {
    position: relative;
    width: 100%;
    max-width: 400px;
    margin: 0 auto;
  }

  .donut {
    width: 100%;
    display: block;
  }

  .donut.editable {
    cursor: crosshair;
    touch-action: none;
    user-select: none;
    -webkit-user-select: none;
  }

  /* Centre : la zone elle-même laisse passer les clics (peinture de l'anneau),
     seuls la maison et la température extérieure sont cliquables. */
  .center {
    position: absolute;
    left: 50%;
    top: 50%;
    transform: translate(-50%, -50%);
    width: 38%;
    aspect-ratio: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 2px;
    pointer-events: none;
  }



  .house-bg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
  }

  .house {
    position: relative;
    width: 78%;
    aspect-ratio: 1;
    cursor: pointer;
    pointer-events: auto;
  }

  .house-bg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
  }

  .house-content {
    position: absolute;
    left: 14%;
    width: 72%;
    top: 46%;
    height: 48%;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 2px;
  }

  .house .temp {
    font-size: 1.15em;
    font-weight: 600;
    white-space: nowrap;
    line-height: 1.1;
  }

  .house ha-icon {
    --mdc-icon-size: 22px;
    display: flex;
  }


  .outdoor {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    font-size: 0.85em;
    color: var(--secondary-text-color);
    white-space: nowrap;
    cursor: pointer;
    pointer-events: auto;
  }

  .outdoor ha-icon {
    --mdc-icon-size: 16px;
    display: flex;
  }

  .lbl { font-size: 12px; fill: var(--primary-text-color); }
  .zero { font-size: 12px; fill: var(--secondary-text-color); }

  .waterrow {
    display: flex;
    justify-content: flex-start;
    margin: 4px 0 8px;
  }

  .water {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    flex: none;
    padding: 6px 14px;
    border: 1px solid var(--divider-color, #ccc);
    border-radius: 22px;
    cursor: pointer;
  }

  .water:active { background: rgba(127, 127, 127, 0.15); }
  .water.missing { opacity: 0.4; cursor: default; }

  .water ha-icon {
    --mdc-icon-size: 34px;
    display: flex;
  }

  .water ha-state-icon {
    --mdc-icon-size: 20px;
    display: flex;
  }

  .legend {
    display: flex;
    justify-content: center;
    gap: 16px;
    margin-top: 4px;
    font-size: 0.85em;
  }

  .dot {
    display: inline-block;
    width: 10px;
    height: 10px;
    border-radius: 50%;
    margin-right: 5px;
    vertical-align: middle;
  }

  .dot.confort { background: var(--frisquet-confort-color); }
  .dot.reduit { background: var(--frisquet-reduit-color); }
  .dot.horsgel { background: var(--frisquet-horsgel-color); }

  .brushes {
    display: flex;
    gap: 6px;
    flex-wrap: wrap;
  }

  .btn.brush.active {
    border-color: var(--primary-color, #03a9f4);
    box-shadow: inset 0 0 0 1px var(--primary-color, #03a9f4);
    font-weight: 600;
  }

  .actions {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-top: 14px;
    flex-wrap: wrap;
  }

  .btn {
    border: 1px solid var(--divider-color, #ccc);
    border-radius: 18px;
    background: transparent;
    color: var(--primary-text-color);
    padding: 6px 18px;
    font-size: 0.9em;
    cursor: pointer;
  }

  .btn:hover:not(:disabled) { filter: brightness(0.9); }
  .btn:disabled { opacity: 0.5; cursor: default; }

  .hint {
    font-size: 0.75em;
    color: var(--secondary-text-color);
  }

  .status { font-size: 0.85em; overflow-wrap: anywhere; }
  .status.err { color: var(--error-color, red); }
`;

class FrisquetDayCard extends HTMLElement {
    // ------------------------------------------------------------- éditeur

    static getConfigElement() {
        return document.createElement("frisquet-day-card-editor");
    }

    static getStubConfig(hass) {
        const entity = Object.keys(hass?.states || {}).find(
            (id) =>
                id.startsWith("climate.") &&
                Array.isArray(hass.states[id].attributes?.programmation)
        );
        return { entity: entity || "" };
    }

    // ------------------------------------------------------------- cycle

    setConfig(config) {
        if (!config || typeof config !== "object") {
            throw new Error("Configuration de la carte invalide.");
        }
        if (!config.entity || typeof config.entity !== "string") {
            throw new Error("Vous devez définir une entité.");
        }

        this.config = config;
        this._hass = this._hass || null;
        this._day = this._day ?? todayIndex();
        this._editMode = false;
        this._edit = null;
        this._brush = 1;
        this._painting = false;
        this._paintValue = null;
        this._saving = false;
        this._status = null;
        this._optimistic = null;
        this._supportsHorsGel = false;

        if (!this._renderRoot) this._renderRoot = this.attachShadow({ mode: "open" });
        this._render();
    }

    set hass(hass) {
        this._hass = hass;
        if (this._painting || this._editMode) return; // ne pas écraser l'édition
        this._render();
    }

    getCardSize() {
        return 9;
    }

    // Option d'affichage : vraie par défaut, fausse seulement si `false`.
    _show(key) {
        return this.config[key] !== false;
    }

    // ------------------------------------------------------------- données
    _dayLabel() {
        const mode = this.config.day_label ?? "day";
        if (mode === "none") return null;

        const lang = this._hass?.locale?.language || "fr";
        const now = new Date();
        // Lundi de la semaine en cours, puis jour affiché
        const monday = new Date(
            now.getFullYear(),
            now.getMonth(),
            now.getDate() - ((now.getDay() + 6) % 7)
        );
        const date = new Date(
            monday.getFullYear(),
            monday.getMonth(),
            monday.getDate() + this._day
        );

        const options =
            mode === "day_date"
                ? { weekday: "long", day: "2-digit", month: "long" }
                : { weekday: "long" };
        const text = date.toLocaleDateString(lang, options);
        return text.charAt(0).toUpperCase() + text.slice(1);
    }

    _getEntity() {
        return this._hass ? this._hass.states[this.config.entity] : null;
    }

    _moreInfo(entityId) {
        if (!entityId) return;
        this.dispatchEvent(
            new CustomEvent("hass-more-info", {
                bubbles: true,
                composed: true,
                detail: { entityId },
            })
        );
    }

    _sameProg(a, b) {
        return JSON.stringify(a) === JSON.stringify(b);
    }

    _currentData(stateObject) {
        let programmation = stateObject.attributes?.programmation;
        let horsGel = stateObject.attributes?.hors_gel;

        if (this._optimistic) {
            const caughtUp =
                this._sameProg(programmation, this._optimistic.programmation) &&
                (!this._optimistic.horsGel || this._sameProg(horsGel, this._optimistic.horsGel));
            if (caughtUp) {
                this._optimistic = null;
            } else {
                programmation = this._optimistic.programmation;
                horsGel = this._optimistic.horsGel || horsGel;
            }
        }
        return { programmation, horsGel };
    }

    _daySlotsByJour(list, jour) {
        if (!Array.isArray(list)) return [];
        const d = list.find((x) => ((Number(x.jour) % 7) + 7) % 7 === jour);
        return Array.isArray(d?.plages) ? d.plages : [];
    }

    // Normalise une liste de créneaux (n valeurs) en 48 valeurs 0/1.
    _to48(plages) {
        if (!plages.length) return new Array(48).fill(0);
        if (plages.length === 48) return plages.map((v) => (Number(v) === 1 ? 1 : 0));
        const n = plages.length;
        return Array.from({ length: 48 }, (_, slot) => {
            const from = Math.round((slot * n) / 48);
            const to = Math.max(from, Math.round(((slot + 1) * n) / 48));
            let on = 0;
            let seen = 0;
            for (let i = from; i < to && i < n; i++) {
                on += Number(plages[i]) === 1 ? 1 : 0;
                seen++;
            }
            return seen > 0 && on * 2 > seen ? 1 : 0;
        });
    }

    // 48 créneaux 0/1/2 pour un jour d'affichage (Hors gel prioritaire).
    _mergedSlots(programmation, horsGel, displayDay) {
        const jour = toFrisquetDay(displayDay);
        const slots = this._to48(this._daySlotsByJour(programmation, jour));
        const frost = this._daySlotsByJour(horsGel, jour);
        for (let i = 0; i < 48 && i < frost.length; i++) {
            if (Number(frost[i]) === 1) slots[i] = 2;
        }
        return slots;
    }

    // entity_id associé à une clé de config (comfort_temp...), ou null.
    _tempEntityId(key) {
        const c = this.config[key];
        if (typeof c !== "string" || c === "") return null;
        const states = this._hass.states;
        const candidates = c.includes(".")
            ? [c]
            : [`number.${c}`, `sensor.${c}`, `input_number.${c}`];
        return candidates.find((id) => states[id]) || null;
    }

    _temp(key) {
        const c = this.config[key];
        if (c === undefined || c === null || c === "") return null;
        if (typeof c === "number") return c;

        const id = this._tempEntityId(key);
        if (id) {
            const st = this._hass.states[id];
            if (st.state !== "unknown" && st.state !== "unavailable") {
                const value = parseFloat(st.state);
                if (!isNaN(value)) return value;
            }
            return null;
        }

        // Repli : nom d'attribut de l'entité climate
        const attr = this._getEntity()?.attributes?.[c];
        return attr !== undefined ? parseFloat(attr) : null;
    }

    _fmtTemp(t) {
        return t === null || t === undefined || isNaN(t)
            ? "--"
            : `${Number(t).toFixed(1).replace(".", ",")}°C`;
    }

    _presetIcon(preset) {
        if (!preset) return null;
        const custom = this.config.preset_icons?.[preset];
        if (custom) return custom;

        const p = String(preset)
            .toLowerCase()
            .normalize("NFD")
            .replace(/[\u0300-\u036f]/g, "");

        if (/hors.?gel|frost|away|absent|vacances/.test(p)) return "mdi:snowflake";
        if (/reduit|reduced|eco|night|nuit|sleep/.test(p)) return "mdi:leaf";
        if (/confort|comfort|home|day|jour/.test(p)) return "mdi:sofa";
        if (/boost|turbo/.test(p)) return "mdi:rocket-launch";
        return "mdi:thermostat";
    }

    // ------------------------------------------------------------- dessin

    _polar(cx, cy, r, min) {
        const a = (min / 1440) * 2 * Math.PI - Math.PI / 2;
        return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
    }

    _arc(cx, cy, r, s, e, color, w) {
        if (e <= s) return "";
        if (e - s >= 1440) {
            return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${color}" stroke-width="${w}"/>`;
        }
        const [x1, y1] = this._polar(cx, cy, r, s);
        const [x2, y2] = this._polar(cx, cy, r, e);
        const large = e - s > 720 ? 1 : 0;
        return `<path d="M${x1} ${y1} A${r} ${r} 0 ${large} 1 ${x2} ${y2}" fill="none" stroke="${color}" stroke-width="${w}"/>`;
    }

    // Contenu dynamique de l'anneau (arcs + repères horaires).
    _donutInner(slots, colors) {
        const cx = 150, cy = 150, r = 105, w = 48;
        let svg = `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${colors.reduit}" stroke-width="${w}"/>`;

        const colorOf = { 1: colors.confort, 2: colors.horsGel };
        let i = 0;
        while (i < 48) {
            const v = slotValue(slots[i]);
            let end = i;
            while (end < 48 && slotValue(slots[end]) === v) end++;
            if (v !== 0) svg += this._arc(cx, cy, r, i * 30, end * 30, colorOf[v], w);
            i = end;
        }

        // Repères aux changements d'état (y compris le passage de minuit).
        for (let s = 0; s < 48; s++) {
            const prev = slotValue(slots[(s + 47) % 48]);
            if (slotValue(slots[s]) === prev) continue;
            const m = s * 30;
            const [lx, ly] = this._polar(cx, cy, r + w / 2 + 16, m);
            const [x1, y1] = this._polar(cx, cy, r - w / 2, m);
            const [x2, y2] = this._polar(cx, cy, r + w / 2, m);
            svg += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="var(--primary-text-color)" stroke-opacity="0.6" stroke-width="1.5"/>`;
            svg += `<text x="${lx}" y="${ly}" text-anchor="middle" dominant-baseline="middle" class="lbl">${toStr(m)}</text>`;
        }

        const [tx, ty] = this._polar(cx, cy, r - w / 2 - 12, 0);
        svg += `<text x="${tx}" y="${ty}" text-anchor="middle" class="zero">00h00</text>`;
        return svg;
    }

    _colors() {
        return {
            confort: safeColor(this.config.confort_color, DEFAULT_CONFORT_COLOR),
            reduit: safeColor(this.config.reduit_color, DEFAULT_REDUIT_COLOR),
            horsGel: safeColor(this.config.hors_gel_color, DEFAULT_HORS_GEL_COLOR),
        };
    }

    // ------------------------------------------------------------- rendu

    _render() {
        try {
            this._renderInner();
        } catch (error) {
            this._renderError(
                `Erreur carte : ${error instanceof Error ? error.message : String(error)}`
            );
            console.error("frisquet-day-card :", error);
        }
    }

    _renderError(message) {
        const card = createElement("ha-card");
        card.appendChild(createElement("div", "warn", message));
        this._setContent(card);
    }

    _setContent(card) {
        const root = this._renderRoot;
        root.replaceChildren();
        const style = document.createElement("style");
        style.textContent = CARD_STYLES;
        root.appendChild(style);
        root.appendChild(card);
    }

    _renderInner() {
        if (!this.config || !this._hass) return;

        const stateObject = this._getEntity();
        if (!stateObject) {
            this._renderError(`Entité introuvable : ${this.config.entity}`);
            return;
        }

        const { programmation, horsGel } = this._currentData(stateObject);
        this._supportsHorsGel = Array.isArray(horsGel);

        if (!this._editMode && (!Array.isArray(programmation) || !programmation.length)) {
            this._renderError(`Attribut « programmation » absent de ${this.config.entity}`);
            return;
        }

        const colors = this._colors();
        const slots = this._editMode
            ? this._edit.slots
            : this._mergedSlots(programmation, horsGel, this._day);

        const card = createElement("ha-card");
        const scale = Number(this.config.card_scale) || 100;
        if (scale !== 100) {
            card.style.transform = `scale(${scale / 100})`;
            card.style.transformOrigin = "top center";
        }
        if (scale !== 100) {
            card.style.height = `${10000 / scale}%`;
        }
        card.style.setProperty("--frisquet-confort-color", colors.confort);
        card.style.setProperty("--frisquet-reduit-color", colors.reduit);
        card.style.setProperty("--frisquet-horsgel-color", colors.horsGel);

        // Titre unique : « Programmation - Zone »
        const zone = this.config.zone || stateObject.attributes?.friendly_name || "";
        const title = [this.config.title ?? "Programmation", zone].filter(Boolean).join(" - ");
        card.appendChild(createElement("div", "title", title));

        // Onglets jours (masquables)
        if (this._show("show_days")) {
            const days = createElement("div", "days");
            const today = todayIndex();
            TAB_LABELS.forEach((label, i) => {
                const classes = ["day"];
                if (i === this._day) classes.push("active");
                if (i === today) classes.push("today");
                const btn = createElement("button", classes.join(" "), label);
                btn.type = "button";
                btn.title = DAY_NAMES[i];
                btn.dataset.day = String(i);
                days.appendChild(btn);
            });
            card.appendChild(days);
        }

        // Tuiles de consigne, de gauche à droite : Confort, Réduit, Hors gel (masquables)
        if (this._show("show_setpoints")) {
            const modes = createElement("div", "modes");
            modes.appendChild(
                this._modeTile("confort", "mdi:sofa", this._temp("comfort_temp"), "CONFORT", this._tempEntityId("comfort_temp"))
            );
            modes.appendChild(
                this._modeTile("reduit", "mdi:leaf", this._temp("reduced_temp"), "RÉDUIT", this._tempEntityId("reduced_temp"))
            );
            if (this._supportsHorsGel) {
                modes.appendChild(
                    this._modeTile("horsgel", "mdi:snowflake", this._temp("frost_temp"), "HORS GEL", this._tempEntityId("frost_temp"))
                );
            }
            card.appendChild(modes);
        }

        const dayLabel = this._dayLabel();
        if (dayLabel) card.appendChild(createElement("div", "daytitle", dayLabel));

        // Anneau + centre (maison : température actuelle et préréglage)
        const wrap = createElement("div", "donutwrap");
        const svgHolder = createElement("div");
        svgHolder.innerHTML =
            `<svg viewBox="-30 -30 360 360" class="donut${this._editMode ? " editable" : ""}">` +
            `<g class="dyn">${this._donutInner(slots, colors)}</g></svg>`;
        wrap.appendChild(svgHolder);
        wrap.appendChild(this._createCenter(stateObject));
        card.appendChild(wrap);

        // Chauffe-eau : seulement s'il est configuré et affiché
        if (this._show("show_water_heater")) {
            const water = this._createWaterHeater();
            if (water) {
                const row = createElement("div", "waterrow");
                row.appendChild(water);
                card.appendChild(row);
            }
        }

        // Légende (masquable)
        if (this._show("show_legend")) {
            card.appendChild(this._createLegend());
        }

        const actions = this._createActions();
        if (actions) card.appendChild(actions);

        this._setContent(card);
        this._wireEvents();
    }

    _climateColor(st) {
        const s = st.state;
        if (s === "unavailable") return "var(--state-climate-unavailable-color, var(--state-unavailable-color))";
        if (s === "off") return "var(--state-climate-off-color, var(--state-inactive-color))";

        const ACTION_TO_MODE = {
            heating: "heat",
            cooling: "cool",
            drying: "dry",
            fan: "fan_only",
            defrosting: "heat",
        };
        const mode = slugify(ACTION_TO_MODE[st.attributes?.hvac_action] || s);
        return `var(--state-climate-${mode}-color, var(--state-climate-active-color, var(--state-active-color)))`;
    }

    _waterHeaterColor(st) {
        const s = st.state;
        if (s === "unavailable") return "var(--state-unavailable-color)";

        const key = slugify(s);
        const active = s !== "off";
        const kind = active ? "active" : "inactive";

        return (
            `var(--state-water_heater-${key}-color, ` +
            `var(--state-water_heater-${kind}-color, ` +
            `var(--state-${kind}-color)))`
        );
    }

    _createCenter(stateObject) {
        const center = createElement("div", "center");

        // Maison contenant la température actuelle et l'icône du préréglage
        const house = createElement("div", "house");
        house.title = "Détails du thermostat";
        house.innerHTML =
            `<svg viewBox="0 0 100 100" class="house-bg">` +
            `<path d="M6 42 L50 10 L94 42 L86 42 L86 92 L14 92 L14 42 Z" ` +
            `fill="rgba(127,127,127,0.12)" stroke="var(--secondary-text-color)" ` +
            `stroke-width="3" stroke-linejoin="round"/></svg>`;

        const content = createElement("div", "house-content");
        const current = parseFloat(stateObject.attributes?.current_temperature);
        content.appendChild(createElement("span", "temp", this._fmtTemp(current)));

        const preset = stateObject.attributes?.preset_mode;
        const icon = this._presetIcon(preset);
        if (icon) {
            const ic = document.createElement("ha-icon");
            ic.setAttribute("icon", icon);
            ic.title = String(preset);
            ic.style.color = this._climateColor(stateObject);
            content.appendChild(ic);
        }
        house.appendChild(content);
        house.addEventListener("click", () => this._moreInfo(this.config.entity));
        center.appendChild(house);

        // Température extérieure, en dehors de la maison
        if (this.config.outdoor_temp) {
            const outdoor = createElement("div", "outdoor");
            outdoor.title = "Température extérieure";
            const ic = document.createElement("ha-icon");
            ic.setAttribute("icon", "mdi:thermometer");
            outdoor.appendChild(ic);
            outdoor.appendChild(
                document.createTextNode(this._fmtTemp(this._temp("outdoor_temp")))
            );
            const outId = this._tempEntityId("outdoor_temp");
            if (outId) outdoor.addEventListener("click", () => this._moreInfo(outId));
            center.appendChild(outdoor);
        }

        return center;
    }

    _modeTile(cls, icon, temp, label, entityId) {
        const mode = createElement("div", `mode ${cls}${entityId ? " clickable" : ""}`);
        const tile = createElement("div", "tile");
        const ic = document.createElement("ha-icon");
        ic.setAttribute("icon", icon);
        tile.appendChild(ic);
        tile.appendChild(document.createTextNode(this._fmtTemp(temp)));
        mode.appendChild(tile);
        mode.appendChild(createElement("div", "name", label));

        if (entityId) {
            mode.addEventListener("click", () => this._moreInfo(entityId));
        }
        return mode;
    }

    _createWaterHeater() {
        const id = this.config.water_heater;
        if (!id) return null;

        const st = this._hass.states[id];
        const badge = createElement("div", "water");
        badge.setAttribute("role", "button");

        // Logo standard du chauffe-eau (grand)
        const base = document.createElement("ha-icon");
        base.setAttribute("icon", "mdi:water-boiler");
        badge.appendChild(base);

        if (!st) {
            badge.classList.add("missing");
            badge.title = `Entité introuvable : ${id}`;
            return badge;
        }

        const color = this._waterHeaterColor(st);
        base.style.color = color;

        // Logo du mode actif (petit, icône définie dans icons.json)
        const modeIcon = document.createElement("ha-state-icon");
        modeIcon.hass = this._hass;
        modeIcon.stateObj = st;
        modeIcon.style.color = color;
        badge.appendChild(modeIcon);

        const stateText = this._hass.formatEntityState
            ? this._hass.formatEntityState(st)
            : st.state;
        badge.title = `${st.attributes?.friendly_name || id} : ${stateText}`;

        badge.addEventListener("click", () => this._moreInfo(id));
        return badge;
    }

    _createLegend() {
        const legend = createElement("div", "legend");
        const items = this._supportsHorsGel ? [1, 0, 2] : [1, 0];
        for (const value of items) {
            const item = createElement("span");
            item.appendChild(createElement("span", `dot ${STATES[value].cls}`));
            item.appendChild(document.createTextNode(STATES[value].name));
            legend.appendChild(item);
        }
        return legend;
    }

    _createActions() {
        const actions = createElement("div", "actions");

        if (this._editMode) {
            const brushes = createElement("div", "brushes");
            const values = this._supportsHorsGel ? [1, 0, 2] : [1, 0];
            for (const value of values) {
                const brush = createElement(
                    "button",
                    `btn brush ${STATES[value].cls}${this._brush === value ? " active" : ""}`
                );
                brush.type = "button";
                brush.dataset.brush = String(value);
                brush.appendChild(createElement("span", `dot ${STATES[value].cls}`));
                brush.appendChild(document.createTextNode(STATES[value].name));
                brushes.appendChild(brush);
            }

            const save = createElement("button", "btn save", this._saving ? "Envoi…" : "Enregistrer");
            save.id = "btn-save";
            save.type = "button";
            save.disabled = this._saving || !this._edit?.dirty;

            const cancel = createElement("button", "btn cancel", "Annuler");
            cancel.id = "btn-cancel";
            cancel.type = "button";

            actions.appendChild(brushes);
            actions.appendChild(save);
            actions.appendChild(cancel);
            actions.appendChild(
                createElement(
                    "span",
                    "hint",
                    "Choisissez un pinceau · cliquez ou glissez sur l'anneau (30 min)"
                )
            );
        } else if (this._show("show_edit_button")) {
            const edit = createElement("button", "btn edit", "Modifier");
            edit.id = "btn-edit";
            edit.type = "button";
            actions.appendChild(edit);
        }

        if (this._status) {
            actions.appendChild(
                createElement("div", `status ${this._status.ok ? "ok" : "err"}`, this._status.text)
            );
        }
        if (!actions.childNodes.length) return null;
        return actions;
    }

    // ------------------------------------------------------------- événements

    _wireEvents() {
        const root = this._renderRoot;

        root.querySelectorAll(".day").forEach((btn) => {
            btn.addEventListener("click", () => {
                this._day = Number(btn.dataset.day);
                this._editMode = false;
                this._edit = null;
                this._status = null;
                this._painting = false;
                this._render();
            });
        });

        root.querySelector("#btn-edit")?.addEventListener("click", () => {
            const { programmation, horsGel } = this._currentData(this._getEntity());
            this._edit = {
                slots: this._mergedSlots(programmation, horsGel, this._day),
                dirty: false,
            };
            this._editMode = true;
            this._status = null;
            this._painting = false;
            this._paintValue = null;
            this._render();
        });

        root.querySelector("#btn-cancel")?.addEventListener("click", () => {
            this._editMode = false;
            this._edit = null;
            this._saving = false;
            this._status = null;
            this._painting = false;
            this._render();
        });

        root.querySelectorAll(".btn.brush").forEach((btn) => {
            btn.addEventListener("click", () => {
                this._brush = Number(btn.dataset.brush);
                this._render();
            });
        });

        root.querySelector("#btn-save")?.addEventListener("click", () => this._save());

        if (!this._editMode) return;

        const svg = root.querySelector(".donut");
        if (!svg) return;

        svg.addEventListener("pointerdown", (event) => {
            event.preventDefault();
            this._painting = true;
            this._paintValue = null;
            try {
                svg.setPointerCapture(event.pointerId);
            } catch (_) {
                // pointer capture refusé : sans conséquence
            }
            this._paintAt(svg, event);
        });

        svg.addEventListener("pointermove", (event) => {
            if (this._painting) this._paintAt(svg, event);
        });

        const stop = () => {
            if (!this._painting) return;
            this._painting = false;
            this._paintValue = null;
            this._render();
        };
        svg.addEventListener("pointerup", stop);
        svg.addEventListener("pointercancel", stop);
        svg.addEventListener("lostpointercapture", stop);
    }

    // Convertit la position du pointeur en créneau (0..47) sur l'anneau.
    _slotFromEvent(svg, event) {
        const rect = svg.getBoundingClientRect();
        const scale = rect.width / 360;
        const dx = event.clientX - (rect.left + rect.width / 2);
        const dy = event.clientY - (rect.top + rect.height / 2);
        const dist = Math.hypot(dx, dy) / scale;

        // Zone de l'anneau (rayon 105, épaisseur 48) avec une petite marge.
        if (dist < 60 || dist > 140) return null;

        let angle = Math.atan2(dx, -dy); // 0 = haut, sens horaire
        if (angle < 0) angle += 2 * Math.PI;
        return Math.min(47, Math.floor((angle / (2 * Math.PI)) * 48));
    }

    _paintAt(svg, event) {
        if (!this._edit) return;
        const index = this._slotFromEvent(svg, event);
        if (index === null) return;

        const slots = this._edit.slots;

        if (this._paintValue === null) {
            // Premier créneau touché : peindre avec le pinceau ; si déjà de cette
            // couleur, l'effacer (Confort <-> Réduit, Hors gel -> Réduit).
            const current = slots[index];
            this._paintValue =
                current !== this._brush ? this._brush : this._brush === 0 ? 1 : 0;
        }

        if (slots[index] !== this._paintValue) {
            slots[index] = this._paintValue;
            this._edit.dirty = true;
            const group = svg.querySelector(".dyn");
            if (group) group.innerHTML = this._donutInner(slots, this._colors());
        }
    }

    // ------------------------------------------------------------- envoi

    async _save() {
        if (!this._hass || !this._edit || this._saving) return;

        const { programmation: currentProg, horsGel: currentFrost } = this._currentData(
            this._getEntity()
        );
        const editedJour = toFrisquetDay(this._day);
        const edited = this._edit.slots;

        // Dans la chaudière, un créneau Hors gel reste en Réduit.
        const programmation = Array.from({ length: 7 }, (_, jour) => ({
            jour,
            plages:
                jour === editedJour
                    ? edited.map((v) => (v === 1 ? 1 : 0))
                    : this._to48(this._daySlotsByJour(currentProg, jour)),
        }));

        const horsGel = this._supportsHorsGel
            ? Array.from({ length: 7 }, (_, jour) => ({
                jour,
                plages:
                    jour === editedJour
                        ? edited.map((v) => (v === 2 ? 1 : 0))
                        : this._to48(this._daySlotsByJour(currentFrost, jour)),
            }))
            : null;

        this._saving = true;
        this._status = { ok: true, text: "Envoi en cours…" };
        this._render();

        const service = this.config.service || "frisquet_connect.set_programmation";
        const [domain, serviceName] = service.split(".");

        try {
            await this._hass.callService(
                domain || "frisquet_connect",
                serviceName || "set_programmation",
                { entity_id: this.config.entity, programmation }
            );

            if (horsGel) {
                await this._hass.callService(domain || "frisquet_connect", "set_hors_gel", {
                    entity_id: this.config.entity,
                    hors_gel: horsGel,
                });
            }

            this._status = { ok: true, text: "Programmation envoyée à la chaudière" };
            this._optimistic = { programmation, horsGel };
        } catch (error) {
            this._status = {
                ok: false,
                text: `Échec : ${error instanceof Error ? error.message : String(error)}`,
            };
        }

        this._editMode = false;
        this._edit = null;
        this._saving = false;
        this._render();
    }
}

// ----------------------------------------------------------------- éditeur

const EDITOR_LABELS = {
    entity: "Thermostat (climate)",
    title: "Titre",
    zone: "Nom de la zone",
    comfort_temp: "Consigne Confort",
    reduced_temp: "Consigne Réduit",
    frost_temp: "Consigne Hors gel",
    day_label: "Affichage du jour",
    show_edit_button: "Afficher le bouton Modifier",
    outdoor_temp: "Température extérieure (sensor)",
    water_heater: "Chauffe-eau (water_heater)",
    show_days: "Afficher les jours de la semaine",
    show_setpoints: "Afficher les pastilles de consigne",
    show_legend: "Afficher la légende",
    show_water_heater: "Afficher le chauffe-eau",
    //service: "Service d'enregistrement",
    confort_color: "Couleur Confort",
    reduit_color: "Couleur Réduit",
    card_scale: "Taille de la carte (%)",
    hors_gel_color: "Couleur Hors gel",
};

const TEMP_SELECTOR = {
    entity: { domain: ["number", "input_number", "sensor"] },
};

const EDITOR_SCHEMA = [
    { name: "entity", required: true, selector: { entity: { domain: "climate" } } },
    {
        type: "grid",
        name: "",
        schema: [
            { name: "title", selector: { text: {} } },
            { name: "zone", selector: { text: {} } },
        ],
    },
    { name: "comfort_temp", selector: TEMP_SELECTOR },
    { name: "reduced_temp", selector: TEMP_SELECTOR },
    { name: "frost_temp", selector: TEMP_SELECTOR },
    { name: "outdoor_temp", selector: { entity: { domain: "sensor" } } },
    { name: "water_heater", selector: { entity: { domain: "water_heater" } } },
    {
        type: "expandable",
        name: "",
        title: "Affichage",

        expanded: true,
        schema: [
            { name: "show_days", selector: { boolean: {} } },
            {
                name: "card_scale",
                selector: {
                    number: {
                        min: 20,
                        max: 200,
                        step: 5,
                        unit: "%",
                        mode: "slider",
                    },
                },
            },
            { name: "show_setpoints", selector: { boolean: {} } },
            { name: "show_legend", selector: { boolean: {} } },
            { name: "show_water_heater", selector: { boolean: {} } },
        ],
    },
    {
        name: "day_label",
        selector: {
            select: {
                mode: "dropdown",
                options: [
                    { value: "none", label: "Masquer le jour" },
                    { value: "day", label: "Jour (ex : Jeudi)" },
                    { value: "day_date", label: "Jour + date (ex : Jeudi 03 décembre)" },
                ],
            },
        },
    },
    { name: "show_edit_button", selector: { boolean: {} } },
    {
        type: "expandable",
        name: "",
        title: "Couleurs",
        schema: [
            //{ name: "service", selector: { text: {} } },
            { name: "confort_color", selector: { text: {} } },
            { name: "reduit_color", selector: { text: {} } },
            { name: "hors_gel_color", selector: { text: {} } },
        ],
    },
];

const EDITOR_HELPERS = {
    service: "Laisser vide pour frisquet_connect.set_programmation",
    confort_color: "Couleur CSS : #ff9800, orange, rgb(255,152,0) ou var(--...). Défaut : #ff5252",
    reduit_color: "Couleur CSS. Défaut : #42a5f5",
    hors_gel_color: "Couleur CSS. Défaut : #90a4ae",
    outdoor_temp: "Optionnel : affichée sous la maison au centre du disque",
    water_heater: "Optionnel : affiché au-dessus de la légende",
    frost_temp: "Optionnel : n'apparaît que si l'entité expose hors_gel",
    card_scale: "Échelle du contenu de la carte (100 % = taille normale)",
    show_days: "Masque la rangée L M M J V S D",
    day_label: "Texte affiché au-dessus du disque",
    show_setpoints: "Masque les pastilles Confort / Réduit / Hors gel",
};

// Valeurs par défaut des options d'affichage (vraies tant qu'elles ne sont pas décochées).
const EDITOR_DEFAULTS = {
    show_days: true,
    card_scale: 100,
    show_setpoints: true,
    show_legend: true,
    show_water_heater: true,
    show_edit_button: true,
    day_label: "day",
};

class FrisquetDayCardEditor extends HTMLElement {

    setConfig(config) {
        this._config = config;
        this._render();
    }

    set hass(hass) {
        this._hass = hass;
        if (this._form) this._form.hass = hass;
    }

    _render() {
        if (!this._form) {
            this._form = document.createElement("ha-form");
            this._form.computeLabel = (schema) => EDITOR_LABELS[schema.name] || schema.name;
            this._form.computeHelper = (schema) => EDITOR_HELPERS[schema.name];
            this._form.addEventListener("value-changed", (event) => {
                event.stopPropagation();
                const config = { ...event.detail.value };
                for (const key of Object.keys(config)) {
                    if (config[key] === "" || config[key] === undefined) delete config[key];
                }
                this._config = config;
                this.dispatchEvent(
                    new CustomEvent("config-changed", {
                        detail: { config },
                        bubbles: true,
                        composed: true,
                    })
                );
            });
            this.appendChild(this._form);
        }
        this._form.hass = this._hass;
        this._form.schema = EDITOR_SCHEMA;
        this._form.data = { ...EDITOR_DEFAULTS, ...(this._config || {}) };
    }

}

if (!customElements.get("frisquet-day-card")) {
    customElements.define("frisquet-day-card", FrisquetDayCard);
}
if (!customElements.get("frisquet-day-card-editor")) {
    customElements.define("frisquet-day-card-editor", FrisquetDayCardEditor);
}

window.customCards = window.customCards || [];
window.customCards.push({
    type: "frisquet-day-card",
    name: "Frisquet Day Card",
    description: "Programmation Frisquet d'un jour en vue circulaire 24h",
});

console.info("frisquet-day-card loaded from Frisquet Connect integration");