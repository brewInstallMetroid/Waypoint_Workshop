      function openWaypointEditor(i) {
        selected = i;
        renderPoints();
        const p = pts[i],
          factor = $("#units").value === "imperial" ? 0.3048 : 1,
          unit = $("#units").value === "imperial" ? 1 / 0.3048 : 1;
        $("#wpTitle").textContent = `Edit waypoint ${i + 1}`;
        $("#wpLat").value = p.lat;
        $("#wpLon").value = p.lon;
        $("#wpDefaults").checked = p.altitudeM == null && p.speedMps == null && p.gimbal == null;
        $("#wpAlt").value = waypointAltitudeMeters(p) * unit;
        $("#wpSpeed").value = p.speedMps == null ? $("#speed").value : p.speedMps * unit;
        $("#wpGimbal").value = waypointGimbalPitch(p).toFixed(1);
        $("#wpAction").value = p.action == null ? "default" : p.action;
        $("#wpHeadingMode").value = p.headingMode || (p.poiCenter ? "poi" : "route");
        $('#wpHeadingMode option[value="poi"]').disabled = !p.poiCenter;
        $("#wpHeading").value = p.headingDeg == null ? 0 : p.headingDeg;
        $("#wpAlt").disabled = $("#wpSpeed").disabled = $("#wpDefaults").checked;
        $("#wpGimbal").disabled = $("#wpDefaults").checked || isAutoAimPoint(p);
        $("#wpGimbal").previousElementSibling.textContent = isAutoAimPoint(p)
          ? "Gimbal pitch (°) · Auto Aim"
          : "Gimbal pitch (°)";
        $("#wpHeading").disabled = $("#wpHeadingMode").value !== "fixed";
        $("#wpEditor").showModal();
      }

      function initWaypointEditor() {
        $("#wpDefaults").onchange = () => {
          $("#wpAlt").disabled = $("#wpSpeed").disabled = $("#wpDefaults").checked;
          $("#wpGimbal").disabled = $("#wpDefaults").checked || isAutoAimPoint(pts[selected]);
        };
        $("#wpHeadingMode").onchange = () => {
          $("#wpHeading").disabled = $("#wpHeadingMode").value !== "fixed";
        };
        $("#wpCancel").onclick = () => $("#wpEditor").close();
        $("#wpSave").onclick = () => {
          const i = selected,
            p = pts[i],
            factor = $("#units").value === "imperial" ? 0.3048 : 1,
            lat = Number($("#wpLat").value),
            lon = Number($("#wpLon").value);
          if (
            !Number.isFinite(lat) ||
            !Number.isFinite(lon) ||
            Math.abs(lat) > 90 ||
            Math.abs(lon) > 180
          )
            return alert("Enter valid latitude and longitude values.");
          if (
            !$("#wpDefaults").checked &&
            (!Number.isFinite(Number($("#wpAlt").value)) ||
              !Number.isFinite(Number($("#wpSpeed").value)) ||
              Number($("#wpSpeed").value) <= 0 ||
              !Number.isFinite(Number($("#wpGimbal").value)))
          )
            return alert("Enter valid altitude, speed, and gimbal values.");
          if (
            $("#wpHeadingMode").value === "fixed" &&
            !Number.isFinite(Number($("#wpHeading").value))
          )
            return alert("Enter a valid heading angle.");
          saveState();
          p.lat = lat;
          p.lon = lon;
          if ($("#wpDefaults").checked) {
            delete p.altitudeM;
            delete p.speedMps;
            delete p.gimbal;
          } else {
            p.altitudeM = Number($("#wpAlt").value) * factor;
            p.speedMps = Number($("#wpSpeed").value) * factor;
            if (!isAutoAimPoint(p)) p.gimbal = Number($("#wpGimbal").value);
          }
          p.action = $("#wpAction").value === "default" ? undefined : $("#wpAction").value;
          p.headingMode = $("#wpHeadingMode").value;
          p.headingDeg = p.headingMode === "fixed" ? Number($("#wpHeading").value) : undefined;
          $("#wpEditor").close();
          render();
        };

        $("#wpEditor").addEventListener("click", (e) => {
          e.stopPropagation();
        });

        $("#wpDelete").onclick = () => { //CDT
          deleting = true;
          if (selected < 0) return;
          saveState();
          pts.splice(selected, 1);
          selected = Math.min(selected, pts.length - 1);
          $("#wpEditor").close();
          render();
          deleting = false;
        };
      }
