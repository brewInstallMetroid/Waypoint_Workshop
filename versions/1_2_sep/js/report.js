// Functions used by the application. Loaded before app.js.

      function cameraActionName(v) {
        return (
          {
            none: "No action",
            takePhoto: "Take photo",
            startRecord: "Start recording",
            stopRecord: "Stop recording",
          }[v] || v
        );
      }

      async function printMissionReport() {
        const w = window.open("", "_blank");
        if (!w) {
          alert("Allow pop-ups for this app to open the printable report.");
          return;
        }
        const unit = $("#units").value,
          imperial = unit === "imperial",
          toDisplay = (x) => x * (imperial ? 3.28084 : 1),
          distUnit = imperial ? "ft" : "m",
          globalSpeed = Number($("#speed").value) * (imperial ? 0.3048 : 1),
          totalDistance = pts
            .slice(0, -1)
            .reduce((sum, p, i) => sum + distanceMeters(p, pts[i + 1]), 0),
          duration = estimateRouteSeconds(pts),
          cameraMode = $("#cameraMode").value,
          interval = Number($("#interval").value),
          globalAction = $("#action").value,
          photoCount =
            cameraMode === "camera"
              ? estimatedTimedPhotoCount(pts, interval)
              : pts.filter((p) => (p.action ?? globalAction) === "takePhoto").length,
          headingLabel = (p) =>
            p.headingMode === "fixed"
              ? `Fixed ${Number(p.headingDeg || 0).toFixed(0)}°`
              : p.headingMode === "poi" || p.poiCenter
                ? "Face POI"
                : "Follow route",
          pointRows = pts
            .map((p, i) => {
              const alt = toDisplay(waypointAltitudeMeters(p)),
                speed = toDisplay(p.speedMps ?? globalSpeed),
                gimbal = waypointGimbalPitch(p),
                act =
                  cameraMode === "camera"
                    ? i === 0
                      ? "Start timed capture"
                      : i === pts.length - 1
                        ? "Stop timed capture"
                        : "Timed capture active"
                    : cameraActionName(p.action ?? globalAction);
              return `<tr><td>${i + 1}</td><td>${p.lat.toFixed(7)}</td><td>${p.lon.toFixed(7)}</td><td>${alt.toFixed(1)} ${imperial ? "ft" : "m"}</td><td>${speed.toFixed(1)} ${imperial ? "ft/s" : "m/s"}</td><td>${Number(gimbal).toFixed(0)}°</td><td>${esc(headingLabel(p))}</td><td>${esc(act)}</td></tr>`;
            })
            .join(""),
          summaryItems = [
            ["Mission", esc($("#name").value || "New waypoint mission")],
            ["Aircraft", esc(currentDroneProfile().label)],
            ["Created", new Date().toLocaleString()],
            ["Map layer", esc($("#maptype").selectedOptions[0]?.textContent || baseMap)],
            ["Waypoints", String(pts.length)],
            ["Route distance", `${toDisplay(totalDistance).toFixed(1)} ${distUnit}`],
            [
              "Estimated flight time",
              `${Math.floor(duration / 60)} min ${Math.round(duration % 60)} sec`,
            ],
            ["Estimated photos", String(photoCount)],
            [
              "Altitude",
              `${Number($("#alt").value).toFixed(1)} ${imperial ? "ft" : "m"} (relative to takeoff)`,
            ],
            ["Speed", `${Number($("#speed").value).toFixed(1)} ${imperial ? "ft/s" : "m/s"}`],
            ["Gimbal pitch", `${Number($("#gimbal").value).toFixed(0)}°`],
            ["Camera activation", cameraMode === "camera" ? "Camera interval" : "Waypoint action"],
            ["Resolution", `${$("#resolution").value} MP`],
            ["Shot interval", cameraMode === "camera" ? `${interval.toFixed(1)} sec` : "Inactive"],
            ["Shutter speed", `1/${$("#shutterSpeed").value} sec`],
            ["Blur speed limit", `${$("#speedLimit").value} ${imperial ? "ft/s" : "m/s"}`],
            ["Forward overlap", `${$("#overlap").value}%`],
            ["Side overlap", `${$("#sideOverlap").value}%`],
            ["Cross pass", $("#crossPaths").checked ? "Yes" : "No"],
            [
              "Path spacing",
              `${Number($("#spacing").value).toFixed(1)} ${$("#spacingunit").value}`,
            ],
            [
              "Camera action",
              cameraMode === "camera" ? "Timed photo" : cameraActionName(globalAction),
            ],
            [
              "Finish action",
              esc($("#finish").selectedOptions[0]?.textContent || $("#finish").value),
            ],
            [
              "Loss of signal",
              esc($("#lossAction").selectedOptions[0]?.textContent || $("#lossAction").value),
            ],
            [
              "Height reference",
              esc($("#heightmode").selectedOptions[0]?.textContent || $("#heightmode").value),
            ],
          ],
          summaryRows = Array.from({ length: Math.ceil(summaryItems.length / 2) }, (_, r) => {
            const a = summaryItems[r * 2],
              b = summaryItems[r * 2 + 1];
            return `<tr><th>${a[0]}</th><td>${a[1]}</td>${b ? `<th>${b[0]}</th><td>${b[1]}</td>` : "<th></th><td></td>"}</tr>`;
          }).join(""),
          snapshot = map.cloneNode(true),
          mapW = Math.max(1, map.clientWidth),
          mapH = Math.max(1, map.clientHeight);
        snapshot
          .querySelectorAll(
            ".maptools,.hint,.maperror,dialog,.view3d-toggle,.ml-launch,.transmission-controls,.pf-map-tools,.pf-feature-popup,.pf-overlay,.view3d-panel,.ml-view",
          )
          .forEach((e) => e.remove());
        snapshot.style.width = `${mapW}px`;
        snapshot.style.height = `${mapH}px`;
        snapshot.style.position = "relative";
        snapshot.style.flex = "none";
        snapshot.style.transformOrigin = "top left";
        w.document.body.textContent = "Preparing mission map and Location Check…";
        const locationHtml = await missionReportLocationHtml(
          missionReportSite(pts, areas, pois, center),
        );
        if (w.closed) return;
        const styleText = document.querySelector("style").textContent,
          html = `<!doctype html><html><head><meta charset="utf-8"><title>${esc($("#name").value || "Mission")} — Mission Summary</title><style>${styleText}
@page{size:portrait;margin:0.45in}html,body{height:auto;display:block;background:#fff!important;color:#17212a!important;font:10pt/1.35 Arial,sans-serif}.report{max-width:10.2in;margin:0 auto}.report-head{display:flex;justify-content:space-between;align-items:flex-end;border-bottom:2px solid #225f8c;padding-bottom:8px;margin-bottom:12px}.report-head h1{font-size:22pt;margin:0;color:#17324a}.report-head small{color:#526575}.report-grid{display:grid;grid-template-columns:1fr;gap:10px;align-items:start}.map-frame{height:5.05in;width:100%;overflow:hidden;border:1px solid #aab7c1;background:#dfe6eb;display:flex;align-items:center;justify-content:center}.map-canvas{position:relative;flex:none}.map-canvas .mapbox{border:0;overflow:hidden;cursor:default}.summary h2,.waypoint-title{font-size:13pt;color:#17324a;margin:0 0 6px}.summary table,.waypoints{width:100%;border-collapse:collapse}.summary th,.summary td,.waypoints th,.waypoints td{border:1px solid #d4dce2;padding:4px 6px;text-align:left;vertical-align:top}.summary table{font-size:8.5pt}.summary th{width:17%;background:#eff3f6;font-weight:600}.summary td{width:33%;overflow-wrap:anywhere}.waypoint-title{margin-top:16px}.waypoints{font-size:8pt}.waypoints thead{display:table-header-group}.waypoints th{background:#eaf0f4}.report-note{font-size:8pt;color:#586774;margin-top:8px}.report .attribution{font-size:7pt}@media print{.report{max-width:none}.waypoint-section{break-before:page}.map-frame{-webkit-print-color-adjust:exact;print-color-adjust:exact}.report-head,.summary,.waypoints{break-inside:avoid}}@media screen{body{padding:18px;background:#f1f4f6!important}.report{background:#fff;padding:18px;box-shadow:0 2px 12px #0002}.map-frame{height:480px}}

.report-grid{display:block}.report-location{margin-top:10px}.report-location h2,.report-grid>section:first-child h2{font-size:13pt;color:#17324a;margin:0 0 5px}.report-location-meta{font-size:8pt;color:#526575;margin:0 0 5px}.report-location table{width:100%;border-collapse:collapse;table-layout:fixed;font-size:8pt}.report-location td{width:50%;vertical-align:top;border:1px solid #d4dce2;padding:4px 6px;overflow-wrap:anywhere}.report-location strong{color:#17324a}.report-grid .summary{margin-top:14px}
@media print{.map-frame{height:4.1in}.report-location{break-inside:avoid}.report-grid .summary{break-before:auto;break-inside:auto;margin-top:12px}.report-grid .summary h2{break-after:avoid}.report-grid .summary table,.report-grid .summary tbody{break-inside:auto}.report-grid .summary tr{break-inside:avoid}.waypoint-section{break-before:auto;break-inside:auto}.waypoint-title{break-after:avoid}.waypoints{break-inside:auto}.waypoints tr{break-inside:avoid}.report-location td{-webkit-print-color-adjust:exact;print-color-adjust:exact}}
</style></head><body><main class="report"><div class="report-head"><h1>Mission Summary</h1><small>Waypoint Workshop · ${esc(currentDroneProfile().label)}</small></div><div class="report-grid"><section><h2>Map and flight path</h2><div class="map-frame"><div class="map-canvas" style="width:${mapW}px;height:${mapH}px">${snapshot.outerHTML}</div></div></section>${locationHtml}<section class="summary"><h2>Mission settings and estimates</h2><table>${summaryRows}</table><p class="report-note">Distance, flight time, and photo count are estimates. Timed capture starts at waypoint 1 and stops at the final waypoint; set the same camera interval in DJI Fly. Actual results vary with turns, transitions, wind, and aircraft behavior. Review the route and safety settings in DJI Fly before flight.</p></section></div><section class="waypoint-section"><h2 class="waypoint-title">Waypoint details</h2>${pts.length ? `<table class="waypoints"><thead><tr><th>#</th><th>Latitude</th><th>Longitude</th><th>Altitude</th><th>Speed</th><th>Gimbal</th><th>Heading</th><th>Camera action</th></tr></thead><tbody>${pointRows}</tbody></table>` : "<p>No waypoints have been added.</p>"}</section></main><script>window.addEventListener('load',()=>{const frame=document.querySelector('.map-frame'),canvas=document.querySelector('.map-canvas'),shot=canvas.querySelector('.mapbox'),imgs=[...canvas.querySelectorAll('img')],wait=Promise.all(imgs.map(im=>im.complete?Promise.resolve():new Promise(resolve=>{im.onload=im.onerror=resolve;setTimeout(resolve,4500)})));Promise.race([wait,new Promise(resolve=>setTimeout(resolve,5000))]).then(()=>{const scale=Math.min(frame.clientWidth/${mapW},frame.clientHeight/${mapH});canvas.style.width=(${mapW}*scale)+'px';canvas.style.height=(${mapH}*scale)+'px';shot.style.transform='scale('+scale+')';window.focus();setTimeout(()=>window.print(),250)})});<\/script></body></html>`; //scriptEmbedded
        w.document.open();
        w.document.write(html);
        w.document.close();
      }
