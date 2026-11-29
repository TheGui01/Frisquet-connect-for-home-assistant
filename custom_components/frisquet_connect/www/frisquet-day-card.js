/**
 * Frisquet Day Card — programmation d'un jour en vue circulaire 24h.
 *
 * Lecture : attribut `programmation` de l'entité climate
 * (liste de {jour, plages}, jour 0 = dimanche ... 6 = samedi,
 * 48 créneaux de 30 min, 1 = Confort) et attribut optionnel `hors_gel`
 * (même format, 1 = Hors gel).
 *
 * Édition : bouton « Modifier » -> choix du pinceau (Confort, Réduit,
 * Hors gel), clic / glissement sur l'anneau pour peindre des créneaux de
 * 30 min, « Enregistrer » -> frisquet_connect.set_programmation (semaine
 * complète) puis frisquet_connect.set_hors_gel si l'entité le supporte.
 *
 * Configuration :
 *   entity: climate.xxx                 (obligatoire)
 *   title / zone                        (optionnel, affichés sur une ligne)
 *   comfort_temp / reduced_temp / frost_temp
 *       (nombre, entity_id avec ou sans domaine, ou nom d'attribut)
 *   service: frisquet_connect.set_programmation (optionnel)
 *   confort_color / reduit_color / hors_gel_color (optionnel)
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
    margin: 4px 0;
  }

  .donut {
    width: 100%;
    max-width: 340px;
    display: block;
    margin: 0 auto;
  }

  .donut.editable {
    cursor: crosshair;
    touch-action: none;
    user-select: none;
    -webkit-user-select: none;
  }

  .lbl { font-size: 12px; fill: var(--primary-text-color); }
  .zero { font-size: 12px; fill: var(--secondary-text-color); }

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
    setConfig(config) {
        if (!config || typeof config !== "object") {
            throw new Error("Configuration de la carte invalide.");
        }
        if (!config.entity || typeof config.entity !== "string") {
            throw new Error("Vous devez définir une entité.");
        }

        this.config = config;
        this._hass = null;
        this._day = todayIndex();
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
        return 8;
    }

    static getStubConfig() {
        return { entity: "" };
    }

    // ------------------------------------------------------------- données

    _getEntity() {
        return this._hass ? this._hass.states[this.config.entity] : null;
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

    _temp(key) {
        const c = this.config[key];
        if (c === undefined || c === null) return null;
        if (typeof c === "number") return c;

        const states = this._hass.states;
        const candidates = String(c).includes(".")
            ? [c]
            : [`number.${c}`, `sensor.${c}`, `input_number.${c}`];

        for (const id of candidates) {
            const st = states[id];
            if (st && st.state !== "unknown" && st.state !== "unavailable") {
                const value = parseFloat(st.state);
                if (!isNaN(value)) return value;
            }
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
        card.style.setProperty("--frisquet-confort-color", colors.confort);
        card.style.setProperty("--frisquet-reduit-color", colors.reduit);
        card.style.setProperty("--frisquet-horsgel-color", colors.horsGel);

        // Titre unique : « Programmation - Zone »
        const zone = this.config.zone || stateObject.attributes?.friendly_name || "";
        const title = [this.config.title ?? "Programmation", zone].filter(Boolean).join(" - ");
        card.appendChild(createElement("div", "title", title));

        // Onglets jours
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

        // Tuiles, de gauche à droite : Confort, Réduit, Hors gel
        const modes = createElement("div", "modes");
        modes.appendChild(this._modeTile("confort", "mdi:sofa", this._temp("comfort_temp"), "CONFORT"));
        modes.appendChild(this._modeTile("reduit", "mdi:leaf", this._temp("reduced_temp"), "RÉDUIT"));
        if (this._supportsHorsGel) {
            modes.appendChild(
                this._modeTile("horsgel", "mdi:snowflake", this._temp("frost_temp"), "HORS GEL")
            );
        }
        card.appendChild(modes);

        card.appendChild(createElement("div", "daytitle", DAY_NAMES[this._day]));

        // Anneau (le <svg> reste en place pendant la peinture)
        const donutWrap = createElement("div");
        donutWrap.innerHTML =
            `<svg viewBox="0 0 300 300" class="donut${this._editMode ? " editable" : ""}">` +
            `<g class="dyn">${this._donutInner(slots, colors)}</g></svg>`;
        card.appendChild(donutWrap);

        card.appendChild(this._createLegend());
        card.appendChild(this._createActions());

        this._setContent(card);
        this._wireEvents();
    }

    _modeTile(cls, icon, temp, label) {
        const mode = createElement("div", `mode ${cls}`);
        const tile = createElement("div", "tile");
        const ic = document.createElement("ha-icon");
        ic.setAttribute("icon", icon);
        tile.appendChild(ic);
        tile.appendChild(document.createTextNode(this._fmtTemp(temp)));
        mode.appendChild(tile);
        mode.appendChild(createElement("div", "name", label));
        return mode;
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
        } else {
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
        const scale = rect.width / 300;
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

if (!customElements.get("frisquet-day-card")) {
    customElements.define("frisquet-day-card", FrisquetDayCard);
}

window.customCards = window.customCards || [];
window.customCards.push({
    type: "frisquet-day-card",
    name: "Frisquet Day Card",
    description: "Programmation Frisquet d'un jour en vue circulaire 24h",
});

console.info("frisquet-day-card loaded from Frisquet Connect integration");