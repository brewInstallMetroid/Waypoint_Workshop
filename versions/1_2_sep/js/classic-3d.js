      //script2
      // Local, dependency-free orthographic mission preview.
      (() => {
        const mapBox = document.getElementById("map");
        const toggle = document.createElement("button");
        toggle.type = "button";
        toggle.textContent = "Classic 3D";
        toggle.className = "view3d-toggle";
        mapBox.append(toggle);
        const panel = document.createElement("div");
        panel.className = "view3d-panel";
        panel.hidden = true;
        panel.innerHTML = `<canvas aria-label="Three-dimensional mission preview"></canvas>
    <div class="view3d-tools"><button type="button" data-reset>Reset view</button>
    <label><input type="checkbox" data-sight checked> POI sight lines</label>
    <label><input type="checkbox" data-labels checked> Numbers</label>
    <label><input type="checkbox" data-terrain checked> Terrain</label>
    <button type="button" data-takeoff>Set takeoff point</button>
    <button type="button" data-auto-reference>Use first waypoint</button>
    <a href="https://mapterhorn.com/attribution/" target="_blank" rel="noopener">Terrain credits</a></div>
    <div class="view3d-note">Drag to rotate and tilt · wheel to zoom</div>
    <div class="view3d-status" aria-live="polite"></div>`;
        mapBox.append(panel);
        const canvas = panel.querySelector("canvas"),
          ctx = canvas.getContext("2d");
        const status = panel.querySelector(".view3d-status");
        let active = false,
          yaw = 0,
          elevation = 35,
          zoomFactor = 1,
          pointer = null,
          frame = 0;
        const cache = new Map();
        const demCache = new Map();
        let takeoff = null;
        try {
          const p = JSON.parse(localStorage.getItem("wwTerrainTakeoff"));
          if (p && Number.isFinite(p.lat) && Number.isFinite(p.lon)) takeoff = p;
        } catch {}
        const rad = (n) => (n * Math.PI) / 180;
        function schedule() {
          if (active && !frame)
            frame = requestAnimationFrame(() => {
              frame = 0;
              if (active) drawView();
            });
        }
        function reset() {
          yaw = 0;
          elevation = 35;
          zoomFactor = 1;
          schedule();
        }
        function setActive(value) {
          active = value;
          panel.hidden = !value;
          toggle.textContent = value ? "2D view" : "Classic 3D";
          toggle.setAttribute("aria-pressed", String(value));
          if (value) {
            reset();
            schedule();
          } else {
            requestAnimationFrame(() => renderMap());
          }
        }
        toggle.onclick = (e) => {
          e.stopPropagation();
          setActive(!active);
        };
        document.addEventListener("waypoint:close-classic-3d", () => {
          if (active) setActive(false);
        });
        panel.querySelector("[data-reset]").onclick = reset;
        panel.querySelector("[data-auto-reference]").onclick = () => {
          takeoff = null;
          try {
            localStorage.removeItem("wwTerrainTakeoff");
          } catch {}
          schedule();
        };
        panel.querySelectorAll("input").forEach((el) => el.addEventListener("change", schedule));
        panel.querySelector("[data-takeoff]").onclick = () => {
          setActive(false);
          const hint = document.getElementById("hint"),
            previous = hint.textContent;
          hint.textContent =
            "Click the map at the actual takeoff location to set the terrain reference. Esc cancels.";
          const pick = (e) => {
            if (e.target.closest(".maptools,.view3d-toggle,dialog,.hint") || didPan) return;
            e.preventDefault();
            e.stopImmediatePropagation();
            takeoff = mapPoint(e);
            try {
              localStorage.setItem("wwTerrainTakeoff", JSON.stringify(takeoff));
            } catch {}
            cleanup();
            setActive(true);
          };
          const key = (e) => {
            if (e.key === "Escape") cleanup();
          };
          function cleanup() {
            mapBox.removeEventListener("click", pick, true);
            toggle.removeEventListener("click", cleanup, true);
            document.removeEventListener("keydown", key);
            hint.textContent = previous;
          }
          mapBox.addEventListener("click", pick, true); //CDT
          document.addEventListener("keydown", key);
          toggle.addEventListener("click", cleanup, true);
        };
        panel.addEventListener("pointerdown", (e) => {
          e.stopPropagation();
          if (e.target !== canvas) return;
          pointer = { id: e.pointerId, x: e.clientX, y: e.clientY };
          canvas.setPointerCapture(e.pointerId);
        });
        canvas.addEventListener("pointermove", (e) => {
          if (!pointer || pointer.id !== e.pointerId) return;
          yaw += (e.clientX - pointer.x) * 0.45;
          elevation = Math.max(10, Math.min(85, elevation + (e.clientY - pointer.y) * 0.35));
          pointer.x = e.clientX;
          pointer.y = e.clientY;
          schedule();
        });
        const endDrag = () => {
          pointer = null;
        };
        canvas.addEventListener("pointerup", endDrag);
        canvas.addEventListener("pointercancel", endDrag);
        panel.addEventListener("click", (e) => e.stopPropagation());
        panel.addEventListener(
          "wheel",
          (e) => {
            e.preventDefault();
            e.stopPropagation();
            zoomFactor = Math.max(0.25, Math.min(8, zoomFactor * Math.exp(-e.deltaY * 0.0015)));
            schedule();
          },
          { passive: false },
        );
        function tileImage(z, x, y) {
          const n = 2 ** z;
          if (y < 0 || y >= n) return null;
          x = ((x % n) + n) % n;
          const key = `${baseMap}/${z}/${y}/${x}`;
          if (!cache.has(key)) {
            if (cache.size > 160) cache.delete(cache.keys().next().value);
            const image = new Image();
            image.onload = schedule;
            image.onerror = schedule;
            cache.set(key, image);
            image.src =
              baseMap === "satellite"
                ? `https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`
                : baseMap === "map"
                  ? `https://services.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/${z}/${y}/${x}`
                  : `https://tiles.arcgis.com/tiles/ssFJjBXIUyZDrSYZ/arcgis/rest/services/VFR_Sectional/MapServer/tile/${z}/${y}/${x}`;
          }
          return cache.get(key);
        }
        function demTile(z, x, y) {
          const n = 2 ** z;
          if (y < 0 || y >= n) return null;
          x = ((x % n) + n) % n;
          const key = `${z}/${x}/${y}`;
          if (!demCache.has(key)) {
            if (demCache.size > 180) demCache.delete(demCache.keys().next().value);
            const entry = { data: null, size: 0, failed: false };
            demCache.set(key, entry);
            const image = new Image();
            image.crossOrigin = "anonymous";
            image.onload = () => {
              try {
                const c = document.createElement("canvas");
                c.width = image.naturalWidth;
                c.height = image.naturalHeight;
                const g = c.getContext("2d", { willReadFrequently: true });
                g.drawImage(image, 0, 0);
                entry.data = g.getImageData(0, 0, c.width, c.height).data;
                entry.size = c.width;
              } catch {
                entry.failed = true;
              }
              schedule();
            };
            image.onerror = () => {
              entry.failed = true;
              schedule();
            };
            image.src = `https://tiles.mapterhorn.com/${key}.webp`;
          }
          return demCache.get(key);
        }
        function sampleDem(tile, u, v) {
          if (!tile?.data) return null;
          const s = tile.size,
            x = Math.max(0, Math.min(s - 1, u * s - 0.5)),
            y = Math.max(0, Math.min(s - 1, v * s - 0.5));
          const x0 = Math.floor(x),
            y0 = Math.floor(y),
            x1 = Math.min(s - 1, x0 + 1),
            y1 = Math.min(s - 1, y0 + 1);
          const value = (a, b) => {
            const k = (b * s + a) * 4,
              d = tile.data;
            return d[k] * 256 + d[k + 1] + d[k + 2] / 256 - 32768;
          };
          const fx = x - x0,
            fy = y - y0;
          return (
            (value(x0, y0) * (1 - fx) + value(x1, y0) * fx) * (1 - fy) +
            (value(x0, y1) * (1 - fx) + value(x1, y1) * fx) * fy
          );
        }
        function elevationAt(p, z) {
          const q = project(p.lat, p.lon, z),
            x = q.x / 256,
            y = q.y / 256;
          return sampleDem(
            demTile(z, Math.floor(x), Math.floor(y)),
            x - Math.floor(x),
            y - Math.floor(y),
          );
        }
        function drawView() {
          const w = panel.clientWidth,
            h = panel.clientHeight;
          if (!w || !h) return;
          const dpr = Math.min(2, window.devicePixelRatio || 1);
          canvas.width = Math.round(w * dpr);
          canvas.height = Math.round(h * dpr);
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.fillStyle = "#14232e";
          ctx.fillRect(0, 0, w, h);
          const locations = pts.length ? pts : pois.length ? pois : [center];
          // Use Web Mercator for tile alignment and a local scale for relative heights.
          const anchor = locations.reduce(
            (a, p) => ({
              lat: a.lat + p.lat / locations.length,
              lon: a.lon + p.lon / locations.length,
            }),
            { lat: 0, lon: 0 },
          );
          const origin = project(anchor.lat, anchor.lon, 0);
          const metersPerPixel =
            (2 * Math.PI * 6378137 * Math.max(0.01, Math.cos(rad(anchor.lat)))) / 256;
          function ground(p) {
            const q = project(p.lat, p.lon, 0);
            let dx = q.x - origin.x;
            if (dx > 128) dx -= 256;
            if (dx < -128) dx += 256;
            return { x: dx * metersPerPixel, y: (q.y - origin.y) * metersPerPixel, z: 0 };
          }
          const world = pts.map((p) => ({
            ...ground(p),
            z: Number.isFinite(waypointAltitudeMeters(p)) ? waypointAltitudeMeters(p) : 0,
          }));
          const targets = pts
            .filter((p) => p.poiCenter)
            .map((p) => ({
              ...ground(p.poiCenter),
              z: Number.isFinite(poiElevationMeters()) ? poiElevationMeters() : 0,
            }));
          const ext = [...world, ...targets, { x: 0, y: 0, z: 0 }];
          const radius = Math.max(20, ...ext.map((p) => Math.hypot(p.x, p.y)));
          const maxHeight = Math.max(0, ...ext.map((p) => p.z));
          const scale =
            Math.min((w * 0.36) / radius, (h * 0.32) / (radius + maxHeight * 0.65)) * zoomFactor;
          const cy = Math.cos(rad(yaw)),
            sy = Math.sin(rad(yaw)),
            se = Math.sin(rad(elevation)),
            ce = Math.cos(rad(elevation));
          function project3(p) {
            return {
              x: w / 2 + (p.x * cy - p.y * sy) * scale,
              y: h * 0.55 + ((p.x * sy + p.y * cy) * se - p.z * ce) * scale,
            };
          }
          function line(a, b, color, width, dash = []) {
            const p = project3(a),
              q = project3(b);
            ctx.beginPath();
            ctx.setLineDash(dash);
            ctx.moveTo(p.x, p.y);
            ctx.lineTo(q.x, q.y);
            ctx.strokeStyle = color;
            ctx.lineWidth = width;
            ctx.stroke();
            ctx.setLineDash([]);
          }
          // Select a tile level that covers the mission with a small surrounding ground area.
          const z = Math.max(
            0,
            Math.min(
              baseMap === "sectional" ? 13 : 19,
              Math.floor(Math.log2((256 * metersPerPixel) / Math.max(radius * 0.7, 10))),
            ),
          );
          const factor = 2 ** z,
            tileCenterX = (origin.x * factor) / 256,
            tileCenterY = (origin.y * factor) / 256;
          const terrainEnabled = panel.querySelector("[data-terrain]").checked;
          const demZ = Math.min(15, z),
            referencePoint = takeoff || locations[0];
          const referenceHeight = terrainEnabled ? elevationAt(referencePoint, demZ) : null;
          const reliefReady = terrainEnabled && Number.isFinite(referenceHeight);
          let loaded = 0,
            terrainTiles = 0,
            missingTerrain = false;
          const faces = [];
          const depth = (x, y, z) => (x * sy + y * cy) * ce + z * se;
          function terrainHeight(x, y) {
            if (!reliefReady) return 0;
            const n = 2 ** demZ,
              gx = x * n,
              gy = y * n;
            const h = sampleDem(
              demTile(demZ, Math.floor(gx), Math.floor(gy)),
              gx - Math.floor(gx),
              gy - Math.floor(gy),
            );
            return Number.isFinite(h) ? h - referenceHeight : 0;
          }
          function triangle(im, uv, screen, shade) {
            const [a, b, c] = uv,
              [p, q, r] = screen,
              det = (b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y);
            if (!det) return;
            const m11 = ((q.x - p.x) * (c.y - a.y) - (r.x - p.x) * (b.y - a.y)) / det;
            const m12 = ((q.y - p.y) * (c.y - a.y) - (r.y - p.y) * (b.y - a.y)) / det;
            const m21 = ((r.x - p.x) * (b.x - a.x) - (q.x - p.x) * (c.x - a.x)) / det;
            const m22 = ((r.y - p.y) * (b.x - a.x) - (q.y - p.y) * (c.x - a.x)) / det;
            ctx.save();
            ctx.beginPath();
            ctx.moveTo(p.x, p.y);
            ctx.lineTo(q.x, q.y);
            ctx.lineTo(r.x, r.y);
            ctx.closePath();
            if (im) {
              ctx.save();
              ctx.clip();
              ctx.transform(
                m11,
                m12,
                m21,
                m22,
                p.x - m11 * a.x - m21 * a.y,
                p.y - m12 * a.x - m22 * a.y,
              );
              ctx.drawImage(im, 0, 0, 256, 256);
              ctx.restore();
            } else {
              ctx.fillStyle = `hsl(170 19% ${Math.max(18, Math.min(43, shade))}%)`;
              ctx.fill();
            }
            ctx.restore();
          }
          for (let ty = Math.floor(tileCenterY) - 3; ty <= Math.floor(tileCenterY) + 3; ty++) {
            for (let tx = Math.floor(tileCenterX) - 3; tx <= Math.floor(tileCenterX) + 3; tx++) {
              const image = tileImage(z, tx, ty),
                im = image && image.complete && image.naturalWidth ? image : null;
              if (im) loaded++;
              const tileMeters = (256 * metersPerPixel) / factor;
              const x = ((tx * 256) / factor - origin.x) * metersPerPixel,
                y = ((ty * 256) / factor - origin.y) * metersPerPixel;
              if (reliefReady) {
                const subdivisions = 6,
                  vertices = [];
                let complete = true;
                for (let j = 0; j <= subdivisions; j++) {
                  const row = [];
                  for (let i = 0; i <= subdivisions; i++) {
                    const u = i / subdivisions,
                      v = j / subdivisions,
                      n = 2 ** demZ,
                      dx = ((tx + u) / factor) * n,
                      dy = ((ty + v) / factor) * n;
                    const h = sampleDem(
                      demTile(demZ, Math.floor(dx), Math.floor(dy)),
                      dx - Math.floor(dx),
                      dy - Math.floor(dy),
                    );
                    if (!Number.isFinite(h)) complete = false;
                    const vertex = {
                      x: x + u * tileMeters,
                      y: y + v * tileMeters,
                      z: Number.isFinite(h) ? h - referenceHeight : 0,
                    };
                    row.push({
                      uv: { x: u * 256, y: v * 256 },
                      p: project3(vertex),
                      h,
                      depth: depth(vertex.x, vertex.y, vertex.z),
                    });
                  }
                  vertices.push(row);
                }
                if (!complete) missingTerrain = true;
                else terrainTiles++;
                for (let j = 0; j < subdivisions; j++)
                  for (let i = 0; i < subdivisions; i++) {
                    const a = vertices[j][i],
                      b = vertices[j][i + 1],
                      c = vertices[j + 1][i],
                      d = vertices[j + 1][i + 1];
                    const shade =
                      30 +
                      (Number.isFinite(a.h) && Number.isFinite(d.h)
                        ? ((a.h - d.h) / tileMeters) * subdivisions * 12
                        : 0);
                    faces.push({
                      im,
                      uv: [a.uv, b.uv, c.uv],
                      p: [a.p, b.p, c.p],
                      shade,
                      depth: (a.depth + b.depth + c.depth) / 3,
                    });
                    faces.push({
                      im,
                      uv: [b.uv, d.uv, c.uv],
                      p: [b.p, d.p, c.p],
                      shade,
                      depth: (b.depth + d.depth + c.depth) / 3,
                    });
                  }
                continue;
              }
              if (!im) continue;
              const a = project3({ x, y, z: 0 }),
                b = project3({ x: x + tileMeters, y, z: 0 }),
                c = project3({ x, y: y + tileMeters, z: 0 });
              ctx.save();
              ctx.setTransform(
                (dpr * (b.x - a.x)) / 256,
                (dpr * (b.y - a.y)) / 256,
                (dpr * (c.x - a.x)) / 256,
                (dpr * (c.y - a.y)) / 256,
                dpr * a.x,
                dpr * a.y,
              );
              ctx.drawImage(im, 0, 0, 256.5, 256.5);
              ctx.restore();
            }
          }
          faces.sort((a, b) => a.depth - b.depth);
          for (const f of faces) triangle(f.im, f.uv, f.p, f.shade);
          // Ground grid remains useful when imagery is unavailable.
          if (!loaded && !terrainTiles) {
            const grid = 10 ** Math.floor(Math.log10(radius / 2));
            for (let i = -6; i <= 6; i++) {
              line(
                { x: i * grid, y: -6 * grid, z: 0 },
                { x: i * grid, y: 6 * grid, z: 0 },
                "#35505e",
                1,
              );
              line(
                { x: -6 * grid, y: i * grid, z: 0 },
                { x: 6 * grid, y: i * grid, z: 0 },
                "#35505e",
                1,
              );
            }
          }
          if (panel.querySelector("[data-sight]").checked) {
            const stride = Math.max(1, Math.ceil(pts.length / 32));
            for (let i = 0; i < pts.length; i += stride)
              if (pts[i].poiCenter) {
                const p = pts[i],
                  target = {
                    ...ground(p.poiCenter),
                    z: Number.isFinite(poiElevationMeters()) ? poiElevationMeters() : 0,
                  };
                line(world[i], target, "#65e7dcaa", 1.4, [5, 4]);
                const q = project3(target);
                ctx.fillStyle = "#ffcb62";
                ctx.beginPath();
                ctx.arc(q.x, q.y, 4, 0, Math.PI * 2);
                ctx.fill();
              }
          }
          for (let i = 0; i < world.length; i++) {
            if (i) line(world[i - 1], world[i], "#ff7043", 3);
            const p = world[i],
              groundZ = reliefReady
                ? terrainHeight(
                    (p.x / metersPerPixel + origin.x) / 256,
                    (p.y / metersPerPixel + origin.y) / 256,
                  )
                : 0;
            line(p, { ...p, z: groundZ }, "#e0edf477", 1, [3, 4]);
          }
          const labels = panel.querySelector("[data-labels]").checked;
          world.forEach((p, i) => {
            const q = project3(p);
            ctx.beginPath();
            ctx.arc(q.x, q.y, i === selected ? 6 : 4, 0, Math.PI * 2);
            ctx.fillStyle = i === selected ? "#ffcf56" : "#138d85";
            ctx.fill();
            ctx.strokeStyle = "#fff";
            ctx.lineWidth = 1.5;
            ctx.stroke();
            if (
              labels &&
              (world.length < 80 || i % Math.ceil(world.length / 60) === 0 || i === selected)
            ) {
              ctx.font = "bold 12px sans-serif";
              ctx.textAlign = "left";
              ctx.textBaseline = "middle";
              ctx.strokeStyle = "#17232e";
              ctx.lineWidth = 3;
              ctx.strokeText(String(i + 1), q.x + 7, q.y - 6);
              ctx.fillStyle = "#fff";
              ctx.fillText(String(i + 1), q.x + 7, q.y - 6);
            }
          });
          status.textContent =
            (world.length ? `${world.length} waypoints · ` : "No waypoints yet · ") +
            (loaded
              ? baseMap === "sectional"
                ? "FAA VFR Sectional · check chart effective date"
                : "Imagery © Esri and its providers"
              : "Imagery unavailable");
          if (terrainEnabled)
            status.textContent += ` · ${reliefReady ? (missingTerrain ? "Terrain loading or incomplete" : "Terrain © Mapterhorn") : "Terrain unavailable or loading · flat preview"} · Reference ${takeoff ? "set takeoff point" : "first waypoint / map center"}`;
          if ($("#heightmode").value !== "relativeToStartPoint")
            status.textContent += " · Altitudes shown as relative to takeoff for preview";
        }
        const originalRender = render;
        render = function (...args) {
          const result = originalRender.apply(this, args);
          schedule();
          return result;
        };
        document.addEventListener("input", schedule);
        document.addEventListener("change", schedule);
        new ResizeObserver(schedule).observe(mapBox);
      })();
