// Functions used by the application. Loaded before app.js.

      function readStartupMapView() {
        try {
          const v = JSON.parse(localStorage.getItem("waypointStartupView") || "null");
          if (
            v &&
            Number.isFinite(v.lat) &&
            Number.isFinite(v.lon) &&
            Number.isFinite(v.zoom) &&
            Math.abs(v.lat) <= 90 &&
            Math.abs(v.lon) <= 180
          )
            return { lat: v.lat, lon: v.lon, zoom: Math.max(2, Math.min(19, v.zoom)) };
        } catch {}
        return { lat: 41.3098, lon: -96.1287, zoom: 16 };
      }

      function project(lat, lon, z = zoom) {
        const n = 2 ** z,
          x = ((lon + 180) / 360) * n,
          y = ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n;
        return { x: x * 256, y: y * 256 };
      }

      function unproject(x, y, z = zoom) {
        const n = 2 ** z,
          lon = (x / 256 / n) * 360 - 180,
          lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / 256 / n))) * 180) / Math.PI;
        return { lat, lon };
      }

      function worldCenter() {
        return project(center.lat, center.lon);
      }

      function renderMap(autoRetry = false) {
        const w = map.clientWidth,
          h = map.clientHeight;
        if (w < 1 || h < 1) return;
        map.dataset.renderSize = w + "x" + h;
        if (!autoRetry) map.dataset.tileRetry = "0";
        const c = worldCenter(),
          left = c.x - w / 2,
          top = c.y - h / 2,
          tx = Math.floor(left / 256),
          ty = Math.floor(top / 256),
          nx = Math.ceil(w / 256) + 2,
          ny = Math.ceil(h / 256) + 2;
        tiles.innerHTML = "";
        let failed = 0,
          loaded = 0,
          totalTiles = 0,
          seq = Date.now() + Math.random();
        map.dataset.tilesSeq = seq;
        $("#maperror").style.display = "none";
        for (let iy = ty; iy < ty + ny; iy++)
          for (let ix = tx; ix < tx + nx; ix++) {
            const im = document.createElement("img");
            im.className = "tile";
            im.draggable = false;
            im.style.left = ix * 256 - left + "px";
            im.style.top = iy * 256 - top + "px";
            const n = 2 ** zoom;
            let xx = ((ix % n) + n) % n;
            if (iy >= 0 && iy < n) {
              totalTiles++;
              im.onload = () => {
                if (map.dataset.tilesSeq == seq) {
                  loaded++;
                  $("#maperror").style.display = "none";
                }
              };
              im.onerror = () => {
                failed++;
                if (failed > 2 && map.dataset.tilesSeq == seq)
                  $("#maperror").style.display = "block";
              };
              im.src =
                baseMap === "satellite"
                  ? `https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${zoom}/${iy}/${xx}`
                  : baseMap === "map"
                    ? `https://services.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/${zoom}/${iy}/${xx}`
                    : `https://tiles.arcgis.com/tiles/ssFJjBXIUyZDrSYZ/arcgis/rest/services/VFR_Sectional/MapServer/tile/${zoom}/${iy}/${xx}`;
            }
            tiles.append(im);
          }
        setTimeout(() => {
          if (
            map.dataset.tilesSeq == seq &&
            loaded < totalTiles * 0.5 &&
            map.dataset.tileRetry !== "1"
          ) {
            map.dataset.tileRetry = "1";
            renderMap(true);
          }
        }, 1800);
        renderPoints();
      }

      function screen(p) {
        const c = worldCenter(),
          r = map.getBoundingClientRect(),
          q = project(p.lat, p.lon);
        return { x: q.x - c.x + r.width / 2, y: q.y - c.y + r.height / 2 };
      }

      function mapPoint(e) {
        const r = map.getBoundingClientRect(),
          c = worldCenter();
        return unproject(
          c.x + e.clientX - r.left - r.width / 2,
          c.y + e.clientY - r.top - r.height / 2,
        );
      }

      function setMode(m) {
        mode = m;
        draw = [];
        if (m === "centerline") activeCenterline = -1;
        else if (m !== "select") activeCenterline = -1;
        else if (activeCenterline < 0 && Object.keys(centerlines).length)
          activeCenterline = Number(Object.keys(centerlines).at(-1));
        if (m === "select" && centerlines[activeCenterline])
          $("#centerlineOffset").value = (
            centerlines[activeCenterline].offset / ($("#units").value === "imperial" ? 0.3048 : 1)
          ).toFixed(2);
        document
          .querySelectorAll(".maptools [data-mode]")
          .forEach((b) => b.classList.toggle("active", b.dataset.mode === m));
        $("#hint").textContent =
          m === "centerline"
            ? "Click centerline vertices; double-click or press Enter to finish"
            : m === "polygon"
              ? "Click corners; double-click to close the area"
              : m === "rectangle"
                ? "Click two opposite corners to draw a rectangle"
                : m === "poi"
                  ? "Click to place a POI; drag a blue circle handle to set its radius"
                  : m === "select"
                    ? "Drag waypoint, polygon, rectangle, or POI handles to edit"
                    : "Click the map to add waypoints · drag to pan · wheel to zoom";
        syncCenterlineControls();
        renderPoints();
      }

      function scheduleInitialMapRender() {
        if (mapStartupFrame) return;
        mapStartupFrame = requestAnimationFrame(() => {
          mapStartupFrame = 0;
          const w = map.clientWidth,
            h = map.clientHeight;
          if (w < 1 || h < 1) return;
          if (map.dataset.renderSize === w + "x" + h && tiles.children.length) return;
          renderMap();
        });
      }

      function initMapInteractions() {
        map.addEventListener("click", (e) => { //CDT
          if (deleting) {
            return;
          }
          if (didPan) {
            didPan = false;
            return;
          }
          if (e.target.closest(".point,.poi,.poi-radius,.maptools,.area-handle,dialog")) return;
          const q = mapPoint(e);
          if (mode === "select") return;
          if (mode === "poi") {
            saveState();
            pois.push({ ...q, radius: 50 });
            render();
            return;
          }
          if (mode === "rectangle") {
            if (!draw.length) {
              draw = [q];
              $("#hint").textContent = "Click the opposite corner";
            } else {
              const a = draw[0];
              saveState();
              areas.push([a, { lat: a.lat, lon: q.lon }, q, { lat: q.lat, lon: a.lon }]);
              areaKinds.push("rectangle");
              draw = [];
              $("#hint").textContent = "Drag a blue corner or edge handle to reshape";
              render();
            }
            return;
          }
          if (mode === "centerline") {
            if (e.detail === 2) {
              finishCenterline();
              return;
            }
            draw.push(q);
            renderPoints();
            return;
          }
          if (mode === "polygon") {
            if (e.detail === 2) {
              finishArea();
              return;
            }
            draw.push(q);
            renderPoints();
            return;
          }
          saveState();
          pts.push(q);
          selected = pts.length - 1;
          render();
        });
        tiles.addEventListener("pointerdown", (e) => {
          drag = { x: e.clientX, y: e.clientY, c: { ...center } };
          didPan = false;
          tiles.setPointerCapture(e.pointerId);
          tiles.classList.add("drag");
        });
        tiles.addEventListener("pointermove", (e) => {
          if (!drag) return;
          if (Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y) > 5) didPan = true;
          const c = project(drag.c.lat, drag.c.lon);
          center = unproject(c.x - (e.clientX - drag.x), c.y - (e.clientY - drag.y));
          renderMap();
        });
        tiles.addEventListener("pointerup", () => {
          drag = null;
          tiles.classList.remove("drag");
        });
        map.addEventListener(
          "wheel",
          (e) => {
            e.preventDefault();
            zoom =
              baseMap === "sectional"
                ? Math.max(8, Math.min(12, zoom + (e.deltaY < 0 ? 1 : -1)))
                : Math.max(2, Math.min(19, zoom + (e.deltaY < 0 ? 1 : -1)));
            renderMap();
          },
          { passive: false },
        );
        window.addEventListener("resize", renderMap);
        document
          .querySelectorAll(".maptools [data-mode]")
          .forEach((b) => (b.onclick = () => setMode(b.dataset.mode)));
        $("#maptype").onchange = () => {
          baseMap = $("#maptype").value;
          if (baseMap === "sectional") zoom = Math.max(8, Math.min(12, zoom));
          $("#attribution").textContent =
            baseMap === "sectional"
              ? "FAA VFR Sectional © FAA Aeronautical Information Services · check chart effective date"
              : "Map imagery and basemap © Esri and its providers";
          renderMap();
        };
        map.addEventListener("pointerdown", (e) => {
          const p = e.target.closest(".poi"),
            r = e.target.closest(".poi-radius"),
            h = e.target.closest(".area-handle");
          if (!p && !r && !h) return;
          if (h && h.dataset.kind.startsWith("centerline-")) {
            activeCenterline = Number(h.dataset.area);
            $("#centerlineOffset").value = (
              centerlines[activeCenterline].offset / ($("#units").value === "imperial" ? 0.3048 : 1)
            ).toFixed(2);
            syncCenterlineControls();
          }
          e.preventDefault();
          e.stopPropagation();
          saveState();
          resizeDrag = p
            ? { kind: "poi", poi: Number(p.dataset.poi) }
            : r
              ? { kind: "poi-radius", poi: Number(r.dataset.poiRadius) }
              : {
                  area: Number(h.dataset.area),
                  handle: Number(h.dataset.handle),
                  kind: h.dataset.kind,
                };
          didPan = true;
        });
        document.addEventListener("pointermove", (e) => {
          if (!resizeDrag) return;
          const q = mapPoint(e),
            { area: ai, handle: i, kind } = resizeDrag;
          if (kind === "poi") {
            const p = pois[resizeDrag.poi];
            pois[resizeDrag.poi] = { ...p, lat: q.lat, lon: q.lon };
            updateLinkedPoiOrbit(resizeDrag.poi);
            updatePoiAimStatus();
            renderPoints();
            return;
          }
          if (kind === "poi-radius") {
            const p = pois[resizeDrag.poi],
              dy = (q.lat - p.lat) * 110574,
              dx = (q.lon - p.lon) * 111320 * Math.cos((p.lat * Math.PI) / 180);
            p.radius = Math.max(1, Math.hypot(dx, dy));
            updateLinkedPoiOrbit(resizeDrag.poi);
            updatePoiAimStatus();
            renderPoints();
            return;
          }
          if (kind === "centerline-vertex" || kind === "centerline-mid") {
            dragCenterline(q, resizeDrag);
            return;
          }
          const a = areas[ai];
          if (!a) return;
          if (kind === "polygon-corner") {
            a[i] = q;
          } else if (kind === "polygon-edge") {
            a.splice(i + 1, 0, q);
            resizeDrag.handle = i + 1;
            resizeDrag.kind = "polygon-corner";
          } else if (kind === "corner") {
            a[i] = q;
            if (i === 0) {
              a[1].lat = q.lat;
              a[3].lon = q.lon;
            } else if (i === 1) {
              a[0].lat = q.lat;
              a[2].lon = q.lon;
            } else if (i === 2) {
              a[1].lon = q.lon;
              a[3].lat = q.lat;
            } else {
              a[0].lon = q.lon;
              a[2].lat = q.lat;
            }
          } else if (i === 0) {
            a[0].lat = q.lat;
            a[1].lat = q.lat;
          } else if (i === 1) {
            a[1].lon = q.lon;
            a[2].lon = q.lon;
          } else if (i === 2) {
            a[2].lat = q.lat;
            a[3].lat = q.lat;
          } else {
            a[3].lon = q.lon;
            a[0].lon = q.lon;
          }
          renderPoints();
        });
        document.addEventListener("pointerup", () => {
          resizeDrag = null;
          if (didPan) setTimeout(() => (didPan = false), 0);
        });
      }
