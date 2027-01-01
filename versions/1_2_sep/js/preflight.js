      //script7
      /* Approximate solar times and local-time conversion for pre-flight planning. */
      const PreflightTime = (() => {
        const partsFormat = (zone) =>
          new Intl.DateTimeFormat("en-CA", {
            timeZone: zone,
            year: "numeric",
            month: "2-digit",
            day: "2-digit",
            hour: "2-digit",
            minute: "2-digit",
            second: "2-digit",
            hourCycle: "h23",
          });
        function parts(ms, zone) {
          const p = Object.fromEntries(
            partsFormat(zone)
              .formatToParts(new Date(ms))
              .filter((x) => x.type !== "literal")
              .map((x) => [x.type, Number(x.value)]),
          );
          return p;
        }
        function localString(ms, zone) {
          const p = parts(ms, zone),
            pad = (n) => String(n).padStart(2, "0");
          return (
            p.year + "-" + pad(p.month) + "-" + pad(p.day) + "T" + pad(p.hour) + ":" + pad(p.minute)
          );
        }
        function toUtc(value, zone) {
          const m = value.match(/^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)$/);
          if (!m) return null;
          const target = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
          let guess = target;
          for (let i = 0; i < 4; i++) {
            const p = parts(guess, zone);
            const represented = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
            const next = guess + (target - represented);
            if (next === guess) break;
            guess = next;
          }
          return localString(guess, zone) === value ? guess : null;
        }
        function solarElevation(ms, lat, lon) {
          const d = new Date(ms),
            yearStart = Date.UTC(d.getUTCFullYear(), 0, 1);
          const day =
            (Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - yearStart) / 86400000 +
            1;
          const hour = d.getUTCHours() + d.getUTCMinutes() / 60 + d.getUTCSeconds() / 3600;
          const g = ((2 * Math.PI) / 365) * (day - 1 + (hour - 12) / 24);
          const eq =
            229.18 *
            (0.000075 +
              0.001868 * Math.cos(g) -
              0.032077 * Math.sin(g) -
              0.014615 * Math.cos(2 * g) -
              0.040849 * Math.sin(2 * g));
          const dec =
            0.006918 -
            0.399912 * Math.cos(g) +
            0.070257 * Math.sin(g) -
            0.006758 * Math.cos(2 * g) +
            0.000907 * Math.sin(2 * g) -
            0.002697 * Math.cos(3 * g) +
            0.00148 * Math.sin(3 * g);
          const angle = (((hour * 60 + eq + 4 * lon) / 4 - 180) * Math.PI) / 180,
            phi = (lat * Math.PI) / 180;
          return (
            (Math.asin(
              Math.max(
                -1,
                Math.min(
                  1,
                  Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(angle),
                ),
              ),
            ) *
              180) /
            Math.PI
          );
        }
        function daylight(date, zone, lat, lon) {
          const noon = toUtc(date + "T12:00", zone);
          if (noon === null) return {};
          const out = {};
          let prev = noon - 18 * 3600000,
            a = solarElevation(prev, lat, lon) + 0.833;
          for (let t = prev + 600000; t <= noon + 18 * 3600000; t += 600000) {
            const b = solarElevation(t, lat, lon) + 0.833;
            if ((a < 0 && b >= 0) || (a >= 0 && b < 0)) {
              let lo = prev,
                hi = t;
              for (let j = 0; j < 12; j++) {
                const mid = (lo + hi) / 2,
                  c = solarElevation(mid, lat, lon) + 0.833;
                if (c >= 0 === a >= 0) lo = mid;
                else hi = mid;
              }
              const crossing = (lo + hi) / 2;
              if (localString(crossing, zone).slice(0, 10) === date)
                out[a < 0 ? "sunrise" : "sunset"] = crossing;
            }
            prev = t;
            a = b;
          }
          return out;
        }
        return { localString, toUtc, daylight, solarElevation };
      })();

      /* Shared-map pre-flight workspace. All flight decisions remain with the pilot. */
      (() => {
        const mapEl = document.getElementById("map"),
          layout = document.querySelector(".layout");
        const airspaceColors = {
          B: { color: "#3787f5", dash: "" },
          C: { color: "#e34dbb", dash: "" },
          D: { color: "#26b9ce", dash: "7 4" },
          E: { color: "#a381ed", dash: "3 4" },
        };
        const airspaceStyle = (value) =>
          airspaceColors[
            String(value || "")
              .trim()
              .toUpperCase()
          ] || { color: "#8796a3", dash: "" };
        const airspaceLegend = Object.entries(airspaceColors)
          .map(
            ([name, s]) =>
              '<span><i style="--airspace-color:' +
              s.color +
              ";border-top-style:" +
              (s.dash ? "dashed" : "solid") +
              '"></i> Class ' +
              name +
              "</span>",
          )
          .join("");
        const header = document.querySelector("body > header");
        const nav = document.createElement("nav");
        nav.className = "workspace-tabs";
        nav.setAttribute("aria-label", "Workspace");
        nav.innerHTML =
          '<button type="button" data-tab="preflight" aria-pressed="false">Pre-Flight</button><button type="button" data-tab="mission" aria-pressed="true">Mission Planner</button><button type="button" data-tab="logs" aria-pressed="false">Flight Logs</button>';
        header.appendChild(nav);
        const logsPage = document.createElement("section");
        logsPage.className = "flight-logs-placeholder";
        logsPage.setAttribute("aria-label", "Flight Logs");
        logsPage.innerHTML =
          "<h2>Flight Logs</h2><p>Flight log management will be available in a future update.</p>";
        layout.insertAdjacentElement("afterend", logsPage);
        const panel = document.createElement("aside");
        panel.className = "preflight-panel";
        panel.setAttribute("aria-label", "Pre-flight planning");
        panel.innerHTML = `<h2>Pre-Flight</h2>
    <p class="pf-muted">Click the map to check a spot, or search and check the map center.</p>
    <section>
      <h3>Selected location</h3>
      <p id="pf-coordinates">Choose a spot</p>
      <div class="pf-row"><button id="pf-center" type="button">Check map center</button><button id="pf-refresh" type="button">Refresh</button></div>
      <label for="pf-saved" class="pf-muted">Saved locations</label>
      <select id="pf-saved"><option value="">Select a saved location</option></select>
      <div class="pf-row"><input id="pf-save-name" placeholder="Location name" aria-label="Location name"><button id="pf-save" type="button">Save</button></div>
    </section>
    <section>
      <h3>Planned time</h3>
      <label for="pf-time">Local date and time</label>
      <input id="pf-time" type="datetime-local">
      <p id="pf-zone" class="pf-muted"></p>
    </section>
    <section>
      <h3>Map layers</h3>
      <p class="pf-muted">FAA airspace and obstacle checks run even when layers are hidden. Review power lines and airports on the map.</p>
      <label class="pf-check"><input type="checkbox" data-layer="controlled" checked><span class="pf-key controlled"></span> Controlled Airspace</label>
      <div class="pf-airspace-legend" aria-label="Controlled airspace colors">${airspaceLegend}</div>
      <label class="pf-check"><input type="checkbox" data-layer="grid" checked><span class="pf-key grid"></span> FAA Facility Grid</label>
      <label class="pf-check"><input type="checkbox" data-layer="airports" checked><span class="pf-key airports"></span> Airports and Heliports</label>
      <label class="pf-check"><input type="checkbox" data-layer="special" checked><span class="pf-key special"></span> Special Use Airspace</label>
      <label class="pf-check"><input type="checkbox" data-layer="security" checked><span class="pf-key security"></span> UAS Security Restrictions</label>
      <label class="pf-check"><input type="checkbox" data-layer="obstacles" checked><span class="pf-key obstacles"></span> FAA Obstacles</label>
      <label class="pf-check"><input type="checkbox" data-layer="power" checked><span class="pf-key power"></span> Transmission Lines</label>
      <p class="pf-muted">Shows Class B, C, D and surface/zero-floor E areas. Class A and higher airspace shelves are outside this layer.</p>
      <p id="pf-layer-status" class="pf-muted" role="status"></p>
      <p class="pf-muted"><a href="https://www.faa.gov/air_traffic/flight_info/aeronav/Digital_Products/dof/" target="_blank" rel="noopener noreferrer">FAA Digital Obstacle File</a> · Map coverage is incomplete. Heights are above ground (AGL).</p>
      <p class="pf-muted">Grid values are in feet AGL. A grid value does not grant authorization. Airspace boundaries may have altitude and time limits.</p>
    </section>
    <section>
      <h3>Location check</h3>
      <div id="pf-check-results" role="status" class="pf-muted">Select a location.</div>
      <p class="pf-warning">Verify current restrictions and authorization before flight. This check cannot establish that a flight is permitted.</p>
    </section>
    <section>
      <h3>Weather and daylight</h3>
      <div id="pf-weather" role="status" class="pf-muted">Select a location.</div>
      <p id="pf-daylight" class="pf-muted"></p>
      <p class="pf-muted">NWS hourly forecast for US locations. Solar times are approximate.</p>
    </section>
    <section>
      <h3>Manual checks</h3>
      <p class="pf-muted">Confirm these for the selected place and time.</p>
      <label class="pf-check"><input type="checkbox"> Review <a href="https://tfr.faa.gov/" target="_blank" rel="noopener noreferrer">FAA TFRs</a></label>
      <label class="pf-check"><input type="checkbox"> Review <a href="https://notams.aim.faa.gov/notamSearch/" target="_blank" rel="noopener noreferrer">FAA NOTAMs</a></label>
      <label class="pf-check"><input type="checkbox"> Confirm required airspace authorization</label>
      <label class="pf-check"><input type="checkbox"> Inspect site, people and obstacles</label>
      <label class="pf-check"><input type="checkbox"> Review weather and aircraft limits</label>
      <p class="pf-muted">Live TFR and NOTAM screening is not connected.</p>
    </section>
    <section>
      <button id="pf-plan" type="button">Plan mission here</button>
      <p class="pf-muted">Centers the mission planner on this spot. Existing mission edits are preserved.</p>
      <p class="pf-muted">Sources <a href="https://udds-faa.opendata.arcgis.com/" target="_blank" rel="noopener noreferrer">FAA UAS data</a> · <a href="https://www.weather.gov/documentation/services-web-api" target="_blank" rel="noopener noreferrer">NWS</a> · <a href="https://services.arcgis.com/P3ePLMYs2RVChkJx/arcgis/rest/services/USA_Airports_by_scale/FeatureServer" target="_blank" rel="noopener noreferrer">Esri airports</a> · <a href="https://services2.arcgis.com/LYMgRMwHfrWWEg3s/arcgis/rest/services/HIFLD_US_Electric_Power_Transmission_Lines/FeatureServer" target="_blank" rel="noopener noreferrer">HIFLD lines</a></p>
    </section>`;
        layout.appendChild(panel);
        const tools = document.createElement("div");
        tools.className = "pf-map-tools";
        tools.innerHTML =
          '<select id="pf-base" aria-label="Pre-flight base map"><option value="satellite">Satellite</option><option value="map">Map</option><option value="sectional">FAA Sectional</option></select><span>Click a feature for details</span>';
        mapEl.appendChild(tools);
        const ns = "http://www.w3.org/2000/svg",
          overlay = document.createElementNS(ns, "svg");
        overlay.classList.add("pf-overlay");
        overlay.setAttribute("aria-hidden", "true");
        mapEl.appendChild(overlay);
        const popup = document.createElement("div");
        popup.className = "pf-feature-popup";
        popup.hidden = true;
        popup.setAttribute("role", "dialog");
        popup.setAttribute("aria-label", "Map feature details");
        mapEl.appendChild(popup);
        for (const event of [
          "click",
          "pointerdown",
          "pointermove",
          "pointerup",
          "wheel",
          "dblclick",
        ]) {
          popup.addEventListener(event, (e) => e.stopPropagation());
        }
        function closePopup() {
          popup.hidden = true;
          popup.replaceChildren();
        }
        document.addEventListener("keydown", (e) => {
          if (e.key === "Escape" && !popup.hidden) closePopup();
        });
        const $p = (s) => panel.querySelector(s);
        const handoff = document.createElement("span");
        handoff.className = "pf-handoff";
        handoff.hidden = true;
        const handoffText = document.createElement("span"),
          clearHandoff = document.createElement("button");
        clearHandoff.type = "button";
        clearHandoff.textContent = "Clear note";
        clearHandoff.onclick = () => {
          handoff.hidden = true;
        };
        handoff.append(handoffText, clearHandoff);
        document.querySelector(".toolbar").appendChild(handoff);
        const layers = {
          grid: {
            url: "https://services6.arcgis.com/ssFJjBXIUyZDrSYZ/arcgis/rest/services/FAA_UAS_FacilityMap_Data_V5/FeatureServer/0",
            fields: "CEILING,UNIT,APT1_NAME,MAP_EFF",
            color: "#ef9c37",
            min: 10,
          },
          controlled: {
            url: "https://services6.arcgis.com/ssFJjBXIUyZDrSYZ/arcgis/rest/services/Class_Airspace/FeatureServer/0",
            fields:
              "NAME,CLASS,LOWER_VAL,LOWER_CODE,LOWER_UOM,UPPER_VAL,UPPER_CODE,UPPER_UOM,WKHR_CODE",
            color: "#4097ef",
            min: 8,
            where: "CLASS IN ('B','C','D','E') AND (LOWER_CODE = 'SFC' OR LOWER_VAL = 0)",
          },
          special: {
            url: "https://services6.arcgis.com/ssFJjBXIUyZDrSYZ/arcgis/rest/services/Special_Use_Airspace/FeatureServer/0",
            fields: "NAME,TYPE_CODE,LOWER_VAL,LOWER_CODE,UPPER_VAL,UPPER_CODE,TIMESOFUSE",
            color: "#b177ed",
            min: 8,
          },
          security: {
            url: "https://services6.arcgis.com/ssFJjBXIUyZDrSYZ/arcgis/rest/services/DoD_Mar_13/FeatureServer/0",
            fields: "Facility,Airspace,Floor,Ceiling,Reason",
            color: "#ee5555",
            min: 8,
          },
          obstacles: {
            url: "https://services6.arcgis.com/ssFJjBXIUyZDrSYZ/arcgis/rest/services/Digital_Obstacle_File/FeatureServer/0",
            fields:
              "OAS_Number,Verified,Type_Code,Quantity,AGL,AMSL,Lighting,Marking,Horizontal,Vertical,Date",
            color: "#f2bd56",
            min: 11,
          },
          airports: {
            urls: [1, 2, 3, 4, 6].map(
              (n) =>
                "https://services.arcgis.com/P3ePLMYs2RVChkJx/arcgis/rest/services/USA_Airports_by_scale/FeatureServer/" +
                n,
            ),
            fields: "NAME,FAA_ID,FACILITY",
            color: "#4eb9ac",
            min: 10,
          },
        };
        let active = false,
          spot = null,
          zone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
        let zoneFromNws = false,
          timeEdited = false,
          forecast = null,
          checkAbort,
          viewAbort,
          viewTimer,
          viewKey = "",
          viewRev = 0,
          checkRev = 0;
        let features = {},
          labelHits = [];
        const time = $p("#pf-time"),
          zoneLabel = $p("#pf-zone");
        const switches = [...panel.querySelectorAll("[data-layer]")];
        const enabled = (k) => switches.find((s) => s.dataset.layer === k)?.checked;
        function setZone(z, fromNws) {
          try {
            new Intl.DateTimeFormat("en", { timeZone: z }).format();
            zone = z;
            zoneFromNws = fromNws;
          } catch {
            zone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
            zoneFromNws = false;
          }
          if (!timeEdited) time.value = PreflightTime.localString(Date.now(), zone);
          zoneLabel.textContent =
            zone +
            " · " +
            (zoneFromNws ? "location time" : "browser time until location time is available");
        }
        async function json(url, signal) {
          const timed =
            typeof AbortSignal.any === "function" && typeof AbortSignal.timeout === "function"
              ? AbortSignal.any([signal, AbortSignal.timeout(20000)].filter(Boolean))
              : signal;
          const r = await fetch(url, { signal: timed, headers: { Accept: "application/json" } });
          if (!r.ok) throw Error("Service unavailable");
          const d = await r.json();
          if (d.error) throw Error("Service unavailable");
          return d;
        }
        async function queryLayer(key, geometry, geometryType, signal, withGeometry = true) {
          const l = layers[key],
            urls = l.urls || [l.url];
          const results = await Promise.all(
            urls.map(async (url) => {
              const p = new URLSearchParams({
                f: "json",
                where: l.where || "1=1",
                geometry,
                geometryType,
                inSR: "4326",
                outSR: "4326",
                spatialRel: "esriSpatialRelIntersects",
                outFields: l.fields,
                returnGeometry: String(withGeometry),
              });
              if (withGeometry && !["airports", "obstacles"].includes(key))
                p.set("maxAllowableOffset", String((360 / (256 * 2 ** zoom)) * 0.6));
              const d = await json(url + "/query?" + p, signal);
              if (!Array.isArray(d.features)) throw Error("Invalid layer response");
              return d;
            }),
          );
          return {
            features: results.flatMap((r) => r.features),
            partial: results.some((r) => r.exceededTransferLimit),
          };
        }
        function viewBoxes() {
          const c = worldCenter(),
            w = mapEl.clientWidth,
            h = mapEl.clientHeight;
          const a = unproject(c.x - w / 2, c.y - h / 2),
            b = unproject(c.x + w / 2, c.y + h / 2);
          const west = ((((a.lon + 180) % 360) + 360) % 360) - 180,
            east = west + (b.lon - a.lon);
          const south = Math.max(-85.0511, b.lat),
            north = Math.min(85.0511, a.lat);
          return east <= 180
            ? [[west, south, east, north]]
            : [
                [west, south, 180, north],
                [-180, south, east - 360, north],
              ];
        }
        function obstacleType(value) {
          const code = String(value || "")
            .trim()
            .toUpperCase();
          const names = {
            BLDG: "Building",
            TOWER: "Tower",
            WINDMILL: "Wind turbine / windmill",
            POLE: "Pole",
            CRANE: "Crane",
            STACK: "Stack",
            ANTENNA: "Antenna",
            NAVAID: "Navigation aid",
            "T-L TOWER": "Transmission tower",
            "T-L": "Transmission line",
          };
          return names[code] || (code ? code.charAt(0) + code.slice(1).toLowerCase() : "Obstacle");
        }
        function pointOnMap(lon, lat) {
          const p = screen({ lon, lat: Math.max(-85.0511, Math.min(85.0511, lat)) });
          const world = 256 * 2 ** zoom;
          p.x += Math.round((mapEl.clientWidth / 2 - p.x) / world) * world;
          return p;
        }
        function draw() {
          overlay.replaceChildren();
          if (!active) return;
          const w = mapEl.clientWidth,
            h = mapEl.clientHeight;
          overlay.setAttribute("viewBox", "0 0 " + w + " " + h);
          const labels = [];
          labelHits = [];
          function queueLabel(p, text, priority = 2, hit = null) {
            if (p && text && p.x > 8 && p.x < w - 8 && p.y > 45 && p.y < h - 25)
              labels.push({ p, text: String(text), priority, hit });
          }
          if (spot)
            queueLabel(pointOnMap(spot.lon, spot.lat), "Selected location", 0, { key: "selected" });
          for (const key of [
            "controlled",
            "special",
            "security",
            "grid",
            "airports",
            "obstacles",
          ]) {
            if (!enabled(key)) continue;
            const records =
              key === "controlled"
                ? [...(features[key] || [])].sort(
                    (a, b) =>
                      ("EDCB".indexOf(String(a.attributes?.CLASS || "").trim()) + 1 || 0) -
                      ("EDCB".indexOf(String(b.attributes?.CLASS || "").trim()) + 1 || 0),
                  )
                : features[key] || [];
            for (const f of records) {
              const style = key === "controlled" ? airspaceStyle(f.attributes?.CLASS) : null;
              const g = f.geometry,
                color = style?.color || layers[key].color;
              if (!g) continue;
              if (Number.isFinite(g.x) && Number.isFinite(g.y)) {
                const p = pointOnMap(g.x, g.y);
                if (key === "obstacles") {
                  const a = f.attributes || {},
                    height = Number(a.AGL),
                    size = Math.max(6, Math.min(11, 6 + Math.sqrt(Math.max(0, height || 0)) / 5));
                  const marker = document.createElementNS(ns, "path");
                  marker.setAttribute(
                    "d",
                    "M" +
                      p.x +
                      "," +
                      (p.y - size) +
                      " L" +
                      (p.x + size) +
                      "," +
                      (p.y + size * 0.8) +
                      " L" +
                      (p.x - size) +
                      "," +
                      (p.y + size * 0.8) +
                      " Z",
                  );
                  marker.setAttribute("fill", color);
                  marker.setAttribute("stroke", "#493410");
                  marker.setAttribute("stroke-width", "1.5");
                  overlay.appendChild(marker);
                  if (zoom >= 12)
                    queueLabel(
                      { x: p.x + size + 3, y: p.y + 3 },
                      Number.isFinite(height) && height > 0
                        ? height + " ft AGL"
                        : obstacleType(a.Type_Code),
                      2,
                      { key, feature: f },
                    );
                  continue;
                }
                const circle = document.createElementNS(ns, "circle");
                for (const [k, v] of Object.entries({
                  cx: p.x,
                  cy: p.y,
                  r: 5,
                  fill: color,
                  stroke: "#17302f",
                  "stroke-width": 2,
                }))
                  circle.setAttribute(k, v);
                overlay.appendChild(circle);
                if (key === "airports" && zoom >= 11)
                  queueLabel(
                    { x: p.x + 9, y: p.y + 3 },
                    f.attributes?.NAME || f.attributes?.FACILITY || "Airport",
                    1,
                    { key, feature: f },
                  );
                continue;
              }
              if (!g.rings) continue;
              let d = "",
                label = null;
              for (const ring of g.rings) {
                let pts = ring
                  .filter((c) => Number.isFinite(c[0]) && Number.isFinite(c[1]))
                  .map((c) => pointOnMap(c[0], c[1]));
                if (pts.length < 3) continue;
                d += "M" + pts.map((p) => p.x.toFixed(1) + "," + p.y.toFixed(1)).join("L") + "Z";
                const inside = pts.filter(
                  (p) => p.x > 15 && p.x < w - 15 && p.y > 15 && p.y < h - 15,
                );
                if (inside.length) label = inside[Math.floor(inside.length / 2)];
              }
              if (!d) continue;
              const path = document.createElementNS(ns, "path");
              path.setAttribute("class", "pf-shape");
              path.setAttribute("d", d);
              path.setAttribute("stroke", color);
              path.setAttribute("fill", color);
              path.setAttribute("fill-opacity", key === "grid" ? "0.20" : "0.10");
              if (style?.dash) path.setAttribute("stroke-dasharray", style.dash);
              if (key === "special") path.setAttribute("stroke-dasharray", "6 4");
              overlay.appendChild(path);
              if (key === "grid" && label && zoom >= 13) {
                const val = f.attributes?.CEILING;
                if (val !== null && val !== undefined && Number.isFinite(Number(val))) {
                  queueLabel(label, String(val) + " ft AGL", 3, { key, feature: f });
                }
              } else if (
                label &&
                zoom >= 13 &&
                ["controlled", "special", "security"].includes(key)
              ) {
                const a = f.attributes || {};
                queueLabel(
                  label,
                  key === "controlled"
                    ? "Class " + (a.CLASS || "?")
                    : a.NAME || a.Facility || "Airspace",
                  4,
                  { key, feature: f },
                );
              }
            }
          }
          if (spot) {
            const p = pointOnMap(spot.lon, spot.lat),
              pin = document.createElementNS(ns, "circle");
            for (const [k, v] of Object.entries({
              cx: p.x,
              cy: p.y,
              r: 8,
              fill: "#fff",
              stroke: "#126fbe",
              "stroke-width": 4,
            }))
              pin.setAttribute(k, v);
            overlay.appendChild(pin);
          }
          const occupied = [];
          for (const { p, text, priority, hit } of labels.sort((a, b) => a.priority - b.priority)) {
            const name = text.length > 32 ? text.slice(0, 30) + "…" : text;
            const width = name.length * 6.5 + 8,
              x = Math.max(3, Math.min(w - width - 3, p.x + 4)),
              y = Math.max(52, Math.min(h - 5, p.y - 9));
            const box = { x, y: y - 12, w: width, h: 16 };
            if (
              occupied.some(
                (b) =>
                  box.x < b.x + b.w &&
                  box.x + box.w > b.x &&
                  box.y < b.y + b.h &&
                  box.y + box.h > b.y,
              )
            )
              continue;
            occupied.push(box);
            if (hit) labelHits.push({ box, hit });
            const t = document.createElementNS(ns, "text");
            for (const [k, v] of Object.entries({
              x,
              y,
              "font-size": 11,
              "font-weight": 700,
              fill: "#183444",
              stroke: "white",
              "stroke-width": 3,
              "stroke-linejoin": "round",
              "paint-order": "stroke",
            }))
              t.setAttribute(k, v);
            t.textContent = name;
            overlay.appendChild(t);
          }
        }
        function insideRing(x, y, ring) {
          let inside = false;
          for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
            const a = ring[i],
              b = ring[j];
            if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x)
              inside = !inside;
          }
          return inside;
        }
        function hitFeatures(x, y) {
          const hits = [],
            add = (hit) => {
              if (hit && !hits.some((h) => h.key === hit.key && h.feature === hit.feature))
                hits.push(hit);
            };
          if (spot) {
            const p = pointOnMap(spot.lon, spot.lat);
            if (Math.hypot(x - p.x, y - p.y) <= 13) add({ key: "selected" });
          }
          for (const { box, hit } of labelHits) {
            if (x >= box.x && x <= box.x + box.w && y >= box.y && y <= box.y + box.h) add(hit);
          }
          for (const key of [
            "obstacles",
            "airports",
            "security",
            "special",
            "grid",
            "controlled",
          ]) {
            if (!enabled(key)) continue;
            for (const f of features[key] || []) {
              const g = f.geometry;
              if (!g) continue;
              if (Number.isFinite(g.x) && Number.isFinite(g.y)) {
                const p = pointOnMap(g.x, g.y);
                if (Math.hypot(x - p.x, y - p.y) <= 12) add({ key, feature: f });
              } else if (g.rings) {
                let inside = false;
                for (const ring of g.rings) {
                  const points = ring
                    .filter((c) => Number.isFinite(c[0]) && Number.isFinite(c[1]))
                    .map((c) => pointOnMap(c[0], c[1]));
                  if (points.length >= 3 && insideRing(x, y, points)) inside = !inside;
                }
                if (inside) add({ key, feature: f });
              }
            }
          }
          const power = mapEl.transmissionHitTest?.(x, y);
          if (power) add({ key: "power", feature: { attributes: power } });
          return hits;
        }
        function describe(hit) {
          const a = hit.feature?.attributes || {},
            val = (v) => (v === null || v === undefined || v === "" ? "Unavailable" : String(v));
          const altitude = (n, unit, code) =>
            [n, unit, code].filter((v) => v !== null && v !== undefined && v !== "").join(" ") ||
            "Unavailable";
          switch (hit.key) {
            case "selected":
              return {
                title: "Selected location",
                rows: [
                  ["Latitude", spot?.lat.toFixed(6)],
                  ["Longitude", spot?.lon.toFixed(6)],
                ],
                note: "Location used for the pre-flight check.",
              };
            case "airports":
              return {
                title: a.NAME || a.FACILITY || "Airport / heliport",
                rows: [
                  ["Facility ID", val(a.FAA_ID)],
                  ["Type", val(a.FACILITY)],
                  ["Source", "Esri USA Airports"],
                ],
                note: "Verify current charts and local conditions.",
              };
            case "obstacles":
              return {
                title: obstacleType(a.Type_Code),
                rows: [
                  ["Height AGL", Number(a.AGL) > 0 ? a.AGL + " ft" : "Unavailable"],
                  ["Elevation MSL", Number(a.AMSL) > 0 ? a.AMSL + " ft" : "Unavailable"],
                  ["Quantity", val(a.Quantity)],
                  ["FAA ID", val(a.OAS_Number)],
                  [
                    "Verification",
                    a.Verified === "O"
                      ? "FAA verified"
                      : a.Verified === "U"
                        ? "Unverified"
                        : val(a.Verified),
                  ],
                  ["Lighting code", val(a.Lighting)],
                  ["Marking code", val(a.Marking)],
                ],
                note: "FAA Digital Obstacle File. Locations and heights may be incomplete or unverified.",
              };
            case "grid":
              return {
                title: "FAA facility grid",
                rows: [
                  ["Grid ceiling", val(a.CEILING) + " " + (a.UNIT || "") + " AGL"],
                  ["Airport", val(a.APT1_NAME)],
                  ["Map effective", val(a.MAP_EFF)],
                ],
                note: "Grid values do not grant airspace authorization.",
              };
            case "controlled":
              return {
                title: "Class " + (a.CLASS || "?") + " airspace",
                rows: [
                  ["Name", val(a.NAME)],
                  ["Floor", altitude(a.LOWER_VAL, a.LOWER_UOM, a.LOWER_CODE)],
                  ["Ceiling", altitude(a.UPPER_VAL, a.UPPER_UOM, a.UPPER_CODE)],
                  ["Hours code", val(a.WKHR_CODE)],
                ],
                note: "Verify current airspace limits and operating hours.",
              };
            case "special":
              return {
                title: a.NAME || "Special-use airspace",
                rows: [
                  ["Type", val(a.TYPE_CODE)],
                  ["Floor", altitude(a.LOWER_VAL, null, a.LOWER_CODE)],
                  ["Ceiling", altitude(a.UPPER_VAL, null, a.UPPER_CODE)],
                  ["Times of use", val(a.TIMESOFUSE)],
                ],
                note: "Activity and restrictions require current verification.",
              };
            case "security":
              return {
                title: a.Facility || "UAS security restriction",
                rows: [
                  ["Airspace", val(a.Airspace)],
                  ["Floor", val(a.Floor)],
                  ["Ceiling", val(a.Ceiling)],
                  ["Reason", val(a.Reason)],
                ],
                note: "Verify the current restriction and its terms with the FAA.",
              };
            case "power":
              return {
                title: "Transmission line",
                rows: [
                  ["Voltage", Number(a.VOLTAGE) > 0 ? a.VOLTAGE + " kV" : "Unavailable"],
                  ["Type", val(a.TYPE)],
                  ["Status", val(a.STATUS)],
                  ["Source date", val(a.SOURCEDATE)],
                ],
                note: "Mapped corridor only. Wire height and exact position may be unknown.",
              };
            default:
              return { title: "Map feature", rows: [] };
          }
        }
        function showPopup(hits, x, y, location) {
          popup.replaceChildren();
          const close = document.createElement("button");
          close.type = "button";
          close.className = "pf-popup-close";
          close.textContent = "×";
          close.setAttribute("aria-label", "Close map details");
          close.onclick = closePopup;
          popup.appendChild(close);
          const heading = document.createElement("strong");
          heading.className = "pf-popup-heading";
          heading.textContent =
            hits.length > 1 ? "Map features (" + hits.length + ")" : "Map feature";
          popup.appendChild(heading);
          for (const hit of hits.slice(0, 8)) {
            const info = describe(hit),
              section = document.createElement("section"),
              title = document.createElement("h4");
            title.textContent = info.title;
            section.appendChild(title);
            const dl = document.createElement("dl");
            for (const [label, value] of info.rows) {
              const dt = document.createElement("dt"),
                dd = document.createElement("dd");
              dt.textContent = label;
              dd.textContent = value;
              dl.append(dt, dd);
            }
            section.appendChild(dl);
            if (info.note) {
              const note = document.createElement("p");
              note.textContent = info.note;
              section.appendChild(note);
            }
            popup.appendChild(section);
          }
          if (hits.length > 8) {
            const more = document.createElement("p");
            more.textContent = "Zoom in to inspect more overlapping features.";
            popup.appendChild(more);
          }
          const check = document.createElement("button");
          check.type = "button";
          check.textContent = "Check this spot";
          check.onclick = () => {
            closePopup();
            selectSpot(location);
          };
          popup.appendChild(check);
          popup.hidden = false;
          const w = mapEl.clientWidth,
            h = mapEl.clientHeight,
            pw = popup.offsetWidth,
            ph = popup.offsetHeight;
          popup.style.left = Math.max(4, Math.min(w - pw - 4, x + 12)) + "px";
          popup.style.top = Math.max(4, Math.min(h - ph - 4, y + 12)) + "px";
          close.focus({ preventScroll: true });
        }
        function scheduleView() {
          if (!active) return;
          draw();
          const boxes = viewBoxes(),
            keys = Object.keys(layers).filter((k) => enabled(k) && zoom >= layers[k].min);
          const key = JSON.stringify([zoom, boxes, keys]);
          if (key === viewKey) return;
          viewKey = key;
          viewRev++;
          closePopup();
          clearTimeout(viewTimer);
          if (viewAbort) viewAbort.abort();
          features = {};
          draw();
          const status = $p("#pf-layer-status");
          if (!keys.length) {
            status.textContent = "Zoom in to load enabled layers.";
            return;
          }
          status.textContent = "Updating map layers…";
          const rev = viewRev;
          viewTimer = setTimeout(async () => {
            viewAbort = new AbortController();
            const results = await Promise.allSettled(
              keys.map(async (k) => {
                const r = await Promise.all(
                  boxes.map((b) =>
                    queryLayer(k, b.join(","), "esriGeometryEnvelope", viewAbort.signal),
                  ),
                );
                return [
                  k,
                  { features: r.flatMap((x) => x.features), partial: r.some((x) => x.partial) },
                ];
              }),
            );
            if (rev !== viewRev || !active) return;
            let failed = 0,
              partial = 0;
            for (const r of results) {
              if (r.status === "fulfilled") {
                features[r.value[0]] = r.value[1].features;
                if (r.value[1].partial) partial++;
              } else failed++;
            }
            status.textContent =
              (failed ? failed + " layer(s) unavailable. " : "") +
              (partial ? "Some results truncated. Zoom in. " : "") +
              (zoom < 11
                ? "Zoom in for additional facility, airport and obstacle layers."
                : failed || partial
                  ? ""
                  : "Map layers updated.");
            draw();
          }, 500);
        }
        function addResult(parent, title, description) {
          const p = document.createElement("p"),
            b = document.createElement("strong");
          b.textContent = title + " ";
          p.appendChild(b);
          p.appendChild(document.createTextNode(description));
          parent.appendChild(p);
        }
        function distanceKm(a, b) {
          const rad = Math.PI / 180,
            dlat = (a.lat - b.lat) * rad,
            dlon = (a.lon - b.lon) * rad;
          const h =
            Math.sin(dlat / 2) ** 2 +
            Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dlon / 2) ** 2;
          return 12742 * Math.asin(Math.min(1, Math.sqrt(h)));
        }
        async function checkSpot() {
          if (!spot) return;
          if (checkAbort) checkAbort.abort();
          checkAbort = new AbortController();
          const rev = ++checkRev,
            here = { ...spot },
            signal = checkAbort.signal;
          const results = $p("#pf-check-results");
          results.textContent = "Checking available FAA layers…";
          $p("#pf-weather").textContent = "Loading NWS forecast…";
          const point = JSON.stringify({
            x: here.lon,
            y: here.lat,
            spatialReference: { wkid: 4326 },
          });
          const keys = ["grid", "controlled", "special", "security"];
          const requests = keys.map((k) =>
            queryLayer(k, point, "esriGeometryPoint", signal, false),
          );
          const dlat = 10 / 111.2,
            dlon = Math.min(180, dlat / Math.max(0.01, Math.cos((here.lat * Math.PI) / 180)));
          const airportRequest = queryLayer(
            "airports",
            [
              Math.max(-180, here.lon - dlon),
              Math.max(-85.0511, here.lat - dlat),
              Math.min(180, here.lon + dlon),
              Math.min(85.0511, here.lat + dlat),
            ].join(","),
            "esriGeometryEnvelope",
            signal,
            true,
          );
          const radius = 0.804672,
            odlat = radius / 111.2,
            odlon = Math.min(180, odlat / Math.max(0.01, Math.cos((here.lat * Math.PI) / 180)));
          const obstacleRequest = queryLayer(
            "obstacles",
            [
              Math.max(-180, here.lon - odlon),
              Math.max(-85.0511, here.lat - odlat),
              Math.min(180, here.lon + odlon),
              Math.min(85.0511, here.lat + odlat),
            ].join(","),
            "esriGeometryEnvelope",
            signal,
            true,
          );
          const check = Promise.allSettled([...requests, airportRequest, obstacleRequest]).then(
            (items) => {
              if (rev !== checkRev || !active) return;
              results.replaceChildren();
              const titles = {
                grid: "FAA facility grid",
                controlled: "Surface / zero-floor controlled airspace",
                special: "Special-use airspace",
                security: "UAS security restrictions",
              };
              items.slice(0, keys.length).forEach((item, i) => {
                const k = keys[i];
                if (item.status === "rejected") {
                  addResult(results, titles[k], "Unavailable.");
                  return;
                }
                const data = item.value,
                  attrs = data.features.map((f) => f.attributes || {});
                if (!attrs.length) {
                  addResult(results, titles[k], "No mapped feature returned at this point.");
                  return;
                }
                let descriptions = attrs.slice(0, 8).map((a) => {
                  if (k === "grid")
                    return (
                      String(a.CEILING ?? "Unknown") +
                      " " +
                      (a.UNIT || "") +
                      " AGL" +
                      (a.APT1_NAME ? " · " + a.APT1_NAME : "") +
                      (a.MAP_EFF ? " · map effective " + a.MAP_EFF : "")
                    );
                  if (k === "controlled")
                    return (
                      "Class " +
                      (a.CLASS || "?") +
                      " · " +
                      (a.NAME || "Unnamed") +
                      " · floor " +
                      (a.LOWER_VAL ?? "?") +
                      " " +
                      (a.LOWER_UOM || "") +
                      " " +
                      (a.LOWER_CODE || "")
                    );
                  if (k === "special")
                    return (
                      (a.NAME || "Unnamed") +
                      " · " +
                      (a.TYPE_CODE || "") +
                      (a.TIMESOFUSE ? " · " + a.TIMESOFUSE : "")
                    );
                  return (
                    (a.Facility || "Mapped restriction") + (a.Airspace ? " · " + a.Airspace : "")
                  );
                });
                if (attrs.length > 8 || data.partial)
                  descriptions.push("Additional features may exist.");
                addResult(results, titles[k], descriptions.join(" / "));
              });
              const airports = items[keys.length];
              if (airports.status === "rejected")
                addResult(results, "Nearby airports", "Unavailable.");
              else {
                const nearby = airports.value.features
                  .filter((f) => Number.isFinite(f.geometry?.x) && Number.isFinite(f.geometry?.y))
                  .map((f) => ({
                    name: f.attributes?.NAME || f.attributes?.FACILITY || "Unnamed",
                    distance: distanceKm(here, { lon: f.geometry.x, lat: f.geometry.y }),
                  }))
                  .filter((a) => a.distance <= 10)
                  .sort((a, b) => a.distance - b.distance)
                  .slice(0, 4);
                addResult(
                  results,
                  "Nearby airports",
                  nearby.length
                    ? nearby.map((a) => a.name + " · " + a.distance.toFixed(1) + " km").join(" / ")
                    : "No mapped airport returned within 10 km. Verify current charts.",
                );
              }
              const obstacles = items[keys.length + 1];
              if (obstacles.status === "rejected")
                addResult(results, "Nearby FAA obstacles", "Unavailable.");
              else {
                const nearby = obstacles.value.features
                  .filter((f) => Number.isFinite(f.geometry?.x) && Number.isFinite(f.geometry?.y))
                  .map((f) => ({
                    a: f.attributes || {},
                    distance: distanceKm(here, { lon: f.geometry.x, lat: f.geometry.y }),
                  }))
                  .filter((o) => o.distance <= radius)
                  .sort((a, b) => a.distance - b.distance);
                const shown = nearby
                  .slice(0, 5)
                  .map(
                    (o) =>
                      obstacleType(o.a.Type_Code) +
                      (Number(o.a.AGL) > 0 ? " " + o.a.AGL + " ft AGL" : " · height unknown") +
                      " · " +
                      Math.round(o.distance * 3280.84) +
                      " ft away",
                  );
                if (nearby.length > 5 || obstacles.value.partial)
                  shown.push("Additional obstacles may be present.");
                addResult(
                  results,
                  "FAA obstacles within 0.5 mi",
                  shown.length
                    ? shown.join(" / ")
                    : "No mapped obstacle returned. Inspect the site for hazards.",
                );
              }
            },
          );
          const weather = async () => {
            try {
              const p = await json(
                "https://api.weather.gov/points/" + here.lat.toFixed(4) + "," + here.lon.toFixed(4),
                signal,
              );
              if (rev !== checkRev || !active) return;
              const props = p.properties || {};
              if (props.timeZone) setZone(props.timeZone, true);
              if (
                !props.forecastHourly ||
                !props.forecastHourly.startsWith("https://api.weather.gov/")
              )
                throw Error("No forecast");
              const d = await json(props.forecastHourly, signal);
              if (rev !== checkRev || !active) return;
              forecast = d.properties?.periods || [];
              updateConditions();
            } catch (e) {
              if (rev !== checkRev || !active) return;
              forecast = null;
              $p("#pf-weather").textContent =
                "NWS forecast unavailable for this location or connection.";
              updateDaylight();
            }
          };
          await Promise.allSettled([check, weather()]);
        }
        function updateDaylight() {
          const el = $p("#pf-daylight");
          if (!spot || !time.value) {
            el.textContent = "";
            return;
          }
          const d = PreflightTime.daylight(time.value.slice(0, 10), zone, spot.lat, spot.lon);
          const fmt = (ms) =>
            new Intl.DateTimeFormat("en-US", {
              timeZone: zone,
              hour: "numeric",
              minute: "2-digit",
            }).format(new Date(ms));
          el.textContent =
            d.sunrise && d.sunset
              ? "Approx. sunrise " + fmt(d.sunrise) + " · sunset " + fmt(d.sunset)
              : "Solar rise/set unavailable or no crossing on this date.";
        }
        function updateConditions() {
          updateDaylight();
          const el = $p("#pf-weather"),
            ms = PreflightTime.toUtc(time.value, zone);
          if (ms === null) {
            el.textContent = "Select a valid local date and time.";
            return;
          }
          if (!forecast) {
            el.textContent = "Forecast unavailable until location data loads.";
            return;
          }
          const p = forecast.find(
            (x) => Date.parse(x.startTime) <= ms && ms < Date.parse(x.endTime),
          );
          if (!p) {
            el.textContent = "Selected time is outside the available hourly forecast.";
            return;
          }
          const rain = p.probabilityOfPrecipitation?.value;
          el.textContent = [
            p.shortForecast,
            p.temperature + "°" + p.temperatureUnit,
            "Wind " + p.windSpeed + " " + p.windDirection,
            Number.isFinite(rain) ? "Precipitation " + rain + "%" : "",
          ]
            .filter(Boolean)
            .join(" · ");
        }
        function selectSpot(p, move = false) {
          if (
            !p ||
            !Number.isFinite(p.lat) ||
            !Number.isFinite(p.lon) ||
            Math.abs(p.lat) > 85.0511 ||
            Math.abs(p.lon) > 180
          )
            return;
          spot = { lat: p.lat, lon: p.lon };
          forecast = null;
          setZone(Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC", false);
          $p("#pf-coordinates").textContent = spot.lat.toFixed(6) + ", " + spot.lon.toFixed(6);
          panel
            .querySelectorAll('section:nth-last-of-type(2) input[type="checkbox"]')
            .forEach((c) => (c.checked = false));
          if (move) {
            center = { ...spot };
            renderMap();
          } else draw();
          checkSpot();
        }
        function readSaved() {
          try {
            const a = JSON.parse(localStorage.getItem("waypointPreflightLocations") || "[]");
            return Array.isArray(a) ? a : [];
          } catch {
            return [];
          }
        }
        function showSaved() {
          const select = $p("#pf-saved");
          select.replaceChildren(new Option("Select a saved location", ""));
          readSaved().forEach((s, i) => {
            if (s && typeof s.name === "string" && Number.isFinite(s.lat) && Number.isFinite(s.lon))
              select.appendChild(new Option(s.name, String(i)));
          });
        }
        $p("#pf-save").onclick = () => {
          const name = $p("#pf-save-name").value.trim();
          if (!spot || !name) {
            $p("#pf-coordinates").textContent = "Choose a spot and enter a location name to save.";
            return;
          }
          try {
            const a = readSaved();
            a.push({ name, ...spot });
            localStorage.setItem("waypointPreflightLocations", JSON.stringify(a));
            $p("#pf-save-name").value = "";
            showSaved();
          } catch {
            $p("#pf-coordinates").textContent = "Location storage is unavailable in this browser.";
          }
        };
        $p("#pf-saved").onchange = (e) => {
          if (e.target.value !== "") selectSpot(readSaved()[Number(e.target.value)], true);
        };
        $p("#pf-center").onclick = () => selectSpot(center);
        $p("#pf-refresh").onclick = () => checkSpot();
        time.addEventListener("change", () => {
          timeEdited = true;
          panel
            .querySelectorAll('section:nth-last-of-type(2) input[type="checkbox"]')
            .forEach((c) => (c.checked = false));
          updateConditions();
        });
        for (const s of switches)
          s.addEventListener("change", () => {
            if (s.dataset.layer === "power") {
              const power = document.getElementById("transmission-toggle");
              if (power) {
                power.checked = s.checked;
                power.dispatchEvent(new Event("change"));
              }
            } else scheduleView();
          });
        const base = tools.querySelector("select");
        base.onchange = () => {
          const b = document.getElementById("maptype");
          b.value = base.value;
          b.dispatchEvent(new Event("change"));
        };
        tools.addEventListener("click", (e) => e.stopPropagation());
        tools.addEventListener("pointerdown", (e) => e.stopPropagation());
        tools.addEventListener("wheel", (e) => e.stopPropagation());
        mapEl.addEventListener(
          "click",
          (e) => {
            if (
              !active ||
              e.target.closest(
                ".pf-map-tools,.pf-feature-popup,.transmission-controls,button,select,dialog,.maptools",
              )
            )
              return;
            if (didPan) {
              didPan = false;
              e.stopImmediatePropagation();
              return;
            }
            e.stopImmediatePropagation();
            const rect = mapEl.getBoundingClientRect(),
              x = e.clientX - rect.left,
              y = e.clientY - rect.top;
            const hits = hitFeatures(x, y),
              location = mapPoint(e);
            if (hits.length) showPopup(hits, x, y, location);
            else {
              closePopup();
              selectSpot(location);
            }
          },
          true,
        );
        function setTab(preflight) {
          if (active === preflight) return;
          if (preflight) {
            const ml = mapEl.querySelector(".ml-view");
            if (ml && !ml.hidden) mapEl.querySelector("[data-back]")?.click();
            const classic = mapEl.querySelector(".view3d-toggle");
            if (classic?.getAttribute("aria-pressed") === "true") classic.click();
          }
          active = preflight;
          document.body.classList.toggle("preflight-active", active);
          closePopup();
          nav
            .querySelectorAll("button")
            .forEach((b) =>
              b.setAttribute(
                "aria-pressed",
                String(b.dataset.tab === (active ? "preflight" : "mission")),
              ),
            );
          const power = document.getElementById("transmission-toggle");
          if (power) {
            power.checked = active ? !!enabled("power") : false;
            power.dispatchEvent(new Event("change"));
          }
          clearTimeout(viewTimer);
          if (viewAbort) viewAbort.abort();
          viewRev++;
          viewKey = "";
          features = {};
          if (!active) {
            if (checkAbort) checkAbort.abort();
            checkRev++;
            overlay.replaceChildren();
          }
          requestAnimationFrame(() => {
            renderMap();
            if (active) {
              base.value = document.getElementById("maptype").value;
              showSaved();
              selectSpot(spot || center);
              scheduleView();
            }
          });
        }
        function openWorkspace(tab) {
          const wasLogs = document.body.classList.contains("logs-active");
          document.body.classList.toggle("logs-active", tab === "logs");
          setTab(tab === "preflight");
          if (wasLogs && tab !== "logs") requestAnimationFrame(() => renderMap());
          nav
            .querySelectorAll("button")
            .forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.tab === tab)));
        }
        nav
          .querySelectorAll("button")
          .forEach((b) => (b.onclick = () => openWorkspace(b.dataset.tab)));
        $p("#pf-plan").onclick = () => {
          if (!spot) return;
          center = { ...spot };
          zoom = Math.max(15, zoom);
          handoffText.textContent =
            "Pre-flight · " +
            (time.value || "Time unset") +
            " " +
            zone +
            " · " +
            spot.lat.toFixed(5) +
            ", " +
            spot.lon.toFixed(5);
          handoff.hidden = false;
          setTab(false);
        };
        const originalRenderMap = renderMap;
        renderMap = function (...args) {
          originalRenderMap.apply(this, args);
          if (active) scheduleView();
        };
        window.addEventListener("resize", () => {
          if (active) scheduleView();
        });
      })();
