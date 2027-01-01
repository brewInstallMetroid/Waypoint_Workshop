// Functions used by the application. Loaded before app.js.

      function finishArea() {
        if (draw.length >= 3) {
          saveState();
          areas.push(draw.slice());
          areaKinds.push("polygon");
        }
        draw = [];
        render();
      }

      function generateCoverage() {
        if (!areas.length) {
          alert("Draw a polygon or rectangle first.");
          return;
        }
        const spacing =
          Number($("#spacing").value) * ($("#spacingunit").value === "ft" ? 0.3048 : 1);
        if (!(spacing > 0)) {
          alert("Enter a positive path spacing.");
          return;
        }
        if ($("#direction").value === "followCenterline") {
          generateFollowCenterline(spacing);
          return;
        }
        const poly = areas[coverageAreaIndex()],
          lat0 = poly.reduce((s, p) => s + p.lat, 0) / poly.length,
          scaleX = 111320 * Math.cos((lat0 * Math.PI) / 180),
          scaleY = 110574,
          theta = (Number($("#direction").value) * Math.PI) / 180;
        function makePass(angle) {
          const uv = poly.map((p) => {
              const x = (p.lon - center.lon) * scaleX,
                y = (p.lat - center.lat) * scaleY;
              return {
                x: x * Math.cos(angle) + y * Math.sin(angle),
                y: -x * Math.sin(angle) + y * Math.cos(angle),
              };
            }),
            vmin = Math.min(...uv.map((p) => p.y)),
            vmax = Math.max(...uv.map((p) => p.y)),
            out = [];
          for (let v = vmin; v <= vmax + 0.01; v += spacing) {
            const crosses = [];
            for (let i = 0; i < uv.length; i++) {
              const a = uv[i],
                b = uv[(i + 1) % uv.length];
              if ((a.y <= v && b.y > v) || (b.y <= v && a.y > v))
                crosses.push(a.x + ((v - a.y) * (b.x - a.x)) / (b.y - a.y));
            }
            crosses.sort((a, b) => a - b);
            for (let k = 0; k + 1 < crosses.length; k += 2) {
              const ends = [crosses[k], crosses[k + 1]];
              if ((out.length / 2) % 2) ends.reverse();
              for (const u of ends) {
                const x = u * Math.cos(angle) - v * Math.sin(angle),
                  y = u * Math.sin(angle) + v * Math.cos(angle);
                out.push({ lat: center.lat + y / scaleY, lon: center.lon + x / scaleX });
              }
            }
          }
          return out;
        }
        let created = makePass(theta);
        if ($("#crossPaths").checked) {
          let second = makePass(theta + Math.PI / 2);
          if (
            second.length > 1 &&
            distanceMeters(created[created.length - 1], second[second.length - 1]) <
              distanceMeters(created[created.length - 1], second[0])
          )
            second.reverse();
          created = created.concat(second);
        }
        if ($("#reverse").value === "yes") created.reverse();
        if (created.length < 2) {
          alert("The area is too small for the chosen path spacing.");
          return;
        }
        saveState();
        pts = created;
        selected = 0;
        render();
        $("#status").textContent =
          `Generated ${pts.length} coverage waypoints${$("#crossPaths").checked ? " across two perpendicular passes" : ""}.`;
      }
