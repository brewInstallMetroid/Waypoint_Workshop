      //script4
      // Optional MapLibre terrain and building viewer. The 2D editor remains authoritative.
      (() => {
        const box = document.getElementById("map"),
          classic = box.querySelector(".view3d-toggle");
        const overlay = document.createElement("div");
        overlay.className = "ml-view";
        overlay.hidden = true;
        overlay.innerHTML = `<div class="ml-canvas"></div><div class="ml-labels"></div>
    <div class="ml-tools"><button data-back>2D editor</button><button data-classic>Classic 3D</button>
    <label><input type="checkbox" data-terrain checked> Terrain</label>
    <label><input type="checkbox" data-buildings checked> Buildings</label>
    <label><input type="checkbox" data-route checked> Flight path</label>
    <label><input type="checkbox" data-sight> POI sight lines</label>
    <label><input type="checkbox" data-labels checked> Numbers</label>
    <select data-base aria-label="3D basemap"><option value="satellite">Satellite</option><option value="map">Street map</option><option value="sectional">FAA Sectional</option></select>
    <button data-fit>Fit mission</button><button data-ref>Set takeoff point</button><button data-auto>First waypoint reference</button></div>
    <div class="ml-status" aria-live="polite"></div>`;
        box.append(overlay);
        const canvas = overlay.querySelector(".ml-canvas"),
          labels = overlay.querySelector(".ml-labels");
        const status = overlay.querySelector(".ml-status"),
          get = (s) => overlay.querySelector(s);
        const check = (s) => get("[data-" + s + "]").checked;
        const launch = document.createElement("button");
        launch.className = "ml-launch";
        launch.textContent = "MapLibre 3D";
        box.append(launch);
        let map = null,
          active = false,
          picking = false,
          reference = null,
          referenceHeight = null,
          refToken = 0,
          referenceKey = "",
          refPending = false;
        let labelNodes = [],
          geometry = null,
          loaded = false,
          tileErrors = new Set();
        try {
          const p = JSON.parse(localStorage.getItem("wwTerrainTakeoff"));
          if (p && Number.isFinite(p.lat) && Number.isFinite(p.lon)) reference = p;
        } catch {}
        function stop(e) {
          e.stopPropagation();
        }
        for (const name of [
          "click",
          "dblclick",
          "pointerdown",
          "wheel",
          "touchstart",
          "contextmenu",
        ])
          overlay.addEventListener(name, stop);
        function message(extra = "") {
          const relative = document.getElementById("heightmode").value === "relativeToStartPoint";
          const preview = !relative
            ? "Ground preview · WGS84 height conversion unavailable"
            : referenceHeight == null
              ? "Ground preview · " +
                (refPending ? "loading takeoff elevation" : "takeoff elevation unavailable")
              : `Approximate 3D preview · Dashed ground track · Reference ${reference ? "set takeoff point" : "first waypoint / map center"} · ${referenceHeight.toFixed(1)} m MSL`;
          status.textContent =
            (picking ? "Click the map at the takeoff location · Esc cancels" : preview) +
            (check("sight") &&
            pts.some((p) => p.poiCenter) &&
            !Number.isFinite(poiElevationMeters())
              ? " · Set POI elevation for 3D sight lines"
              : "") +
            (extra ? " · " + extra : "") +
            (tileErrors.size ? " · Some map sources unavailable" : "");
        }
        function referencePoint() {
          return reference || pts[0] || center;
        }
        function loadReference() {
          const p = referencePoint(),
            key = `${p.lat},${p.lon}`;
          if (key === referenceKey && (referenceHeight != null || refPending)) {
            message();
            return;
          }
          referenceKey = key;
          refPending = true;
          const token = ++refToken;
          referenceHeight = null;
          geometry = null;
          message();
          const z = 14,
            n = 2 ** z,
            q = project(p.lat, p.lon, z),
            tx = Math.floor(q.x / 256),
            ty = Math.floor(q.y / 256);
          const u = q.x / 256 - tx,
            v = q.y / 256 - ty,
            x = ((tx % n) + n) % n;
          const im = new Image();
          im.crossOrigin = "anonymous";
          im.onload = () => {
            if (token !== refToken) return;
            refPending = false;
            try {
              const c = document.createElement("canvas");
              c.width = im.naturalWidth;
              c.height = im.naturalHeight;
              const g = c.getContext("2d", { willReadFrequently: true });
              g.drawImage(im, 0, 0);
              const s = c.width,
                px = Math.min(s - 1, Math.max(0, Math.floor(u * s))),
                py = Math.min(s - 1, Math.max(0, Math.floor(v * s)));
              const d = g.getImageData(px, py, 1, 1).data;
              referenceHeight = d[0] * 256 + d[1] + d[2] / 256 - 32768;
              tileErrors.delete("reference");
              refresh();
              message();
            } catch {
              tileErrors.add("reference");
              message("Elevation reference unavailable");
            }
          };
          im.onerror = () => {
            if (token === refToken) {
              refPending = false;
              tileErrors.add("reference");
              message("Elevation reference unavailable");
            }
          };
          im.src = `https://tiles.mapterhorn.com/${z}/${x}/${ty}.webp`;
        }
        function fit() {
          if (!map) return;
          const list = pts.length ? pts : pois.length ? pois : [center];
          let west = Infinity,
            east = -Infinity,
            south = Infinity,
            north = -Infinity;
          for (const p of list) {
            west = Math.min(west, p.lon);
            east = Math.max(east, p.lon);
            south = Math.min(south, p.lat);
            north = Math.max(north, p.lat);
          }
          if (west === east && south === north)
            map.jumpTo({ center: [west, south], zoom: 16, pitch: 55, bearing: 0 });
          else
            map.fitBounds(
              [
                [west, south],
                [east, north],
              ],
              { padding: 70, maxZoom: 17, duration: 0, pitch: 55, bearing: 0 },
            );
        }
        // Project geographic positions with MapLibre itself, then lift them above the ground track.
        const ns = "http://www.w3.org/2000/svg",
          svg = document.createElementNS(ns, "svg");
        svg.setAttribute("class", "ml-flight-svg");
        svg.setAttribute("aria-label", "Mission flight path");
        overlay.append(svg);
        function svgElement(tag, attrs = {}) {
          const el = document.createElementNS(ns, tag);
          for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
          return el;
        }
        const groundTrack = svgElement("path", {
          fill: "none",
          stroke: "#ffd15a",
          "stroke-width": 2,
          "stroke-dasharray": "5 5",
        });
        const sightTrack = svgElement("path", {
          fill: "none",
          stroke: "#42e0d2",
          "stroke-width": 1.5,
          "stroke-dasharray": "4 4",
        });
        const stems = svgElement("path", {
          fill: "none",
          stroke: "#e8f3f8",
          "stroke-width": 1,
          "stroke-dasharray": "3 3",
        });
        const outline = svgElement("path", {
          fill: "none",
          stroke: "#17232e",
          "stroke-width": 6,
          "stroke-linejoin": "round",
          "stroke-linecap": "round",
        });
        const flightTrack = svgElement("path", {
          fill: "none",
          stroke: "#ff633d",
          "stroke-width": 3,
          "stroke-linejoin": "round",
          "stroke-linecap": "round",
        });
        const markers = svgElement("path", {
          fill: "#168f87",
          stroke: "#fff",
          "stroke-width": 1.5,
        });
        const labelsGroup = svgElement("g");
        svg.append(groundTrack, sightTrack, stems, outline, flightTrack, markers, labelsGroup);
        const heights = new Map();
        let redrawQueued = false;
        function queueFlight() {
          if (!redrawQueued) {
            redrawQueued = true;
            requestAnimationFrame(() => {
              redrawQueued = false;
              drawFlight();
            });
          }
        }
        function groundElevation(p) {
          const z = 14,
            n = 2 ** z,
            q = project(p.lat, p.lon, z),
            tx = Math.floor(q.x / 256),
            ty = Math.floor(q.y / 256),
            x = ((tx % n) + n) % n,
            key = `${z}/${x}/${ty}`;
          if (!heights.has(key)) {
            if (heights.size >= 100) heights.delete(heights.keys().next().value);
            const entry = { data: null, size: 0 };
            heights.set(key, entry);
            const im = new Image();
            im.crossOrigin = "anonymous";
            im.onload = () => {
              try {
                const c = document.createElement("canvas");
                c.width = im.naturalWidth;
                c.height = im.naturalHeight;
                const g = c.getContext("2d", { willReadFrequently: true });
                g.drawImage(im, 0, 0);
                entry.data = g.getImageData(0, 0, c.width, c.height).data;
                entry.size = c.width;
                queueFlight();
              } catch {}
            };
            im.src = `https://tiles.mapterhorn.com/${key}.webp`;
          }
          const e = heights.get(key);
          if (!e.data) return null;
          const u = Math.min(e.size - 1, Math.max(0, Math.floor((q.x / 256 - tx) * e.size))),
            v = Math.min(e.size - 1, Math.max(0, Math.floor((q.y / 256 - ty) * e.size))),
            k = (v * e.size + u) * 4;
          return e.data[k] * 256 + e.data[k + 1] + e.data[k + 2] / 256 - 32768;
        }
        function drawFlight() {
          if (!active || !map) return;
          const w = canvas.clientWidth,
            h = canvas.clientHeight;
          if (!w || !h) return;
          svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
          const relative = document.getElementById("heightmode").value === "relativeToStartPoint";
          const canLift = relative && Number.isFinite(referenceHeight);
          const pitch = (map.getPitch() * Math.PI) / 180,
            zoom = map.getZoom();
          function position(p, alt) {
            if (!p || !Number.isFinite(p.lat) || !Number.isFinite(p.lon)) return null;
            const g = map.project([p.lon, p.lat]);
            if (!Number.isFinite(g.x) || !Number.isFinite(g.y)) return null;
            if (!canLift || !Number.isFinite(alt)) return { ground: g, flight: g };
            const local =
              g.x > -w && g.x < 2 * w && g.y > -h && g.y < 2 * h ? groundElevation(p) : null;
            const above =
              referenceHeight + alt - (Number.isFinite(local) ? local : referenceHeight);
            const units = maplibregl.MercatorCoordinate.fromLngLat([
              p.lon,
              p.lat,
            ]).meterInMercatorCoordinateUnits();
            const perspective = Math.max(
              0.5,
              Math.min(2, 1 / (1 - ((g.y - h / 2) * Math.sin(pitch)) / (1.5 * h))),
            );
            const lift = above * units * 512 * 2 ** zoom * Math.sin(pitch) * perspective;
            return { ground: g, flight: { x: g.x, y: g.y - lift } };
          }
          const points = pts.map((p) => position(p, waypointAltitudeMeters(p)));
          function path(list, field) {
            let d = "",
              started = false;
            for (const v of list) {
              const p = v?.[field];
              if (!p) {
                started = false;
                continue;
              }
              d += (started ? "L" : "M") + p.x.toFixed(1) + " " + p.y.toFixed(1) + " ";
              started = true;
            }
            return d;
          }
          const ground = path(points, "ground"),
            flight = path(points, "flight");
          groundTrack.setAttribute("d", check("route") && canLift ? ground : "");
          outline.setAttribute("d", check("route") ? flight : "");
          flightTrack.setAttribute("d", check("route") ? flight : "");
          let dots = "",
            drops = "",
            sights = "";
          const text = [];
          const stride = Math.max(1, Math.ceil(points.length / 80));
          if (check("route"))
            points.forEach((v, i) => {
              if (!v) return;
              const p = v.flight;
              if (p.x < -20 || p.x > w + 20 || p.y < -20 || p.y > h + 20) return;
              const r = i === selected ? 6 : 4.5;
              dots += `M${p.x - r} ${p.y} a${r} ${r} 0 1 0 ${2 * r} 0 a${r} ${r} 0 1 0 ${-2 * r} 0 `;
              if (canLift && (i % 12 === 0 || i === selected))
                drops += `M${v.ground.x} ${v.ground.y} L${p.x} ${p.y} `;
              if (check("labels") && (i % stride === 0 || i === selected)) {
                const t = svgElement("text", {
                  x: p.x + 7,
                  y: p.y - 7,
                  fill: "#fff",
                  stroke: "#17232e",
                  "stroke-width": 3,
                  "paint-order": "stroke",
                  "font-size": 12,
                  "font-weight": "bold",
                });
                t.textContent = String(i + 1);
                text.push(t);
              }
            });
          if (check("sight"))
            points.forEach((v, i) => {
              if (!v || !pts[i].poiCenter) return;
              const t = position(pts[i].poiCenter, poiElevationMeters());
              if (t) sights += `M${v.flight.x} ${v.flight.y} L${t.flight.x} ${t.flight.y} `;
            });
          markers.setAttribute("d", dots);
          stems.setAttribute("d", drops);
          sightTrack.setAttribute("d", sights);
          labelsGroup.replaceChildren(...text);
        }

        function refresh() {
          geometry = null;
          drawFlight();
          if (map && loaded) map.triggerRepaint();
        }
        function basemap() {
          if (!map || !loaded) return;
          const b = get("[data-base]").value;
          for (const name of ["satellite", "map", "sectional"])
            if (map.getLayer("base-" + name))
              map.setLayoutProperty("base-" + name, "visibility", name === b ? "visible" : "none");
        }
        function layers() {
          if (!map || !loaded) return;
          map.setTerrain(check("terrain") ? { source: "terrain", exaggeration: 1 } : null);
          if (map.getLayer("buildings"))
            map.setLayoutProperty(
              "buildings",
              "visibility",
              check("buildings") ? "visible" : "none",
            );
          refresh();
        }
        function createMap() {
          const attribution = "© Esri and its providers";
          const sources = {
            satellite: {
              type: "raster",
              tiles: [
                "https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
              ],
              tileSize: 256,
              attribution,
            },
            map: {
              type: "raster",
              tiles: [
                "https://services.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}",
              ],
              tileSize: 256,
              attribution,
            },
            sectional: {
              type: "raster",
              tiles: [
                "https://tiles.arcgis.com/tiles/ssFJjBXIUyZDrSYZ/arcgis/rest/services/VFR_Sectional/MapServer/tile/{z}/{y}/{x}",
              ],
              tileSize: 256,
              maxzoom: 12,
              attribution: "FAA VFR Sectional © FAA Aeronautical Information Services",
            },
            terrain: {
              type: "raster-dem",
              tiles: ["https://tiles.mapterhorn.com/{z}/{x}/{y}.webp"],
              tileSize: 512,
              encoding: "terrarium",
              maxzoom: 15,
              attribution: '<a href="https://mapterhorn.com/attribution/">© Mapterhorn</a>',
            },
            buildings: { type: "vector", url: "https://tiles.openfreemap.org/planet" },
          };
          map = new maplibregl.Map({
            container: canvas,
            center: [center.lon, center.lat],
            zoom: 16,
            pitch: 55,
            maxPitch: 75,
            attributionControl: true,
            style: {
              version: 8,
              sources,
              layers: [
                ...["satellite", "map", "sectional"].map((n) => ({
                  id: "base-" + n,
                  type: "raster",
                  source: n,
                  layout: { visibility: n === get("[data-base]").value ? "visible" : "none" },
                })),
                {
                  id: "buildings",
                  type: "fill-extrusion",
                  source: "buildings",
                  "source-layer": "building",
                  minzoom: 15,
                  filter: ["!=", ["get", "hide_3d"], true],
                  paint: {
                    "fill-extrusion-color": "#a9b5bd",
                    "fill-extrusion-height": ["coalesce", ["get", "render_height"], 0],
                    "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0],
                    "fill-extrusion-opacity": 0.85,
                  },
                },
              ],
              terrain: { source: "terrain", exaggeration: 1 },
            },
          });
          map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), "top-right");
          map.on("render", drawFlight);
          map.on("style.load", () => {
            loaded = true;
            layers();
            basemap();
            fit();
            loadReference();
          });
          map.on("error", (e) => {
            const id = e.sourceId || "map";
            tileErrors.add(id);
            message();
          });
          map.on("sourcedata", (e) => {
            if (e.isSourceLoaded && tileErrors.delete(e.sourceId)) message();
          });
          map.on("click", (e) => {
            if (!picking) return;
            picking = false;
            reference = { lat: e.lngLat.lat, lon: e.lngLat.lng };
            try {
              localStorage.setItem("wwTerrainTakeoff", JSON.stringify(reference));
            } catch {}
            loadReference();
          });
        }
        function close() {
          active = false;
          picking = false;
          refToken++;
          refPending = false;
          overlay.hidden = true;
          launch.hidden = false;
          classic.hidden = false;
          labels.style.display = "none";
          if (map) {
            map.remove();
            map = null;
          }
          loaded = false;
          referenceHeight = null;
          geometry = null;
          tileErrors.clear();
        }
        launch.onclick = (e) => {
          e.stopPropagation();
          document.dispatchEvent(new Event("waypoint:close-classic-3d"));
          active = true;
          overlay.hidden = false;
          launch.hidden = true;
          classic.hidden = true;
          try {
            const p = JSON.parse(localStorage.getItem("wwTerrainTakeoff"));
            reference = p && Number.isFinite(p.lat) && Number.isFinite(p.lon) ? p : null;
          } catch {
            reference = null;
          }
          get("[data-base]").value = baseMap;
          try {
            if (!map) createMap();
            else {
              basemap();
              layers();
              fit();
              loadReference();
            }
            requestAnimationFrame(() => map?.resize());
          } catch (err) {
            close();
            alert("MapLibre 3D could not start. Classic 3D remains available. " + err.message);
          }
        };
        get("[data-back]").onclick = close;
        get("[data-classic]").onclick = () => {
          close();
          classic.click();
        };
        get("[data-fit]").onclick = fit;
        get("[data-base]").onchange = basemap;
        get("[data-terrain]").onchange = layers;
        get("[data-buildings]").onchange = layers;
        for (const name of ["route", "sight", "labels"])
          get("[data-" + name + "]").onchange = refresh;
        get("[data-ref]").onclick = () => {
          picking = true;
          message();
        };
        get("[data-auto]").onclick = () => {
          picking = false;
          reference = null;
          try {
            localStorage.removeItem("wwTerrainTakeoff");
          } catch {}
          loadReference();
        };
        document.addEventListener("keydown", (e) => {
          if (e.key === "Escape" && picking) {
            picking = false;
            message();
          }
        });
        document.addEventListener("input", () => {
          if (active) refresh();
        });
        document.addEventListener("change", () => {
          if (active) {
            refresh();
            message();
          }
        });
        const originalRender = render;
        render = function (...args) {
          const r = originalRender.apply(this, args);
          if (active) {
            refresh();
            loadReference();
          }
          return r;
        };
      })();
