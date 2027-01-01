      //script6
      /* Optional transmission-line awareness overlay. Queries only the visible map area. */
      (() => {
        const mapEl = document.getElementById("map");
        const ns = "http://www.w3.org/2000/svg";
        const svg = document.createElementNS(ns, "svg");
        svg.classList.add("transmission-layer");
        svg.setAttribute("aria-hidden", "true");
        mapEl.insertBefore(svg, document.getElementById("route"));
        const controls = document.createElement("details");
        controls.className = "transmission-controls";
        controls.hidden = true;
        controls.innerHTML = `<summary>Map layers</summary>
    <div class="transmission-body">
      <label><input type="checkbox" id="transmission-toggle"> <span class="transmission-swatch"></span> Transmission lines</label>
      <p class="transmission-status" role="status">Layer off</p>
      <p>Mapped overhead transmission corridors. Voltage labels appear where available.</p>
      <p>Coverage and positions may be incomplete or outdated. Distribution lines and wire heights may be missing. Verify hazards on site.</p>
      <p>Source <a href="https://services2.arcgis.com/LYMgRMwHfrWWEg3s/arcgis/rest/services/HIFLD_US_Electric_Power_Transmission_Lines/FeatureServer" target="_blank" rel="noopener noreferrer">HIFLD transmission lines (ArcGIS)</a></p>
    </div>`;
        mapEl.appendChild(controls);
        for (const event of [
          "click",
          "pointerdown",
          "pointermove",
          "pointerup",
          "wheel",
          "dblclick",
        ]) {
          controls.addEventListener(event, (e) => e.stopPropagation());
        }
        const toggle = controls.querySelector("input");
        const status = controls.querySelector(".transmission-status");
        const url =
          "https://services2.arcgis.com/LYMgRMwHfrWWEg3s/arcgis/rest/services/HIFLD_US_Electric_Power_Transmission_Lines/FeatureServer/0/query";
        let features = [],
          timer,
          controller,
          revision = 0,
          lastKey = "";
        // Used by the pre-flight inspector. Coordinates are relative to the map.
        mapEl.transmissionHitTest = (x, y, tolerance = 9) => {
          if (!toggle.checked || zoom < 12) return null;
          let best = null,
            distance = tolerance;
          const world = 256 * 2 ** zoom,
            w = mapEl.clientWidth;
          for (const feature of features) {
            const attr = feature.attributes || {};
            if (
              String(attr.TYPE || "")
                .toUpperCase()
                .includes("UNDERGROUND") ||
              String(attr.STATUS || "")
                .toUpperCase()
                .includes("RETIRED")
            )
              continue;
            for (const path of feature.geometry?.paths || []) {
              let prev = null;
              for (const c of path) {
                if (!Number.isFinite(c[0]) || !Number.isFinite(c[1])) continue;
                const p = screen({ lon: c[0], lat: Math.max(-85.0511, Math.min(85.0511, c[1])) });
                p.x += Math.round((w / 2 - p.x) / world) * world;
                if (prev) {
                  const dx = p.x - prev.x,
                    dy = p.y - prev.y;
                  const t = Math.max(
                    0,
                    Math.min(1, ((x - prev.x) * dx + (y - prev.y) * dy) / (dx * dx + dy * dy || 1)),
                  );
                  const d = Math.hypot(x - prev.x - t * dx, y - prev.y - t * dy);
                  if (d <= distance) {
                    distance = d;
                    best = attr;
                  }
                }
                prev = p;
              }
            }
          }
          return best;
        };
        function drawLines() {
          svg.replaceChildren();
          if (!toggle.checked || zoom < 12) return;
          const w = mapEl.clientWidth,
            h = mapEl.clientHeight;
          svg.setAttribute("viewBox", "0 0 " + w + " " + h);
          const labels = [];
          for (const feature of features) {
            const attr = feature.attributes || {};
            if (
              String(attr.TYPE || "")
                .toUpperCase()
                .includes("UNDERGROUND")
            )
              continue;
            if (
              String(attr.STATUS || "")
                .toUpperCase()
                .includes("RETIRED")
            )
              continue;
            const paths = feature.geometry?.paths || [];
            let d = "",
              best = null;
            const world = 256 * 2 ** zoom;
            for (const path of paths) {
              let previous = null;
              for (const coord of path) {
                if (!Number.isFinite(coord[0]) || !Number.isFinite(coord[1])) continue;
                const p = screen({
                  lon: coord[0],
                  lat: Math.max(-85.0511, Math.min(85.0511, coord[1])),
                });
                p.x += Math.round((w / 2 - p.x) / world) * world;
                d += (previous ? "L" : "M") + p.x.toFixed(1) + "," + p.y.toFixed(1);
                if (previous) {
                  const x = (previous.x + p.x) / 2,
                    y = (previous.y + p.y) / 2;
                  const length = Math.hypot(p.x - previous.x, p.y - previous.y);
                  if (
                    x > 25 &&
                    x < w - 25 &&
                    y > 20 &&
                    y < h - 20 &&
                    (!best || length > best.length)
                  )
                    best = { x, y, length };
                }
                previous = p;
              }
            }
            if (!d) continue;
            const line = document.createElementNS(ns, "path");
            line.setAttribute("d", d);
            line.setAttribute("fill", "none");
            line.setAttribute("stroke", "#c55bff");
            line.setAttribute("stroke-width", "3");
            line.setAttribute("stroke-linejoin", "round");
            line.setAttribute("stroke-linecap", "round");
            svg.appendChild(line);
            const voltage = Number(attr.VOLTAGE);
            if (
              zoom >= 14 &&
              best &&
              !labels.some((p) => Math.abs(p.x - best.x) < 85 && Math.abs(p.y - best.y) < 25)
            ) {
              const label = document.createElementNS(ns, "text");
              label.setAttribute("x", best.x);
              label.setAttribute("y", best.y - 5);
              label.setAttribute("text-anchor", "middle");
              label.setAttribute("font-size", "11");
              label.setAttribute("font-weight", "700");
              label.setAttribute("fill", "#4b0068");
              label.setAttribute("stroke", "#fff");
              label.setAttribute("stroke-width", "3");
              label.setAttribute("paint-order", "stroke");
              label.textContent = voltage > 0 ? voltage + " kV" : "Transmission line";
              svg.appendChild(label);
              labels.push(best);
            }
          }
        }
        function bounds() {
          const c = worldCenter(),
            w = mapEl.clientWidth,
            h = mapEl.clientHeight;
          const nw = unproject(c.x - w / 2, c.y - h / 2),
            se = unproject(c.x + w / 2, c.y + h / 2);
          const span = se.lon - nw.lon;
          const west = ((((nw.lon + 180) % 360) + 360) % 360) - 180;
          const east = west + span;
          const south = Math.max(-85.0511, se.lat),
            north = Math.min(85.0511, nw.lat);
          return east <= 180
            ? [[west, south, east, north]]
            : [
                [west, south, 180, north],
                [-180, south, east - 360, north],
              ];
        }
        async function load(boxes, id) {
          controller = new AbortController();
          status.textContent = "Loading mapped transmission lines…";
          try {
            const results = await Promise.all(
              boxes.map(async (box) => {
                const p = new URLSearchParams({
                  f: "json",
                  where: "1=1",
                  geometry: box.join(","),
                  geometryType: "esriGeometryEnvelope",
                  inSR: "4326",
                  outSR: "4326",
                  spatialRel: "esriSpatialRelIntersects",
                  outFields: "VOLTAGE,VOLT_CLASS,TYPE,STATUS,INFERRED,SOURCEDATE,VAL_DATE",
                  returnGeometry: "true",
                  maxAllowableOffset: String((360 / (256 * 2 ** zoom)) * 0.5),
                });
                const r = await fetch(url + "?" + p, { signal: controller.signal });
                if (!r.ok) throw Error("Service unavailable");
                const data = await r.json();
                if (data.error || !Array.isArray(data.features)) throw Error("Service unavailable");
                return data;
              }),
            );
            if (id !== revision) return;
            features = results.flatMap((r) => r.features);
            drawLines();
            const shown = features.filter(
              (f) =>
                !String(f.attributes?.TYPE || "")
                  .toUpperCase()
                  .includes("UNDERGROUND") &&
                !String(f.attributes?.STATUS || "")
                  .toUpperCase()
                  .includes("RETIRED"),
            ).length;
            status.textContent = results.some((r) => r.exceededTransferLimit)
              ? "Partial results. Zoom in to see more."
              : shown
                ? shown + " mapped line segments in view."
                : "No mapped lines returned. Unmapped lines may still be present.";
          } catch (e) {
            if (id !== revision || e.name === "AbortError") return;
            features = [];
            drawLines();
            lastKey = "";
            status.textContent =
              "Layer unavailable. Check your connection or move the map to retry.";
          }
        }
        function refresh() {
          if (toggle.checked && zoom >= 12) {
            const currentKey = JSON.stringify([zoom, bounds()]);
            if (currentKey === lastKey) {
              drawLines();
              return;
            }
          }
          clearTimeout(timer);
          revision++;
          if (controller) controller.abort();
          if (!toggle.checked) {
            features = [];
            lastKey = "";
            drawLines();
            status.textContent = "Layer off";
            return;
          }
          if (zoom < 12) {
            features = [];
            lastKey = "";
            drawLines();
            status.textContent = "Zoom in to level 12 or closer to load lines.";
            return;
          }
          const boxes = bounds(),
            key = JSON.stringify([zoom, boxes]);
          drawLines();
          if (key === lastKey) return;
          lastKey = key;
          const id = revision;
          status.textContent = "Updating map area…";
          timer = setTimeout(() => load(boxes, id), 500);
        }
        toggle.addEventListener("change", refresh);
        const originalRenderMap = renderMap;
        renderMap = function (...args) {
          originalRenderMap.apply(this, args);
          if (toggle.checked) refresh();
        };
        window.addEventListener("resize", () => {
          if (toggle.checked) refresh();
        });
      })();
