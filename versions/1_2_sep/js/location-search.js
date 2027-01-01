      //script5
      /* Location search for the standalone Waypoint Workshop page. */
      (() => {
        const input = document.getElementById("search");
        const go = document.getElementById("locate");
        const endpoint = "https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/";
        const popup = document.createElement("div");
        popup.id = "location-results";
        popup.hidden = true;
        document.body.appendChild(popup);
        input.setAttribute("role", "combobox");
        input.setAttribute("aria-autocomplete", "list");
        input.setAttribute("aria-controls", "location-options");
        input.setAttribute("aria-expanded", "false");
        input.setAttribute("aria-label", "Search for a place, address or latitude and longitude");
        input.setAttribute("autocomplete", "off");
        input.placeholder = "Search address, place or coordinates";
        input.title = "Searches are sent to Esri. Coordinates work without a connection.";

        let timer,
          controller,
          revision = 0,
          items = [],
          active = -1,
          open = false;
        function cancel() {
          clearTimeout(timer);
          revision++;
          if (controller) controller.abort();
          controller = null;
        }
        function position() {
          if (!open) return;
          const r = input.getBoundingClientRect();
          const width = Math.min(Math.max(r.width, 300), window.innerWidth - 16);
          const below = window.innerHeight - r.bottom - 12,
            above = r.top - 12;
          const up = below < 160 && above > below;
          popup.style.width = width + "px";
          popup.style.left = Math.max(8, Math.min(r.left, window.innerWidth - width - 8)) + "px";
          popup.style.top = up ? "auto" : r.bottom + 4 + "px";
          popup.style.bottom = up ? window.innerHeight - r.top + 4 + "px" : "auto";
          popup.style.maxHeight = Math.max(80, Math.min(360, up ? above : below)) + "px";
        }
        function close() {
          open = false;
          popup.hidden = true;
          input.setAttribute("aria-expanded", "false");
          input.removeAttribute("aria-activedescendant");
          active = -1;
        }
        function show(list, message = "") {
          items = list;
          active = -1;
          popup.replaceChildren();
          const options = document.createElement("div");
          options.id = "location-options";
          options.setAttribute("role", "listbox");
          options.setAttribute("aria-label", "Location results");
          list.forEach((item, i) => {
            const row = document.createElement("div");
            row.id = "location-option-" + i;
            row.className = "location-option";
            row.setAttribute("role", "option");
            row.setAttribute("aria-selected", "false");
            const name = document.createElement("span");
            name.textContent = item.text;
            row.appendChild(name);
            if (item.detail) {
              const detail = document.createElement("small");
              detail.textContent = item.detail;
              row.appendChild(detail);
            }
            row.addEventListener("pointerdown", (e) => e.preventDefault());
            row.addEventListener("click", () => select(i));
            options.appendChild(row);
          });
          popup.appendChild(options);
          if (message) {
            const status = document.createElement("div");
            status.className = "location-status";
            status.setAttribute("role", "status");
            status.textContent = message;
            popup.appendChild(status);
          }
          const credit = document.createElement("div");
          credit.className = "location-credit";
          credit.textContent = "Geocoding by Esri";
          popup.appendChild(credit);
          open = true;
          popup.hidden = false;
          input.setAttribute("aria-expanded", "true");
          input.removeAttribute("aria-activedescendant");
          position();
        }
        function highlight(i) {
          if (!items.length) return;
          active = (i + items.length) % items.length;
          popup.querySelectorAll('[role="option"]').forEach((row, j) => {
            row.setAttribute("aria-selected", String(j === active));
            if (j === active) row.scrollIntoView({ block: "nearest" });
          });
          input.setAttribute("aria-activedescendant", "location-option-" + active);
        }
        function coordinates(q) {
          const m = q.match(
            /^\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*(?:,\s*|\s+)([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*$/,
          );
          if (!m) return null;
          const lat = Number(m[1]),
            lon = Number(m[2]);
          return { lat, lon, valid: Math.abs(lat) <= 85.05112878 && Math.abs(lon) <= 180 };
        }
        function moveTo(lat, lon, level) {
          if (
            !Number.isFinite(lat) ||
            !Number.isFinite(lon) ||
            Math.abs(lat) > 85.05112878 ||
            Math.abs(lon) > 180
          ) {
            show([], "Coordinates are outside the supported map range.");
            return;
          }
          center = { lat, lon };
          zoom = baseMap === "sectional" ? Math.min(12, level) : Math.max(2, Math.min(19, level));
          renderMap();
          close();
        }
        function zoomFor(candidate) {
          const type = candidate.attributes?.Addr_type || "";
          const caps = {
            PointAddress: 18,
            Subaddress: 18,
            StreetAddress: 18,
            StreetName: 16,
            POI: 17,
            Postal: 13,
            PostalExt: 15,
            Locality: 13,
            District: 12,
            City: 12,
            AdminArea: 10,
            State: 8,
            Country: 6,
          };
          const cap = caps[type] || 16;
          // Address extents often include padding unrelated to the desired street-level view.
          if (["PointAddress", "Subaddress", "StreetAddress"].includes(type)) return cap;
          const e = candidate.extent;
          if (
            !e ||
            ![e.xmin, e.xmax, e.ymin, e.ymax].every(Number.isFinite) ||
            e.xmax <= e.xmin ||
            e.ymax <= e.ymin ||
            e.xmax - e.xmin > 180 ||
            Math.abs(e.ymin) > 85 ||
            Math.abs(e.ymax) > 85
          )
            return cap;
          const a = project(e.ymin, e.xmin, 0),
            b = project(e.ymax, e.xmax, 0);
          const mapElement = document.getElementById("map");
          const w = Math.max(100, mapElement.clientWidth * 0.75);
          const h = Math.max(100, mapElement.clientHeight * 0.75);
          const fit = Math.floor(
            Math.log2(
              Math.min(
                w / Math.max(0.001, Math.abs(b.x - a.x)),
                h / Math.max(0.001, Math.abs(b.y - a.y)),
              ),
            ),
          );
          return Math.max(2, Math.min(cap, fit));
        }
        async function request(operation, params) {
          if (controller) controller.abort();
          const local = new AbortController();
          controller = local;
          const id = ++revision;
          const p = new URLSearchParams({ f: "json", ...params });
          p.set("location", center.lon + "," + center.lat);
          p.set("distance", "50000");
          const response = await fetch(endpoint + operation + "?" + p, { signal: local.signal });
          if (!response.ok) throw Error("Search service unavailable");
          const data = await response.json();
          if (id !== revision) throw new DOMException("Cancelled", "AbortError");
          if (data.error) throw Error(data.error.message || "Search service unavailable");
          return data;
        }
        function failure(e) {
          if (e.name !== "AbortError")
            show([], "Search unavailable. Try again or enter latitude, longitude.");
        }
        async function suggest(q) {
          try {
            const data = await request("suggest", { text: q, maxSuggestions: "7" });
            if (input.value.trim() !== q || document.activeElement !== input) return;
            const suggestions = (data.suggestions || []).map((s) => ({
              text: s.text,
              key: s.magicKey,
              collection: s.isCollection,
            }));
            show(
              suggestions,
              suggestions.length
                ? ""
                : "No suggestions. Add a city or state, or enter coordinates.",
            );
          } catch (e) {
            failure(e);
          }
        }
        async function resolve(q, key) {
          show([], "Looking up location…");
          try {
            const params = {
              SingleLine: q,
              outFields: "Addr_type,PlaceName,City,Region",
              maxLocations: "7",
            };
            if (key) params.magicKey = key;
            const data = await request("findAddressCandidates", params);
            const candidates = (data.candidates || []).filter(
              (c) => c.location && Number.isFinite(c.location.x) && Number.isFinite(c.location.y),
            );
            if (key && candidates.length) {
              const c = candidates[0];
              input.value = c.address || q;
              moveTo(c.location.y, c.location.x, zoomFor(c));
            } else if (candidates.length === 1) {
              const c = candidates[0];
              input.value = c.address || q;
              moveTo(c.location.y, c.location.x, zoomFor(c));
            } else {
              show(
                candidates.map((c) => ({
                  text: c.address || q,
                  detail: c.attributes?.Addr_type || "",
                  candidate: c,
                })),
                candidates.length
                  ? "Choose a result to move the map."
                  : "No match. Try adding a city or state.",
              );
            }
          } catch (e) {
            failure(e);
          }
        }
        function select(i) {
          const item = items[i];
          if (!item) return;
          cancel();
          if (item.candidate) {
            input.value = item.text;
            const c = item.candidate;
            moveTo(c.location.y, c.location.x, zoomFor(c));
          } else {
            input.value = item.text;
            resolve(item.text, item.collection ? null : item.key);
          }
        }
        function submit() {
          const q = input.value.trim();
          cancel();
          if (!q) {
            close();
            return;
          }
          const coord = coordinates(q);
          if (coord) {
            if (!coord.valid) {
              show([], "Enter latitude from −85.05 to 85.05 and longitude from −180 to 180.");
              return;
            }
            moveTo(coord.lat, coord.lon, 16);
            return;
          }
          if (open && active >= 0) {
            select(active);
            return;
          }
          resolve(q, null);
        }
        input.addEventListener("input", () => {
          cancel();
          close();
          const q = input.value.trim();
          if (q.length < 3 || coordinates(q)) return;
          timer = setTimeout(() => suggest(q), 400);
        });
        input.addEventListener("keydown", (e) => {
          if (e.key === "Escape") {
            cancel();
            close();
            e.preventDefault();
          } else if ((e.key === "ArrowDown" || e.key === "ArrowUp") && open && items.length) {
            e.preventDefault();
            highlight(
              active < 0
                ? e.key === "ArrowDown"
                  ? 0
                  : items.length - 1
                : active + (e.key === "ArrowDown" ? 1 : -1),
            );
          } else if (e.key === "Enter") {
            e.preventDefault();
            if (open && active >= 0) select(active);
            else submit();
          }
        });
        input.addEventListener("blur", () => {
          cancel();
          close();
        });
        go.addEventListener("pointerdown", (e) => e.preventDefault());
        go.onclick = submit;
        document.addEventListener("pointerdown", (e) => {
          if (e.target !== input && e.target !== go && !popup.contains(e.target)) {
            cancel();
            close();
          }
        });
        window.addEventListener("resize", position);
        window.addEventListener("scroll", position, true);
      })();
