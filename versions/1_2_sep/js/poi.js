// Functions used by the application. Loaded before app.js.

      function poiElevationMeters() {
        const v = $("#poiElevation").value;
        return v.trim() === "" ? NaN : Number(v) * ($("#units").value === "imperial" ? 0.3048 : 1);
      }

      function isAutoAimPoint(p) {
        return (
          $("#poiAutoAim").checked &&
          !!p.poiCenter &&
          p.headingMode !== "route" &&
          p.headingMode !== "fixed"
        );
      }

      function aimPitch(alt, elev, radius) {
        return Number.isFinite(alt) && Number.isFinite(elev) && radius > 0
          ? (Math.atan2(elev - alt, radius) * 180) / Math.PI
          : NaN;
      }

      function waypointAltitudeMeters(p, base = altitudeMeters()) {
        return p.altitudeM ?? base + (p.poiLevel || 0) * (p.poiStepM || 0);
      }

      function waypointGimbalPitch(p, fallback = Number($("#gimbal").value)) {
        return isAutoAimPoint(p)
          ? aimPitch(
              waypointAltitudeMeters(p),
              poiElevationMeters(),
              distanceMeters(p, p.poiCenter),
            )
          : (p.gimbal ?? fallback);
      }

      function updatePoiAimStatus() {
        const el = $("#poiAimStatus");
        if (!el) return;
        const enabled = $("#poiAutoAim").checked;
        $("#poiElevationField").style.display = enabled ? "" : "none";
        el.hidden = !enabled;
        if (!enabled) return;
        if ($("#heightmode").value !== "relativeToStartPoint") {
          el.textContent = "Auto Aim needs altitude relative to takeoff.";
          return;
        }
        const s = poiScanSettings(),
          index = poiAreaIndex(),
          poi = pois[pois.length - 1];
        if (
          !Number.isInteger(s.levels) ||
          s.levels < 1 ||
          s.levels > 10 ||
          !Number.isFinite(s.taper) ||
          s.taper < 0 ||
          s.taper > 0.9
        ) {
          el.textContent = "Enter valid scan settings to preview the pitch.";
          return;
        }
        const elev = poiElevationMeters(),
          pitches = [];
        try {
          for (let i = 0; i < s.levels; i++) {
            const scale = poiLevelScale(i, s);
            let radius;
            if (index >= 0) {
              const route = poiOutlineGeometry(
                areas[index],
                poiStandOffMeters() * scale,
                Number($("#poiCount").value),
                $("#poiFacing").value,
              );
              radius = distanceMeters(route[0], route[0].poiCenter);
            } else if (poi) radius = Number(poi.radius) * scale;
            else {
              const p = pts.find(isAutoAimPoint);
              radius = p ? distanceMeters(p, p.poiCenter) : NaN;
            }
            pitches.push(aimPitch(altitudeMeters() + i * s.step, elev, radius));
          }
        } catch (err) {
          el.textContent = err.message;
          return;
        }
        el.textContent = pitches.some((p) => !Number.isFinite(p))
          ? "Set the POI elevation and draw the selected outline to preview the pitch."
          : pitches.some((p) => p > 30)
            ? "Calculated pitch exceeds the 30° limit. Adjust the altitude, stand-off, or POI elevation."
            : "Gimbal pitch by level " +
              pitches.map((p) => p.toFixed(1) + "°").join(" / ") +
              " · outline preview uses the first waypoint of each level.";
      }

      function poiStandOffMeters() {
        return Number($("#poiStandOff").value) * ($("#units").value === "imperial" ? 0.3048 : 1);
      }

      function updateLinkedPoiOrbit(index) {
        const poi = pois[index];
        if (!poi) return;
        const latScale = 110574,
          lonScale = 111320 * Math.max(0.05, Math.cos((poi.lat * Math.PI) / 180));
        for (const p of pts) {
          if (p.poiSource !== index || !Number.isFinite(p.orbitAngle)) continue;
          const radius = Number(poi.radius) * (p.orbitRadiusScale ?? 1);
          p.lat = poi.lat + (Math.cos(p.orbitAngle) * radius) / latScale;
          p.lon = poi.lon + (Math.sin(p.orbitAngle) * radius) / lonScale;
          p.poiCenter = { lat: poi.lat, lon: poi.lon };
        }
      }

      function poiDomeExponent(level, levels, enabled, progression, number) {
        if (!enabled) return 0;
        if (progression === "throughout") return level;
        const start = Math.max(1, levels - Math.max(1, Math.min(levels, number)));
        return Math.max(0, level - start + 1);
      }

      function poiOutlineGeometry(vertices, standOff, count, facing) {
        if (
          !Array.isArray(vertices) ||
          vertices.length < 3 ||
          !(standOff > 0) ||
          !Number.isInteger(count) ||
          count < vertices.length
        )
          throw Error("Use a positive stand-off and at least one waypoint per edge.");
        const origin = {
          lat: vertices.reduce((s, p) => s + p.lat, 0) / vertices.length,
          lon: vertices.reduce((s, p) => s + p.lon, 0) / vertices.length,
        };
        const sx = 111320 * Math.max(0.05, Math.cos((origin.lat * Math.PI) / 180)),
          sy = 110574;
        const v = vertices.map((p) => ({
          x: (p.lon - origin.lon) * sx,
          y: (p.lat - origin.lat) * sy,
        }));
        const geo = (p) => ({ lat: origin.lat + p.y / sy, lon: origin.lon + p.x / sx });
        const cross = (a, b) => a.x * b.y - a.y * b.x;
        const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y });
        const signed = v.reduce((s, p, i) => s + cross(p, v[(i + 1) % v.length]), 0);
        if (Math.abs(signed) < 1) throw Error("The outline must enclose a measurable area.");
        const sign = Math.sign(signed);
        function intersects(a, b, c, d) {
          const ab = sub(b, a),
            cd = sub(d, c);
          return (
            cross(ab, sub(c, a)) * cross(ab, sub(d, a)) < -1e-8 &&
            cross(cd, sub(a, c)) * cross(cd, sub(b, c)) < -1e-8
          );
        }
        function checkSimple(poly) {
          for (let i = 0; i < poly.length; i++)
            for (let j = i + 1; j < poly.length; j++) {
              if (j === i + 1 || (i === 0 && j === poly.length - 1)) continue;
              if (
                intersects(
                  poly[i],
                  poly[(i + 1) % poly.length],
                  poly[j],
                  poly[(j + 1) % poly.length],
                )
              )
                throw Error(
                  "The outline or offset crosses itself. Adjust the shape or reduce stand-off.",
                );
            }
        }
        checkSimple(v);
        const edges = v.map((p, i) => {
          const d = sub(v[(i + 1) % v.length], p),
            len = Math.hypot(d.x, d.y);
          if (len < 0.1) throw Error("Remove duplicate outline vertices.");
          return {
            u: { x: d.x / len, y: d.y / len },
            n: { x: (sign * d.y) / len, y: (-sign * d.x) / len },
          };
        });
        const outer = v.map((p, i) => {
          const prev = edges[(i + v.length - 1) % v.length],
            next = edges[i];
          const a = { x: p.x + prev.n.x * standOff, y: p.y + prev.n.y * standOff };
          const b = { x: p.x + next.n.x * standOff, y: p.y + next.n.y * standOff };
          const den = cross(prev.u, next.u);
          if (Math.abs(den) < 1e-8) {
            if (prev.u.x * next.u.x + prev.u.y * next.u.y < 0)
              throw Error("Remove reversing outline edges.");
            return b;
          }
          const t = cross(sub(b, a), next.u) / den,
            q = { x: a.x + t * prev.u.x, y: a.y + t * prev.u.y };
          if (Math.hypot(q.x - p.x, q.y - p.y) > standOff * 8)
            throw Error("A corner is too sharp for this stand-off. Adjust the outline.");
          return q;
        });
        checkSimple(outer);
        const lengths = outer.map((p, i) =>
          Math.hypot(outer[(i + 1) % outer.length].x - p.x, outer[(i + 1) % outer.length].y - p.y),
        );
        const total = lengths.reduce((a, b) => a + b, 0);
        if (!Number.isFinite(total) || total < 1) throw Error("Invalid offset outline.");
        // Allocate at least one point per edge and distribute the remainder by length.
        const remaining = count - outer.length,
          quotas = lengths.map((l) => (remaining * l) / total);
        const allocations = quotas.map((q) => 1 + Math.floor(q));
        let extra = count - allocations.reduce((a, b) => a + b, 0);
        const order = quotas.map((q, i) => ({ i, r: q - Math.floor(q) })).sort((a, b) => b.r - a.r);
        for (let k = 0; k < extra; k++) allocations[order[k].i]++;
        const centroid = v.reduce(
          (c, p, i) => {
            const q = v[(i + 1) % v.length],
              f = cross(p, q);
            c.x += (p.x + q.x) * f;
            c.y += (p.y + q.y) * f;
            return c;
          },
          { x: 0, y: 0 },
        );
        const centerTarget = geo({ x: centroid.x / (3 * signed), y: centroid.y / (3 * signed) });
        function nearestTarget(p) {
          let best = null,
            dist = Infinity;
          v.forEach((a, i) => {
            const b = v[(i + 1) % v.length],
              d = sub(b, a),
              w = sub(p, a);
            const t = Math.max(0, Math.min(1, (w.x * d.x + w.y * d.y) / (d.x * d.x + d.y * d.y)));
            const q = { x: a.x + t * d.x, y: a.y + t * d.y },
              d2 = (p.x - q.x) ** 2 + (p.y - q.y) ** 2;
            if (d2 < dist) {
              dist = d2;
              best = q;
            }
          });
          return geo(best);
        }
        const result = [];
        outer.forEach((a, i) => {
          const b = outer[(i + 1) % outer.length];
          for (let j = 0; j < allocations[i]; j++) {
            const t = j / allocations[i],
              p = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
            result.push({
              ...geo(p),
              poiCenter: facing === "center" ? centerTarget : nearestTarget(p),
            });
          }
        });
        return result;
      }

      function refreshPoiSources() {
        const el = $("#poiRouteSource"),
          old = el.value || "circle";
        el.innerHTML =
          '<option value="circle">POI circle</option>' +
          areas
            .map(
              (a, i) =>
                '<option value="area:' +
                i +
                '">' +
                (areaKinds[i] === "rectangle"
                  ? "Rectangle"
                  : areaKinds[i] === "centerline"
                    ? "Centerline bounds"
                    : "Polygon") +
                " " +
                (i + 1) +
                "</option>",
            )
            .join("");
        el.value = [...el.options].some((o) => o.value === old) ? old : "circle";
      }

      function poiAreaIndex() {
        const value = $("#poiRouteSource").value;
        return value.startsWith("area:") ? Number(value.slice(5)) : -1;
      }

      function poiScanSettings() {
        const scan = $("#poiMode").value === "scan",
          levels = scan ? Number($("#poiCircles").value) : 1;
        return {
          scan,
          levels,
          step: scan
            ? Number($("#poiVerticalSpacing").value) *
              ($("#units").value === "imperial" ? 0.3048 : 1)
            : 0,
          taper: scan && $("#poiDome").checked ? Number($("#poiTaper").value) / 100 : 0,
          progression: $("#poiDomeProgression").value,
          number: Number($("#poiDomeNumber").value),
        };
      }

      function poiLevelScale(level, s) {
        return Math.pow(
          1 - s.taper,
          poiDomeExponent(level, s.levels, s.taper > 0, s.progression, s.number),
        );
      }

      function syncPoiModeControls() {
        const s = poiScanSettings(),
          outline = poiAreaIndex() >= 0;
        $("#scanControls").hidden = !s.scan;
        $("#poiOutlineControls").hidden = !outline;
        $("#poiTaperField").hidden = !$("#poiDome").checked;
        $("#poiDomeOptions").hidden = !$("#poiDome").checked;
        $("#poiDomeNumberField").hidden = s.progression !== "number";
        const numberMenu = $("#poiDomeNumber"),
          maxLevels = Math.min(10, Math.max(1, Math.floor(Number($("#poiCircles").value)) || 1));
        if (numberMenu.options.length !== maxLevels) {
          const previous = Number(numberMenu.value) || maxLevels;
          numberMenu.innerHTML = Array.from(
            { length: maxLevels },
            (_, i) => '<option value="' + (i + 1) + '">' + (i + 1) + "</option>",
          ).join("");
          numberMenu.value = String(Math.min(previous, maxLevels));
        }
        $("#poiCountLabel").textContent = outline
          ? "Waypoints per perimeter"
          : "Waypoints per circle";
        const per = Number($("#poiCount").value);
        $("#poiScanSummary").textContent =
          s.levels >= 1 && s.step > 0 && per >= 8
            ? "Each level closes at its starting point. Approximately " +
              s.levels * (per + 1) +
              " waypoints. " +
              (outline
                ? "Dome reduces the exterior stand-off at upper levels."
                : "Dome reduces the circle radius at upper levels.")
            : "Enter valid scan settings.";
        updatePoiAimStatus();
      }

      function generatePoiMission() {
        const index = poiAreaIndex(),
          poi = pois[pois.length - 1],
          count = Number($("#poiCount").value),
          s = poiScanSettings(),
          created = [];
        if (index < 0 && !poi) {
          alert("Place a POI circle on the map first.");
          return;
        }
        if (index >= 0 && !areas[index]) {
          alert("Draw and select an outline first.");
          return;
        }
        if (
          !Number.isInteger(count) ||
          count < 8 ||
          count > 120 ||
          !Number.isInteger(s.levels) ||
          s.levels < 1 ||
          s.levels > 10 ||
          (s.scan && (!Number.isFinite(s.step) || s.step <= 0)) ||
          !Number.isFinite(s.taper) ||
          s.taper < 0 ||
          s.taper > 0.9 ||
          (s.scan &&
            s.taper > 0 &&
            s.progression === "number" &&
            (!Number.isInteger(s.number) || s.number < 1 || s.number > s.levels))
        ) {
          alert("Enter valid waypoint, level, spacing and Dome settings.");
          return;
        }
        const direction = $("#reverse").value === "yes" ? -1 : 1;
        try {
          for (let level = 0; level < s.levels; level++) {
            const scale = poiLevelScale(level, s);
            if (index >= 0) {
              const offset = poiStandOffMeters() * scale;
              if (!(offset >= 1))
                throw Error("The exterior stand-off must remain at least 1 meter at every level.");
              let ring = poiOutlineGeometry(areas[index], offset, count, $("#poiFacing").value);
              if (direction < 0) ring.reverse();
              ring.push({ ...ring[0] });
              created.push(
                ...ring.map((p) => ({
                  ...p,
                  poiLevel: level,
                  poiStepM: s.step,
                  headingMode: "poi",
                })),
              );
            } else {
              const radius = Math.max(1, Number(poi.radius) || 50) * scale;
              if (radius < 1) throw Error("The top circle radius must be at least 1 meter.");
              const latScale = 110574,
                lonScale = 111320 * Math.max(0.05, Math.cos((poi.lat * Math.PI) / 180));
              for (let i = 0; i < (s.scan ? count + 1 : count); i++) {
                const angle = (direction * 2 * Math.PI * ((s.scan ? level : 0) + i)) / count;
                created.push({
                  lat: poi.lat + (Math.cos(angle) * radius) / latScale,
                  lon: poi.lon + (Math.sin(angle) * radius) / lonScale,
                  poiCenter: { lat: poi.lat, lon: poi.lon },
                  poiSource: pois.length - 1,
                  orbitAngle: angle,
                  orbitRadiusScale: scale,
                  poiLevel: level,
                  poiStepM: s.step,
                  headingMode: "poi",
                });
              }
            }
          }
        } catch (err) {
          alert(err.message);
          return;
        }
        saveState();
        pts = created;
        selected = 0;
        render();
        $("#status").textContent =
          "Generated " +
          pts.length +
          " POI waypoints across " +
          s.levels +
          " level" +
          (s.levels === 1 ? "" : "s") +
          ".";
      }
