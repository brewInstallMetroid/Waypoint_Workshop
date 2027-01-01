// Functions used by the application. Loaded before app.js.

      function renderPoints() {
        map.querySelectorAll(".point,.poi,.area-handle,.poi-radius").forEach((b) => b.remove());
        route.setAttribute("viewBox", `0 0 ${map.clientWidth} ${map.clientHeight}`);
        route.innerHTML = "";
        for (const a of [...areas, ...(draw.length > 1 && mode !== "centerline" ? [draw] : [])]) {
          const ps = a.map(screen),
            shape = document.createElementNS("http://www.w3.org/2000/svg", "polygon");
          shape.setAttribute("points", ps.map((p) => `${p.x},${p.y}`).join(" "));
          shape.setAttribute("fill", "#1679c533");
          shape.setAttribute("stroke", "#1679c5");
          shape.setAttribute("stroke-width", "2");
          route.append(shape);
        }
        for (const p of pois) {
          const c = screen(p),
            radius = Number(p.radius) || 50,
            latDelta = radius / 110574,
            lonDelta = radius / (111320 * Math.max(0.05, Math.cos((p.lat * Math.PI) / 180))),
            edge = screen({ lat: p.lat, lon: p.lon + lonDelta }),
            circle = document.createElementNS("http://www.w3.org/2000/svg", "circle");
          circle.setAttribute("cx", c.x);
          circle.setAttribute("cy", c.y);
          circle.setAttribute("r", Math.max(2, Math.abs(edge.x - c.x)));
          circle.setAttribute("fill", "#075dff12");
          circle.setAttribute("stroke", "#176ee8");
          circle.setAttribute("stroke-width", "2");
          route.append(circle);
        }
        const coords = pts.map(screen);
        if (coords.length > 1) {
          const poly = document.createElementNS("http://www.w3.org/2000/svg", "polyline");
          poly.setAttribute("points", coords.map((p) => `${p.x},${p.y}`).join(" "));
          poly.setAttribute("fill", "none");
          poly.setAttribute("stroke", "#e65c35");
          poly.setAttribute("stroke-width", "3");
          poly.setAttribute("stroke-linejoin", "round");
          route.append(poly);
        }
        if (coords.length > 1) {
          const stride = Math.max(1, Math.ceil((coords.length - 1) / 16));
          for (let ai = 0; ai < coords.length - 1; ai += stride) {
            const a = coords[ai],
              z = coords[ai + 1],
              mx = (a.x + z.x) / 2,
              my = (a.y + z.y) / 2,
              angle = (Math.atan2(z.y - a.y, z.x - a.x) * 180) / Math.PI,
              arrow = document.createElementNS("http://www.w3.org/2000/svg", "path");
            arrow.setAttribute("d", "M -6 -5 L 6 0 L -6 5 L -2 0 Z");
            arrow.setAttribute("transform", `translate(${mx},${my}) rotate(${angle})`);
            arrow.setAttribute("fill", "#f4f8fb");
            arrow.setAttribute("stroke", "#e65c35");
            arrow.setAttribute("stroke-width", "1.5");
            arrow.setAttribute("stroke-linejoin", "round");
            route.append(arrow);
          }
        }
        for (let i = 0; i < pts.length; i++) {
          const p = coords[i],
            b = document.createElement("button"),
            target = pts[i].poiCenter;
          let hd = 0;
          if (pts[i].headingMode === "fixed") hd = Number(pts[i].headingDeg) || 0;
          else if (pts[i].headingMode !== "route" && target)
            hd = initialBearingDegrees(pts[i], target);
          else if (i < pts.length - 1)
            hd =
              (Math.atan2(pts[i + 1].lon - pts[i].lon, pts[i + 1].lat - pts[i].lat) * 180) /
              Math.PI;
          else if (i > 0)
            hd =
              (Math.atan2(pts[i].lon - pts[i - 1].lon, pts[i].lat - pts[i - 1].lat) * 180) /
              Math.PI;
          b.className = "point" + (i === selected ? " sel" : "");
          const turn = hd - 180,
            face = i === selected ? "#176d66" : "#218b80";
          b.innerHTML = `<svg viewBox="0 0 40 48" aria-hidden="true"><path d="M20 47C17 43 1 28 1 19 1 8.5 9.5 0 20 0s19 8.5 19 19c0 9-16 24-19 28Z" fill="${face}"/><circle cx="20" cy="19" r="14.5" fill="#07514b"/><text x="20" y="25" text-anchor="middle" font-size="19" font-weight="700" fill="#d7fff8" transform="rotate(${180 - hd} 20 19)">${i + 1}</text></svg>`;
          b.style.setProperty("--heading", turn + "deg");
          b.style.left = p.x + "px";
          b.style.top = p.y + "px";
          b.onclick = (e) => {
            e.stopPropagation();
            openWaypointEditor(i);
          };
          map.append(b);
        }
        for (let pi = 0; pi < pois.length; pi++) {
          const p = pois[pi],
            q = screen(p),
            r = Number(p.radius) || 50,
            dy = r / 110574,
            dx = r / (111320 * Math.max(0.05, Math.cos((p.lat * Math.PI) / 180))),
            handles = [
              { lat: p.lat + dy, lon: p.lon },
              { lat: p.lat, lon: p.lon + dx },
              { lat: p.lat - dy, lon: p.lon },
              { lat: p.lat, lon: p.lon - dx },
            ];
          for (let hi = 0; hi < handles.length; hi++) {
            const hp = screen(handles[hi]),
              h = document.createElement("button");
            h.className = "poi-radius";
            h.title = "Drag to change circle radius";
            h.dataset.poiRadius = pi;
            h.style.left = hp.x + "px";
            h.style.top = hp.y + "px";
            map.append(h);
          }
          const b = document.createElement("button");
          b.className = "poi";
          b.textContent = "◎";
          b.title = "Drag to move point of interest";
          b.dataset.poi = pi;
          b.style.left = q.x + "px";
          b.style.top = q.y + "px";
          map.append(b);
        }
        areas.forEach((a, ai) => {
          const type = areaKinds[ai];
          if (
            (type === "rectangle" && a.length !== 4) ||
            (type !== "rectangle" && type !== "polygon")
          )
            return;
          const positions = a.map(screen),
            mid = (p, q) => ({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }),
            hs = [
              ...positions.map((p, i) => ({
                p,
                kind: type === "rectangle" ? "corner" : "polygon-corner",
                i,
              })),
              ...Array.from({ length: a.length }, (_, i) => ({
                p: mid(positions[i], positions[(i + 1) % a.length]),
                kind: type === "rectangle" ? "edge" : "polygon-edge",
                i,
              })),
            ];
          for (const h of hs) {
            const b = document.createElement("button");
            b.className =
              "area-handle" + (h.kind === "edge" || h.kind === "polygon-edge" ? " mid" : "");
            b.title =
              h.kind === "corner" || h.kind === "polygon-corner"
                ? "Drag vertex"
                : "Drag edge midpoint";
            b.dataset.area = ai;
            b.dataset.handle = h.i;
            b.dataset.kind = h.kind;
            b.style.left = h.p.x + "px";
            b.style.top = h.p.y + "px";
            map.append(b);
          }
        });
        renderCenterlineLayers();
        syncCenterlineControls();
        renderList();
      }

      function renderList() {
        list.innerHTML = "";
        pts.forEach((p, i) => {
          const r = document.createElement("div");
          r.className = "row" + (i === selected ? " active" : "");
          r.innerHTML = `<b>${i + 1}</b><input aria-label="Latitude" value="${p.lat.toFixed(7)}"><input aria-label="Longitude" value="${p.lon.toFixed(7)}"><button title="Delete">×</button>`;
          r.children[1].onchange = (e) => {
            saveState();
            p.lat = Number(e.target.value);
            renderMap();
            updateMissionSplitStatus();
          };
          r.children[2].onchange = (e) => {
            saveState();
            p.lon = Number(e.target.value);
            renderMap();
            updateMissionSplitStatus();
          };
          r.children[3].onclick = () => {
            saveState();
            pts.splice(i, 1);
            selected = Math.min(selected, pts.length - 1);
            render();
          };
          r.onclick = (e) => {
            if (e.target.tagName !== "INPUT" && e.target.tagName !== "BUTTON") {
              selected = i;
              render();
            }
          };
          list.append(r);
        });
        $("#count").textContent = `(${pts.length})`;
      }

      function render() { //CDT
        refreshPoiSources();
        syncPoiModeControls();
        map.querySelectorAll(".point").forEach((b) => b.remove());

        //if (!deleting) {
          renderPoints();
          updatePoiAimStatus();
          $("#status").textContent = pts.length
            ? `${pts.length} waypoint${pts.length === 1 ? "" : "s"} · click map to add more`
            : "Start a mission by clicking the map or opening a KMZ.";
        //}

        updateOverlapWarning();
        updateMissionSplitStatus();
      }
