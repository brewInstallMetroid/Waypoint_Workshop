// Functions used by the application. Loaded before app.js.

      function currentDroneProfile() {
        return droneProfiles[$("#droneSelect").value] || droneProfiles.mavic4pro;
      }

      function currentPhotoMode() {
        const p = currentDroneProfile();
        return (
          p.resolutions.find((m) => m.value === Number($("#resolution").value)) || p.resolutions[0]
        );
      }

      function cameraOptics(profile = currentDroneProfile()) {
        const aspect = profile.imageAspect;
        if (profile.sensorWidthMm && profile.focalLengthMm) {
          const width = profile.sensorWidthMm / profile.focalLengthMm;
          return { widthToFocal: width, heightToFocal: width / aspect };
        }
        // DJI publishes diagonal FOV. Convert to the horizontal and vertical
        // image angles using the still-photo aspect ratio.
        const diagonal = 2 * Math.tan((profile.diagonalFovDeg * Math.PI) / 360);
        const height = diagonal / Math.sqrt(aspect * aspect + 1);
        return { widthToFocal: height * aspect, heightToFocal: height };
      }

      function intervalMinimum() {
        return currentPhotoMode().minInterval ?? 2;
      }

      function supportedIntervalAtLeast(seconds) {
        const values = currentPhotoMode().intervals;
        if (!values) return null;
        return values.find((v) => v >= seconds - 0.00001) ?? values[values.length - 1];
      }

      function syncCameraControls() {
        const camera = $("#cameraMode"),
          option = camera.querySelector('option[value="camera"]');
        option.disabled = !currentPhotoMode().intervals;
        if (option.disabled && camera.value === "camera") camera.value = "waypoint";
        $("#intervalField").style.display = camera.value === "camera" ? "" : "none";
        $("#action").disabled = camera.value === "camera";
        $("#interval").min = String(intervalMinimum());
      }

      function syncDroneProfile() {
        const p = currentDroneProfile(),
          res = $("#resolution"),
          current = Number(res.value);
        res.innerHTML = p.resolutions
          .map((m) => '<option value="' + m.value + '">' + m.label + "</option>")
          .join("");
        res.value = String(
          p.resolutions.some((m) => m.value === current) ? current : p.defaultResolution,
        );
        syncCameraControls();
        refreshSpeedLimit();
        setLinkedValues("resolution");
        syncAircraftProfileInfo();
      }

      function savedAircraftIdentities() {
        try {
          return JSON.parse(localStorage.getItem(aircraftIdentityKey) || "{}") || {};
        } catch {
          return {};
        }
      }

      function aircraftIdentity() {
        const profile = currentDroneProfile(),
          saved = savedAircraftIdentities()[$("#droneSelect").value];
        if (saved && Number.isInteger(saved.droneEnum) && Number.isInteger(saved.droneSubEnum))
          return saved;
        if (Number.isInteger(profile.droneEnum) && Number.isInteger(profile.droneSubEnum))
          return { droneEnum: profile.droneEnum, droneSubEnum: profile.droneSubEnum, legacy: true };
        return null;
      }

      function syncAircraftProfileInfo() {
        const p = currentDroneProfile(),
          mode = currentPhotoMode(),
          identity = aircraftIdentity();
        const timed = mode.intervals
          ? "Timed intervals: " + mode.intervals.join(", ") + " s."
          : "DJI does not list timed capture for this resolution. Use waypoint actions or 12 MP.";
        const exportStatus = identity
          ? identity.legacy
            ? "Using the existing shared KMZ aircraft ID. Verify against a DJI-generated file for this model."
            : "Matching KMZ aircraft ID registered."
          : "Register a DJI-generated KMZ from this exact aircraft before exporting.";
        $("#aircraftProfileInfo").textContent = p.label + " · " + timed + " " + exportStatus;
        $("#aircraftSpecLink").href = p.source;
        $("#clearAircraftIdentity").disabled = !savedAircraftIdentities()[$("#droneSelect").value];
      }

      function initAircraftIdentityControls() {
        $("#registerAircraft").onclick = () => $("#aircraftReferenceFile").click();
        $("#aircraftReferenceFile").onchange = async (e) => {
          const file = e.target.files[0],
            key = $("#droneSelect").value,
            profile = currentDroneProfile();
          if (!file) return;
          try {
            const zip = await readZip(await file.arrayBuffer()),
              xml = zip["wpmz/waylines.wpml"] || zip["wpmz/template.kml"];
            if (!xml) throw Error("No DJI mission XML found in this KMZ.");
            const doc = new DOMParser().parseFromString(xml, "application/xml"),
              info = doc.getElementsByTagNameNS("*", "droneInfo")[0];
            const read = (tag) => info?.getElementsByTagNameNS("*", tag)[0]?.textContent.trim();
            const a = read("droneEnumValue"),
              b = read("droneSubEnumValue");
            if (!/^\d+$/.test(a || "") || !/^\d+$/.test(b || ""))
              throw Error("The KMZ does not contain a valid aircraft ID.");
            if (
              !confirm(
                "Confirm that this KMZ was created by " +
                  profile.label +
                  ". Register aircraft ID " +
                  a +
                  " / " +
                  b +
                  " for this profile?",
              )
            )
              return;
            const all = savedAircraftIdentities();
            all[key] = { droneEnum: Number(a), droneSubEnum: Number(b) };
            localStorage.setItem(aircraftIdentityKey, JSON.stringify(all));
            syncAircraftProfileInfo();
          } catch (err) {
            alert("Could not register the KMZ: " + err.message);
          } finally {
            e.target.value = "";
          }
        };
        $("#clearAircraftIdentity").onclick = () => {
          const all = savedAircraftIdentities();
          delete all[$("#droneSelect").value];
          localStorage.setItem(aircraftIdentityKey, JSON.stringify(all));
          syncAircraftProfileInfo();
        };
      }

      function groundFootprint(altM, pitchDeg = Number($("#gimbal").value)) {
        const { widthToFocal, heightToFocal } = cameraOptics(),
          delta = ((90 + pitchDeg) * Math.PI) / 180,
          hx = widthToFocal / 2,
          vy = heightToFocal / 2,
          corners = [];
        for (const u of [-1, 1])
          for (const v of [-1, 1]) {
            const dx = Math.sin(delta) - v * vy * Math.cos(delta),
              dy = u * hx,
              dz = Math.cos(delta) + v * vy * Math.sin(delta);
            if (dz <= 0.01) return null;
            corners.push({ along: (altM * dx) / dz, cross: (altM * dy) / dz });
          }
        const xs = corners.map((p) => p.along),
          crossNear = (2 * altM * hx) / (Math.cos(delta) + vy * Math.sin(delta)),
          crossFar = (2 * altM * hx) / (Math.cos(delta) - vy * Math.sin(delta));
        return { along: Math.max(...xs) - Math.min(...xs), cross: Math.min(crossNear, crossFar) };
      }

      function blurSpeedLimitMps() {
        const { heightToFocal } = cameraOptics(),
          pixels = currentPhotoMode().height,
          h = altitudeMeters(),
          shutter = Number($("#shutterSpeed").value),
          pitch = Number($("#gimbal").value),
          delta = ((90 + pitch) * Math.PI) / 180,
          nearDen = Math.cos(delta) + (heightToFocal / 2) * Math.sin(delta);
        return shutter > 0 && h > 0 && nearDen > 0
          ? ((h * heightToFocal) / pixels / (nearDen * nearDen)) * shutter
          : NaN;
      }

      function updateOverlapWarning() {
        const el = $("#overlapWarning");
        if (!el) return;
        const pitch = Number($("#gimbal").value),
          foot = groundFootprint(altitudeMeters(), pitch),
          overrides = pts.filter(
            (p) => p.gimbal != null && Math.abs(p.gimbal - pitch) > 0.5,
          ).length,
          msg = [];
        if (!foot)
          msg.push(
            "At this pitch, part of the camera frame points above the horizon, so overlap cannot be estimated.",
          );
        else if (Math.abs(pitch + 90) > 0.5)
          msg.push(
            `Oblique overlap at ${pitch.toFixed(0)}° assumes flat ground and camera tilt aligned with the flight direction; POI orbit estimates are approximate.`,
          );
        if (overrides)
          msg.push(
            `${overrides} waypoint gimbal override${overrides === 1 ? "" : "s"} differ from the mission angle; the single overlap estimate does not cover those points.`,
          );
        el.textContent = msg.join(" ");
        el.hidden = !msg.length;
      }

      function spacingMeters() {
        return Number($("#spacing").value) * ($("#spacingunit").value === "ft" ? 0.3048 : 1);
      }

      function writeSpacingMeters(v) {
        $("#spacing").value = (v * ($("#spacingunit").value === "ft" ? 3.28084 : 1)).toFixed(2);
      }

      function altitudeMeters() {
        return Number($("#alt").value) * ($("#units").value === "imperial" ? 0.3048 : 1);
      }

      function speedMps() {
        return Number($("#speed").value) * ($("#units").value === "imperial" ? 0.3048 : 1);
      }

      function writeSpeedMps(v) {
        $("#speed").value = (v * ($("#units").value === "imperial" ? 3.28084 : 1)).toFixed(2);
      }

      function refreshSpeedLimit() {
        const limit = blurSpeedLimitMps(),
          factor = $("#units").value === "imperial" ? 3.28084 : 1;
        $("#speedLimitLabel").textContent =
          $("#units").value === "imperial" ? "Blur speed limit (ft/s)" : "Blur speed limit (m/s)";
        $("#speedLimit").value = Number.isFinite(limit) ? (limit * factor).toFixed(2) : "";
      }

      function setLinkedValues(changed) {
        refreshSpeedLimit();
        updateOverlapWarning();
        const h = altitudeMeters(),
          foot = groundFootprint(h, Number($("#gimbal").value));
        if (!foot) return;
        const cross = foot.cross,
          sideTarget = Math.max(25, Math.min(95, Number($("#sideOverlap").value) || 80));
        if (changed === "spacingUnit") {
          const oldFeet = $("#spacingunit").dataset.previous === "ft",
            newFeet = $("#spacingunit").value === "ft";
          if (oldFeet !== newFeet)
            $("#spacing").value = (
              Number($("#spacing").value) * (newFeet ? 3.28084 : 0.3048)
            ).toFixed(2);
          $("#spacingunit").dataset.previous = $("#spacingunit").value;
          changed = "spacing";
        }
        if (changed === "spacing")
          $("#sideOverlap").value = Math.max(
            0,
            Math.min(95, 100 * (1 - spacingMeters() / cross)),
          ).toFixed(1);
        else if (changed === "alt" || changed === "sideOverlap" || changed === "gimbal")
          writeSpacingMeters(cross * (1 - sideTarget / 100));
        const limit = blurSpeedLimitMps(),
          current = speedMps();
        if ($("#cameraMode").value !== "camera") {
          if (Number.isFinite(limit) && current > limit) writeSpeedMps(limit);
          return;
        }
        const forward =
            foot.along * (1 - Math.max(25, Math.min(95, Number($("#overlap").value) || 80)) / 100),
          min = intervalMinimum();
        let speed = current,
          interval = Number($("#interval").value);
        if (!(h > 0 && speed > 0 && forward > 0 && cross > 0 && limit > 0)) return;
        if (changed === "interval") {
          interval = Math.max(min, Number.isFinite(interval) ? interval : min);
          speed = Math.min(forward / (interval + 0.1), limit);
          if (speed < forward / (interval + 0.1)) interval = forward / speed - 0.1;
          writeSpeedMps(speed);
        } else if (changed === "speed") {
          speed = Math.min(speed, limit);
          interval = forward / speed - 0.1;
          if (interval < min) {
            interval = min;
            speed = Math.min(forward / (min + 0.1), limit);
          }
          writeSpeedMps(speed);
        } else if (changed === "resolution" || changed === "shutterSpeed") {
          interval = Math.max(min, Number.isFinite(interval) ? interval : min);
          speed = forward / (interval + 0.1);
          if (speed > limit) {
            speed = limit;
            interval = forward / speed - 0.1;
          }
          writeSpeedMps(speed);
        } else {
          speed = Math.min(speed, limit);
          interval = forward / speed - 0.1;
          if (interval < min) {
            interval = min;
            speed = Math.min(forward / (min + 0.1), limit);
          }
          writeSpeedMps(speed);
        }
        const supported = supportedIntervalAtLeast(interval);
        if (supported !== null) {
          if (supported > interval) {
            speed = Math.min(speed, forward / (supported + 0.1), limit);
            writeSpeedMps(speed);
          }
          interval = supported;
        }
        $("#interval").value = interval.toFixed(1);
        $("#interval").min = String(min);
      }

      function refreshPresets() {
        const all = JSON.parse(localStorage.getItem("waypointPresets") || "{}"),
          s = $("#presets");
        s.innerHTML = Object.keys(all)
          .map((n) => `<option>${esc(n)}</option>`)
          .join("");
      }

      function initialBearingDegrees(a, b) {
        const rad = (x) => (x * Math.PI) / 180,
          lat1 = rad(a.lat),
          lat2 = rad(b.lat),
          dLon = rad(b.lon - a.lon),
          y = Math.sin(dLon) * Math.cos(lat2),
          x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
        return (Math.atan2(y, x) * 180) / Math.PI;
      }

      function distanceMeters(a, b) {
        const rad = (x) => (x * Math.PI) / 180,
          R = 6371000,
          dLat = rad(b.lat - a.lat),
          dLon = rad(b.lon - a.lon),
          v =
            Math.sin(dLat / 2) ** 2 +
            Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
        return 2 * R * Math.asin(Math.sqrt(v));
      }

      function flightLegDistance(a, b) {
        return Math.hypot(
          distanceMeters(a, b),
          waypointAltitudeMeters(b) - waypointAltitudeMeters(a),
        );
      }

      function estimateRouteSeconds(route = pts) {
        const base = Math.max(0.1, speedMps());
        return route
          .slice(0, -1)
          .reduce(
            (sum, p, i) =>
              sum + flightLegDistance(p, route[i + 1]) / Math.max(0.1, p.speedMps ?? base),
            0,
          );
      }

      function splitMissionPoints(route = pts) {
        if (route.length < 2) return [];
        const rule = $("#splitRule").value,
          configuredCount = Math.max(
            2,
            Math.min(100, Math.floor(Number($("#maxSegmentPoints").value) || 100)),
          ),
          maxPoints = rule === "time" ? 100 : configuredCount,
          maxSeconds =
            rule === "waypoints"
              ? Infinity
              : Math.max(1, Number($("#maxSegmentMinutes").value) || 20) * 60,
          base = Math.max(0.1, speedMps()),
          segments = [];
        let current = [route[0]],
          elapsed = 0;
        for (let i = 0; i < route.length - 1; i++) {
          const a = route[i],
            b = route[i + 1],
            legTime = flightLegDistance(a, b) / Math.max(0.1, a.speedMps ?? base);
          if (legTime > maxSeconds)
            throw Error(
              `Leg ${i + 1} to ${i + 2} is estimated at ${Math.ceil(legTime / 60)} minutes, longer than the selected segment time limit.`,
            );
          if (
            current.length > 1 &&
            (current.length + 1 > maxPoints || elapsed + legTime > maxSeconds)
          ) {
            segments.push(current);
            current = [a];
            elapsed = 0;
          }
          current.push(b);
          elapsed += legTime;
        }
        if (current.length > 1) segments.push(current);
        return segments;
      }

      function timeLabel(seconds) {
        const total = Math.max(0, Math.round(seconds)),
          m = Math.floor(total / 60),
          s = total % 60;
        return `${m}:${String(s).padStart(2, "0")}`;
      }

      function estimatedTimedPhotoCount(route = pts, interval = Number($("#interval").value)) {
        if (route.length < 2 || !Number.isFinite(interval) || interval <= 0) return 0;
        return Math.floor(estimateRouteSeconds(route) / interval) + 1;
      }

      function updateMissionSplitStatus() {
        const banner = $("#missionLimitBanner"),
          preview = $("#splitPreview"),
          button = $("#downloadSegments");
        if (!banner || !preview || !button) return;
        const mins = Math.max(1, Number($("#maxSegmentMinutes").value) || 20),
          waypoints = Math.max(
            2,
            Math.min(100, Math.floor(Number($("#maxSegmentPoints").value) || 100)),
          ),
          secs = estimateRouteSeconds(),
          interval = Number($("#interval").value);
        const overPoints =
            pts.length > 100 || ($("#splitRule").value !== "time" && pts.length > waypoints),
          overTime = $("#splitRule").value !== "waypoints" && secs > mins * 60;
        banner.classList.toggle("warn", overPoints || overTime);
        if (overPoints || overTime) $("#splitDetails").open = true;
        banner.innerHTML = `Mission size: ${pts.length} waypoints · ${timeLabel(secs)} estimated route time · limit ${waypoints} points / ${mins} min${overPoints || overTime ? " — exceeds a selected limit" : ""}${$("#cameraMode").value === "camera" ? `<br>Timed photos: ${pts.length < 2 ? "add at least two waypoints" : `about ${estimatedTimedPhotoCount(pts, interval)} at ${interval}s over ${timeLabel(secs)} · starts at waypoint 1, stops at waypoint ${pts.length}`}; set ${interval}s in DJI Fly.` : ""}`;
        if (pts.length < 2) {
          preview.textContent = "Add at least two waypoints to preview mission segments.";
          button.disabled = true;
          return;
        }
        try {
          const segments = splitMissionPoints();
          preview.innerHTML = segments
            .map(
              (seg, i) =>
                `<div><b>Segment ${i + 1}</b>: ${seg.length} waypoints · ${timeLabel(estimateRouteSeconds(seg))}</div>`,
            )
            .join("");
          button.disabled = segments.length < 2;
          button.textContent =
            segments.length > 1
              ? `Download ${segments.length} KMZ files (ZIP)`
              : "Mission fits in one KMZ";
        } catch (e) {
          preview.textContent = e.message;
          button.disabled = true;
          button.textContent = "Cannot split with these limits";
        }
      }

      function syncSplitFields() {
        const byTime = $("#splitRule").value === "time",
          byPoints = $("#splitRule").value === "waypoints";
        $("#maxSegmentPoints").disabled = byTime;
        $("#maxSegmentMinutes").disabled = byPoints;
        updateMissionSplitStatus();
      }
