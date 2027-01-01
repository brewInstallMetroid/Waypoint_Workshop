// Functions used by the application. Loaded before app.js.

      function centerlineBounds(line, offset) {
        if (!Array.isArray(line) || line.length < 2 || !Number.isFinite(offset) || offset <= 0)
          throw Error("Enter a positive offset and at least two centerline points.");
        const origin = line[0],
          sx = 111320 * Math.max(0.05, Math.cos((origin.lat * Math.PI) / 180)),
          sy = 110574;
        const v = line.map((p) => ({ x: (p.lon - origin.lon) * sx, y: (p.lat - origin.lat) * sy }));
        const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y }),
          cross = (a, b) => a.x * b.y - a.y * b.x;
        const edges = v.slice(0, -1).map((p, i) => {
          const d = sub(v[i + 1], p),
            len = Math.hypot(d.x, d.y);
          if (len < 0.1) throw Error("Remove duplicate centerline points.");
          return { u: { x: d.x / len, y: d.y / len }, n: { x: -d.y / len, y: d.x / len } };
        });
        function side(sign) {
          const shift = (p, n) => ({ x: p.x + sign * offset * n.x, y: p.y + sign * offset * n.y });
          const out = [shift(v[0], edges[0].n)];
          for (let i = 1; i < v.length - 1; i++) {
            const a = edges[i - 1],
              b = edges[i],
              p = shift(v[i], a.n),
              q = shift(v[i], b.n),
              den = cross(a.u, b.u);
            if (Math.abs(den) < 1e-8) {
              if (a.u.x * b.u.x + a.u.y * b.u.y < 0)
                throw Error("The centerline doubles back on itself.");
              out.push(q);
              continue;
            }
            const t = cross(sub(q, p), b.u) / den,
              m = { x: p.x + t * a.u.x, y: p.y + t * a.u.y };
            if (Math.hypot(m.x - v[i].x, m.y - v[i].y) > 4 * offset) out.push(p, q);
            else out.push(m);
          }
          out.push(shift(v[v.length - 1], edges[edges.length - 1].n));
          return out;
        }
        const poly = [...side(1), ...side(-1).reverse()];
        function on(a, b, p) {
          return (
            Math.abs(cross(sub(b, a), sub(p, a))) < 1e-6 &&
            p.x >= Math.min(a.x, b.x) - 1e-6 &&
            p.x <= Math.max(a.x, b.x) + 1e-6 &&
            p.y >= Math.min(a.y, b.y) - 1e-6 &&
            p.y <= Math.max(a.y, b.y) + 1e-6
          );
        }
        function intersects(a, b, c, d) {
          const x = cross(sub(b, a), sub(c, a)),
            y = cross(sub(b, a), sub(d, a));
          const z = cross(sub(d, c), sub(a, c)),
            w = cross(sub(d, c), sub(b, c));
          return (
            (x * y < 0 && z * w < 0) || on(a, b, c) || on(a, b, d) || on(c, d, a) || on(c, d, b)
          );
        }
        for (let i = 0; i < poly.length; i++)
          for (let j = i + 1; j < poly.length; j++) {
            if (j === i + 1 || (i === 0 && j === poly.length - 1)) continue;
            if (
              intersects(poly[i], poly[(i + 1) % poly.length], poly[j], poly[(j + 1) % poly.length])
            )
              throw Error("The bounds overlap. Reduce the offset or soften the centerline turns.");
          }
        return poly.map((p) => ({ lat: origin.lat + p.y / sy, lon: origin.lon + p.x / sx }));
      }

      function centerlineOffsetMeters() {
        return (
          Number($("#centerlineOffset").value) * ($("#units").value === "imperial" ? 0.3048 : 1)
        );
      }

      function syncCenterlineControls() {
        syncFollowCenterline();
        const box = $("#centerlineControls"),
          select = $("#centerlineSelect"),
          keys = Object.keys(centerlines).map(Number);
        box.hidden = mode !== "centerline" && activeCenterline < 0;
        select.innerHTML =
          '<option value="-1">New centerline</option>' +
          keys
            .map((k, i) => '<option value="' + k + '">Centerline ' + (i + 1) + "</option>")
            .join("");
        select.value = String(activeCenterline);
        $("#centerlineFinish").hidden = mode !== "centerline";
        $("#centerlineFinish").disabled = draw.length < 2 || !(centerlineOffsetMeters() > 0);
        $("#centerlineOffsetLabel").textContent =
          $("#units").value === "imperial" ? "Offset each side (ft)" : "Offset each side (m)";
      }

      function finishCenterline() {
        if (mode !== "centerline" || draw.length < 2) return;
        const offset = centerlineOffsetMeters();
        let bounds;
        try {
          bounds = centerlineBounds(draw, offset);
        } catch (err) {
          alert(err.message);
          return;
        }
        saveState();
        const ai = areas.length;
        areas.push(bounds);
        areaKinds.push("centerline");
        centerlines[ai] = { points: draw.map((p) => ({ ...p })), offset };
        activeCenterline = ai;
        draw = [];
        setMode("select");
        render();
        $("#status").textContent =
          "Centerline bounds created. Generate a coverage route to use them.";
      }

      function renderCenterlineLayers() {
        const ns = "http://www.w3.org/2000/svg";
        function line(points, color) {
          const el = document.createElementNS(ns, "polyline");
          el.setAttribute(
            "points",
            points
              .map(screen)
              .map((p) => p.x + "," + p.y)
              .join(" "),
          );
          el.setAttribute("fill", "none");
          el.setAttribute("stroke", color);
          el.setAttribute("stroke-width", "3");
          el.setAttribute("stroke-dasharray", "7 4");
          route.append(el);
        }
        for (const [key, item] of Object.entries(centerlines)) {
          const ai = Number(key),
            p = item.points;
          line(p, "#f4b63d");
          const positions = p.map(screen);
          const handles = positions.map((q, i) => ({ q, i, kind: "centerline-vertex" }));
          for (let i = 0; i < positions.length - 1; i++)
            handles.push({
              q: {
                x: (positions[i].x + positions[i + 1].x) / 2,
                y: (positions[i].y + positions[i + 1].y) / 2,
              },
              i,
              kind: "centerline-mid",
            });
          for (const h of handles) {
            const b = document.createElement("button");
            b.className = "area-handle" + (h.kind === "centerline-mid" ? " mid" : "");
            b.title =
              h.kind === "centerline-mid"
                ? "Drag to add a centerline vertex"
                : "Drag centerline vertex";
            b.dataset.area = ai;
            b.dataset.handle = h.i;
            b.dataset.kind = h.kind;
            b.style.left = h.q.x + "px";
            b.style.top = h.q.y + "px";
            map.append(b);
          }
        }
        if (mode === "centerline" && draw.length > 1) {
          try {
            const bounds = centerlineBounds(draw, centerlineOffsetMeters()),
              el = document.createElementNS(ns, "polygon");
            el.setAttribute(
              "points",
              bounds
                .map(screen)
                .map((p) => p.x + "," + p.y)
                .join(" "),
            );
            el.setAttribute("fill", "#1679c533");
            el.setAttribute("stroke", "#1679c5");
            el.setAttribute("stroke-width", "2");
            route.append(el);
          } catch {}
          line(draw, "#f4b63d");
        }
      }

      function dragCenterline(q, dragInfo) {
        const item = centerlines[dragInfo.area];
        if (!item) return;
        const next = item.points.map((p) => ({ ...p })),
          insert = dragInfo.kind === "centerline-mid";
        if (insert) {
          next.splice(dragInfo.handle + 1, 0, q);
        } else next[dragInfo.handle] = q;
        try {
          const bounds = centerlineBounds(next, item.offset);
          if (insert) {
            dragInfo.handle++;
            dragInfo.kind = "centerline-vertex";
          }
          item.points = next;
          areas[dragInfo.area] = bounds;
          activeCenterline = dragInfo.area;
          renderPoints();
        } catch {}
      }

      function initCenterlineControls() {
        for (const event of ["click", "dblclick", "pointerdown", "wheel"])
          $("#centerlineControls").addEventListener(event, (e) => e.stopPropagation());
        $("#centerlineFinish").onclick = finishCenterline;
        $("#centerlineSelect").onchange = (e) => {
          const ai = Number(e.target.value);
          if (ai < 0) {
            setMode("centerline");
            renderPoints();
            return;
          }
          if (!centerlines[ai]) return;
          activeCenterline = ai;
          $("#centerlineOffset").value = (
            centerlines[ai].offset / ($("#units").value === "imperial" ? 0.3048 : 1)
          ).toFixed(2);
          setMode("select");
          renderPoints();
        };
        $("#centerlineOffset").oninput = () => {
          syncCenterlineControls();
          if (mode === "centerline") renderPoints();
        };
        $("#centerlineOffset").onchange = () => {
          const item = centerlines[activeCenterline],
            offset = centerlineOffsetMeters();
          if (!item || mode === "centerline") return;
          try {
            const bounds = centerlineBounds(item.points, offset);
            if (offset !== item.offset) {
              saveState();
              item.offset = offset;
              areas[activeCenterline] = bounds;
              render();
            }
          } catch (err) {
            alert(err.message);
            $("#centerlineOffset").value = (
              item.offset / ($("#units").value === "imperial" ? 0.3048 : 1)
            ).toFixed(2);
          }
        };
        document.addEventListener("keydown", (e) => {
          if (mode !== "centerline" || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
          if (e.key === "Enter") {
            e.preventDefault();
            finishCenterline();
          }
          if (e.key === "Escape") {
            draw = [];
            setMode("select");
            renderPoints();
          }
        });
      }

      function coverageAreaIndex() {
        return activeCenterline >= 0 && centerlines[activeCenterline]
          ? activeCenterline
          : areas.length - 1;
      }

      function syncFollowCenterline() {
        const direction = $("#direction"),
          option = direction.querySelector('option[value="followCenterline"]');
        if (!option) return;
        const available = !!centerlines[coverageAreaIndex()];
        option.disabled = !available;
        if (!available && direction.value === "followCenterline") direction.value = "0";
        $("#followCenterlineNote").hidden = direction.value !== "followCenterline";
      }

      function centerlineOffsetPath(line, offset) {
        if (Math.abs(offset) < 1e-6) return line.map((p) => ({ ...p }));
        const bounds = centerlineBounds(line, Math.abs(offset)),
          half = bounds.length / 2;
        return offset > 0 ? bounds.slice(0, half) : bounds.slice(half).reverse();
      }

      function followCenterlineRoute(line, halfWidth, spacing, crossPass = false) {
        if (!Array.isArray(line) || line.length < 2 || !(halfWidth > 0) || !(spacing > 0))
          throw Error("Draw a centerline and enter a positive path spacing.");
        // Use an odd number of evenly spaced lanes to include the centerline.
        let lanes = Math.max(1, Math.ceil((2 * halfWidth) / spacing));
        if (lanes % 2 === 0) lanes++;
        if (lanes > 500 || lanes * line.length > 10000)
          throw Error("Too many lanes. Increase path spacing.");
        const gap = (2 * halfWidth) / lanes,
          route = [];
        for (let i = 0; i < lanes; i++) {
          const path = centerlineOffsetPath(line, -halfWidth + (i + 0.5) * gap);
          if (i % 2) path.reverse();
          route.push(...path);
        }
        if (!crossPass) return route;
        const origin = line[0],
          sx = 111320 * Math.max(0.05, Math.cos((origin.lat * Math.PI) / 180)),
          sy = 110574;
        const xy = line.map((p) => ({
          x: (p.lon - origin.lon) * sx,
          y: (p.lat - origin.lat) * sy,
        }));
        const geo = (x, y) => ({ lat: origin.lat + y / sy, lon: origin.lon + x / sx });
        const lengths = xy
          .slice(0, -1)
          .map((p, i) => Math.hypot(xy[i + 1].x - p.x, xy[i + 1].y - p.y));
        const total = lengths.reduce((a, b) => a + b, 0),
          rows = Math.max(1, Math.ceil(total / spacing));
        if (rows > 5000 || route.length + rows * 2 > 20000)
          throw Error("Too many cross passes. Increase path spacing.");
        const passes = [];
        let segment = 0,
          start = 0;
        for (let i = 0; i < rows; i++) {
          const station = ((i + 0.5) * total) / rows;
          while (segment < lengths.length - 1 && start + lengths[segment] < station) {
            start += lengths[segment];
            segment++;
          }
          const a = xy[segment],
            b = xy[segment + 1],
            len = lengths[segment],
            t = (station - start) / len;
          const x = a.x + (b.x - a.x) * t,
            y = a.y + (b.y - a.y) * t,
            nx = -(b.y - a.y) / len,
            ny = (b.x - a.x) / len;
          passes.push([
            geo(x + nx * halfWidth, y + ny * halfWidth),
            geo(x - nx * halfWidth, y - ny * halfWidth),
          ]);
        }
        const end = route[route.length - 1];
        const near = (pair) => Math.min(distanceMeters(end, pair[0]), distanceMeters(end, pair[1]));
        if (near(passes[passes.length - 1]) < near(passes[0])) passes.reverse();
        if (distanceMeters(end, passes[0][1]) < distanceMeters(end, passes[0][0]))
          passes[0].reverse();
        for (let i = 1; i < passes.length; i++)
          if (
            distanceMeters(passes[i - 1][1], passes[i][1]) <
            distanceMeters(passes[i - 1][1], passes[i][0])
          )
            passes[i].reverse();
        return route.concat(...passes);
      }

      function generateFollowCenterline(spacing) {
        const item = centerlines[coverageAreaIndex()];
        if (!item) {
          alert("Select a centerline corridor first.");
          return;
        }
        let created;
        try {
          created = followCenterlineRoute(
            item.points,
            item.offset,
            spacing,
            $("#crossPaths").checked,
          );
        } catch (err) {
          alert(err.message);
          return;
        }
        if ($("#reverse").value === "yes") created.reverse();
        saveState();
        pts = created;
        selected = 0;
        render();
        $("#status").textContent =
          "Generated " +
          pts.length +
          " coverage waypoints following the centerline" +
          ($("#crossPaths").checked ? " with local perpendicular cross passes" : "") +
          ".";
      }
