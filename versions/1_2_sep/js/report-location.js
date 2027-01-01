      //script8
      /* Location Check for the printable mission report. */
      function missionReportSite(points, areas, pois, fallback) {
        const valid = (p) =>
          p &&
          Number.isFinite(p.lat) &&
          Number.isFinite(p.lon) &&
          Math.abs(p.lat) <= 85.0511 &&
          Math.abs(p.lon) <= 180;
        const candidates = [points, areas.flat(), pois].map((a) => a.filter(valid));
        const p = candidates.find((a) => a.length);
        if (!p) return valid(fallback) ? { ...fallback, method: "Map center" } : null;
        const origin = p[0].lon;
        const lons = p.map((q) => origin + ((q.lon - origin + 540) % 360) - 180);
        const lat = (Math.min(...p.map((q) => q.lat)) + Math.max(...p.map((q) => q.lat))) / 2;
        const lon = (((Math.min(...lons) + Math.max(...lons)) / 2 + 540) % 360) - 180;
        return {
          lat,
          lon,
          method:
            p === candidates[0]
              ? "Waypoint extent center"
              : p === candidates[1]
                ? "Area extent center"
                : "POI extent center",
        };
      }
      async function missionReportLocationHtml(site) {
        const escape = (s) =>
          String(s ?? "").replace(
            /[<>&"']/g,
            (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&#39;" })[c],
          );
        if (!site)
          return '<section class="report-location"><h2>Location Check</h2><p>Site reference point unavailable.</p></section>';
        const root = "https://services6.arcgis.com/ssFJjBXIUyZDrSYZ/arcgis/rest/services/";
        const controller = new AbortController(),
          timeout = setTimeout(() => controller.abort(), 12000);
        const here = { lat: site.lat, lon: site.lon };
        const distance = (a, b) => {
          const r = Math.PI / 180,
            dy = (a.lat - b.lat) * r,
            dx = (a.lon - b.lon) * r;
          const h =
            Math.sin(dy / 2) ** 2 +
            Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dx / 2) ** 2;
          return 12742 * Math.asin(Math.min(1, Math.sqrt(h)));
        };
        async function query(url, fields, geometry, type, where = "1=1") {
          const p = new URLSearchParams({
            f: "json",
            where,
            geometry,
            geometryType: type,
            inSR: "4326",
            outSR: "4326",
            spatialRel: "esriSpatialRelIntersects",
            outFields: fields,
            returnGeometry: String(type === "esriGeometryEnvelope"),
          });
          const r = await fetch(url + "/query?" + p, { signal: controller.signal });
          if (!r.ok) throw Error("Unavailable");
          const d = await r.json();
          if (d.error || !Array.isArray(d.features)) throw Error("Unavailable");
          return d;
        }
        const point = JSON.stringify({
          x: site.lon,
          y: site.lat,
          spatialReference: { wkid: 4326 },
        });
        const box = (km) => {
          const dy = km / 111.2,
            dx = Math.min(180, dy / Math.max(0.01, Math.cos((site.lat * Math.PI) / 180)));
          return [
            Math.max(-180, site.lon - dx),
            Math.max(-85.0511, site.lat - dy),
            Math.min(180, site.lon + dx),
            Math.min(85.0511, site.lat + dy),
          ].join(",");
        };
        const pointQuery = (name, fields, where) =>
          query(root + name + "/FeatureServer/0", fields, point, "esriGeometryPoint", where);
        const airportRoot =
          "https://services.arcgis.com/P3ePLMYs2RVChkJx/arcgis/rest/services/USA_Airports_by_scale/FeatureServer/";
        const tasks = [
          pointQuery("FAA_UAS_FacilityMap_Data_V5", "CEILING,UNIT,APT1_NAME,MAP_EFF"),
          pointQuery(
            "Class_Airspace",
            "NAME,CLASS,LOWER_VAL,LOWER_CODE,LOWER_UOM",
            "CLASS IN ('B','C','D','E') AND (LOWER_CODE = 'SFC' OR LOWER_VAL = 0)",
          ),
          pointQuery("Special_Use_Airspace", "NAME,TYPE_CODE,TIMESOFUSE"),
          pointQuery("DoD_Mar_13", "Facility,Airspace,Floor,Ceiling"),
          Promise.allSettled(
            [1, 2, 3, 4, 6].map((n) =>
              query(airportRoot + n, "NAME,FAA_ID,FACILITY", box(10), "esriGeometryEnvelope"),
            ),
          ),
          query(
            root + "Digital_Obstacle_File/FeatureServer/0",
            "Type_Code,AGL,Verified",
            box(0.804672),
            "esriGeometryEnvelope",
          ),
        ];
        const results = await Promise.allSettled(tasks);
        clearTimeout(timeout);
        const attributes = (i) =>
          results[i].status === "fulfilled"
            ? results[i].value.features.map((f) => f.attributes || {})
            : null;
        const compact = (a, format, max = 2) => {
          if (a === null) return "Unavailable";
          if (!a.length) return "No mapped feature returned";
          return a.slice(0, max).map(format).join(" / ") + (a.length > max ? " / More mapped" : "");
        };
        const airportResult = results[4];
        let airports = "Unavailable";
        if (airportResult.status === "fulfilled") {
          const ok = airportResult.value.filter((r) => r.status === "fulfilled");
          if (ok.length) {
            const near = ok
              .flatMap((r) => r.value.features)
              .filter((f) => Number.isFinite(f.geometry?.x) && Number.isFinite(f.geometry?.y))
              .map((f) => ({
                name: f.attributes?.NAME || f.attributes?.FACILITY || "Unnamed",
                km: distance(here, { lat: f.geometry.y, lon: f.geometry.x }),
              }))
              .filter((f) => f.km <= 10)
              .sort((a, b) => a.km - b.km)
              .slice(0, 2);
            airports = near.length
              ? near.map((a) => a.name + " " + a.km.toFixed(1) + " km").join(" / ")
              : "No mapped airport returned within 10 km";
            if (ok.length < 5) airports += " (partial data)";
          }
        }
        let obstacles = "Unavailable";
        if (results[5].status === "fulfilled") {
          const d = results[5].value,
            near = d.features
              .filter((f) => Number.isFinite(f.geometry?.x) && Number.isFinite(f.geometry?.y))
              .map((f) => ({
                a: f.attributes || {},
                km: distance(here, { lat: f.geometry.y, lon: f.geometry.x }),
              }))
              .filter((f) => f.km <= 0.804672)
              .sort((a, b) => a.km - b.km);
          obstacles = near.length
            ? near
                .slice(0, 2)
                .map(
                  (o) =>
                    String(o.a.Type_Code || "Obstacle").trim() +
                    " " +
                    (o.a.AGL > 0 ? o.a.AGL + " ft AGL" : "height unknown") +
                    " · " +
                    Math.round(o.km * 3280.84) +
                    " ft away",
                )
                .join(" / ")
            : "No mapped obstacle returned within 0.5 mi";
          if (d.exceededTransferLimit) obstacles += " (partial data)";
        }
        const rows = [
          [
            "FAA facility grid",
            compact(
              attributes(0),
              (a) =>
                String(a.CEILING) +
                " " +
                (a.UNIT || "") +
                " AGL" +
                (a.APT1_NAME ? " · " + a.APT1_NAME : ""),
            ),
          ],
          [
            "Controlled airspace",
            compact(
              attributes(1),
              (a) => "Class " + (a.CLASS || "?") + " · " + (a.NAME || "Unnamed"),
            ),
          ],
          [
            "Special-use airspace",
            compact(attributes(2), (a) => (a.NAME || "Unnamed") + " · " + (a.TYPE_CODE || "")),
          ],
          [
            "UAS security restrictions",
            compact(attributes(3), (a) => a.Facility || a.Airspace || "Mapped restriction"),
          ],
          ["Nearby airports", airports],
          ["Nearby FAA obstacles", obstacles],
        ];
        const cells = Array.from(
          { length: Math.ceil(rows.length / 2) },
          (_, i) =>
            "<tr>" +
            rows
              .slice(i * 2, i * 2 + 2)
              .map(
                ([name, value]) =>
                  "<td><strong>" +
                  escape(name) +
                  "</strong><br>" +
                  escape(value.length > 140 ? value.slice(0, 137) + "…" : value) +
                  "</td>",
              )
              .join("") +
            "</tr>",
        ).join("");
        return (
          '<section class="report-location"><h2>Location Check</h2><p class="report-location-meta">' +
          escape(site.method) +
          " · " +
          site.lat.toFixed(6) +
          ", " +
          site.lon.toFixed(6) +
          " · Checked " +
          escape(new Date().toLocaleString()) +
          "</p><table>" +
          cells +
          '</table><p class="report-note">Reference-point check only. The full route was not screened. Verify current TFRs, NOTAMs, authorizations, weather and site hazards. FAA and Esri data may be incomplete or unavailable.</p></section>'
        );
      }
