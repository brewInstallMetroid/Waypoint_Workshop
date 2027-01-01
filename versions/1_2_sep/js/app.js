      let deleting = false;
      const $ = (s) => document.querySelector(s),
        map = $("#map"),
        tiles = $("#tiles"),
        route = $("#route"),
        list = $("#list");
      const initialMapView = readStartupMapView();
      let centerlines = {},
        activeCenterline = -1;
      let pts = [],
        selected = -1,
        center = { lat: initialMapView.lat, lon: initialMapView.lon },
        zoom = initialMapView.zoom,
        drag = null,
        resizeDrag = null,
        template = null,
        areas = [],
        areaKinds = [],
        pois = [],
        mode = "waypoint",
        draw = [],
        undoStack = [],
        redoStack = [],
        baseMap = "satellite";
      initWaypointEditor();

      let didPan = false;
      initMapInteractions();
      $("#open").onclick = () => $("#file").click();
      $("#file").onchange = async (e) => {
        if (!e.target.files[0]) return;
        try {
          saveState();
          const f = e.target.files[0];
          if (/\.kml$/i.test(f.name)) {
            parseMission(await f.text());
          } else {
            const z = await readZip(await f.arrayBuffer());
            template = z["wpmz/template.kml"] || null;
            const xml = z["wpmz/waylines.wpml"] || z["waylines.wpml"];
            if (!xml) throw Error("No wpmz/waylines.wpml found");
            parseMission(xml);
          }
          $("#name").value = f.name.replace(/\.(kmz|kml)$/i, "");
          $("#status").textContent = `Loaded ${pts.length} waypoints from ${f.name}`;
          fitRoute();
          render();
        } catch (err) {
          alert("Could not open this route: " + err.message);
        }
      };
      $("#undo").onclick = undo;
      $("#redo").onclick = redo;
      $("#reset").onclick = () => {
        if (pts.length || areas.length || pois.length) saveState();
        pts = [];
        areas = [];
        areaKinds = [];
        pois = [];
        centerlines = {};
        activeCenterline = -1;
        draw = [];
        selected = -1;
        template = null;
        $("#name").value = "New waypoint mission";
        render();
      };

      $("#generate").onclick = generateCoverage;
      $("#generatePoi").onclick = generatePoiMission;
      $("#undo").onclick = undo;
      $("#redo").onclick = redo;
      $("#reset").onclick = () => {
        if (pts.length || areas.length || pois.length) saveState();
        pts = [];
        areas = [];
        areaKinds = [];
        pois = [];
        centerlines = {};
        activeCenterline = -1;
        draw = [];
        selected = -1;
        template = null;
        $("#name").value = "New waypoint mission";
        render();
      };
      document.addEventListener("keydown", (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
          e.preventDefault();
          e.shiftKey ? redo() : undo();
        }
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
          e.preventDefault();
          redo();
        }
      });
      $("#units").onchange = (e) => {
        const f = e.target.value === "imperial" ? 3.28084 : 0.3048;
        $("#alt").value = (Number($("#alt").value) * f).toFixed(2);
        $("#speed").value = (Number($("#speed").value) * f).toFixed(2);
        $("#poiElevation").value = (Number($("#poiElevation").value) * f).toFixed(2);
        $("#poiVerticalSpacing").value = (Number($("#poiVerticalSpacing").value) * f).toFixed(3);
        $("#poiStandOff").value = (Number($("#poiStandOff").value) * f).toFixed(2);
        $("#centerlineOffset").value = (Number($("#centerlineOffset").value) * f).toFixed(2);
        syncCenterlineControls();
        $("#poiStandOffLabel").textContent =
          e.target.value === "imperial" ? "Exterior stand-off (ft)" : "Exterior stand-off (m)";
        $("#poiStepLabel").textContent =
          e.target.value === "imperial" ? "Vertical spacing (ft)" : "Vertical spacing (m)";
        $("#poiElevationLabel").textContent =
          e.target.value === "imperial" ? "POI elevation (ft)" : "POI elevation (m)";
        updatePoiAimStatus();
        $("#alt").previousElementSibling.textContent =
          e.target.value === "imperial" ? "Altitude (ft)" : "Altitude (m)";
        $("#speed").previousElementSibling.textContent =
          e.target.value === "imperial" ? "Speed (ft/s)" : "Speed (m/s)";
        setLinkedValues("alt");
      };
      const standardIntervals = [2, 3, 5, 7, 10, 15, 20, 30, 60];
      const highIntervals = [5, 7, 10, 15, 20, 30, 60];
      const modeSpec = (value, height, intervals) => ({
        value,
        label: value + " MP",
        height,
        intervals,
        minInterval: intervals?.[0] ?? null,
      });
      const droneProfiles = {
        mavic4pro: {
          label: "DJI Mavic 4 Pro",
          sensorWidthMm: 18.57,
          focalLengthMm: 14.45,
          imageAspect: 3 / 2,
          defaultResolution: 25,
          resolutions: [
            modeSpec(25, 4096, standardIntervals),
            modeSpec(100, 8192, [10, 15, 20, 30, 60]),
          ],
          droneEnum: 68,
          droneSubEnum: 0,
          source: "https://www.dji.com/uk/mavic-4-pro/specs",
        },
        litoX1: {
          label: "DJI Lito X1",
          sensor: "1/1.3-inch CMOS",
          diagonalFovDeg: 82.1,
          imageAspect: 4 / 3,
          defaultResolution: 12,
          resolutions: [modeSpec(12, 3024, standardIntervals), modeSpec(48, 6048, null)],
          source: "https://www.dji.com/ca/lito-x1/specs",
        },
        mini4pro: {
          label: "DJI Mini 4 Pro",
          sensor: "1/1.3-inch CMOS",
          diagonalFovDeg: 82.1,
          imageAspect: 4 / 3,
          defaultResolution: 12,
          resolutions: [modeSpec(12, 3024, standardIntervals), modeSpec(48, 6048, highIntervals)],
          source: "https://www.dji.com/mini-4-pro/specs",
        },
        mini5pro: {
          label: "DJI Mini 5 Pro",
          sensor: "1-inch CMOS",
          diagonalFovDeg: 84,
          imageAspect: 4 / 3,
          defaultResolution: 12,
          resolutions: [modeSpec(12, 3072, standardIntervals), modeSpec(50, 6144, highIntervals)],
          source: "https://www.dji.com/uk/mini-5-pro/specs",
        },
        air3: {
          label: "DJI Air 3 · Wide camera",
          sensor: "1/1.3-inch CMOS",
          diagonalFovDeg: 82,
          imageAspect: 4 / 3,
          defaultResolution: 12,
          resolutions: [modeSpec(12, 3024, standardIntervals), modeSpec(48, 6048, highIntervals)],
          source: "https://www.dji.com/support/product/air-3",
        },
        air3s: {
          label: "DJI Air 3S · Wide camera",
          sensorWidthMm: 12.5,
          focalLengthMm: 8.67,
          imageAspect: 4 / 3,
          defaultResolution: 12,
          resolutions: [modeSpec(12, 3072, standardIntervals), modeSpec(50, 6144, highIntervals)],
          droneEnum: 68,
          droneSubEnum: 0,
          source: "https://www.dji.com/air-3s/specs",
        },
        air2s: {
          label: "DJI Air 2S · Wide camera",
          sensorWidthMm: 13.2,
          focalLengthMm: 8.38,
          imageAspect: 3 / 2,
          defaultResolution: 20,
          resolutions: [modeSpec(20, 3648, standardIntervals)],
          droneEnum: 68,
          droneSubEnum: 0,
          source: "https://www.dji.com/air-2s/specs",
        },
        mavic3: {
          label: "DJI Mavic 3 · Hasselblad",
          sensor: "4/3 CMOS",
          diagonalFovDeg: 84,
          imageAspect: 4 / 3,
          defaultResolution: 20,
          resolutions: [modeSpec(20, 3956, standardIntervals)],
          source: "https://www.dji.com/support/product/mavic-3",
        },
        mavic3classic: {
          label: "DJI Mavic 3 Classic",
          sensor: "4/3 CMOS",
          diagonalFovDeg: 84,
          imageAspect: 4 / 3,
          defaultResolution: 20,
          resolutions: [modeSpec(20, 3956, standardIntervals)],
          source: "https://www.dji.com/mavic-3-classic/specs",
        },
        mavic3pro: {
          label: "DJI Mavic 3 Pro · Hasselblad",
          sensor: "4/3 CMOS",
          diagonalFovDeg: 84,
          imageAspect: 4 / 3,
          defaultResolution: 20,
          resolutions: [modeSpec(20, 3956, standardIntervals)],
          source: "https://www.dji.com/mavic-3-pro/specs",
        },
      };

      const aircraftIdentityKey = "waypointAircraftIdentityV1";

      $("#cameraMode").onchange = () => {
        syncCameraControls();
        setLinkedValues("resolution");
      };
      $("#droneSelect").onchange = syncDroneProfile;
      initAircraftIdentityControls();
      for (const id of [
        "alt",
        "speed",
        "gimbal",
        "spacing",
        "overlap",
        "sideOverlap",
        "interval",
        "shutterSpeed",
      ]) {
        const el = $("#" + id);
        let timer;
        const update = () => {
          clearTimeout(timer);
          if (el.value.trim() === "") return;
          timer = setTimeout(() => setLinkedValues(id), 120);
        };
        el.addEventListener("input", update);
        el.addEventListener("change", () => {
          clearTimeout(timer);
          if (el.value.trim() !== "") setLinkedValues(id);
        });
      }
      $("#resolution").onchange = () => {
        syncCameraControls();
        syncAircraftProfileInfo();
        setLinkedValues("resolution");
      };
      $("#spacingunit").dataset.previous = $("#spacingunit").value;
      $("#spacingunit").onchange = () => setLinkedValues("spacingUnit");
      syncDroneProfile();
      for (const id of ["poiAutoAim", "poiElevation", "alt", "heightmode"])
        $("#" + id).addEventListener("input", updatePoiAimStatus);
      $("#heightmode").addEventListener("change", updatePoiAimStatus);
      for (const id of [
        "poiMode",
        "poiCircles",
        "poiVerticalSpacing",
        "poiDome",
        "poiTaper",
        "poiCount",
        "poiRouteSource",
        "poiFacing",
        "poiStandOff",
        "poiDomeProgression",
        "poiDomeNumber",
      ])
        $("#" + id).addEventListener("input", syncPoiModeControls);
      syncPoiModeControls();
      initCenterlineControls();
      syncCenterlineControls();
      $("#direction").addEventListener("change", syncFollowCenterline);
      const presetFields = [
        "poiRouteSource",
        "poiFacing",
        "poiStandOff",
        "poiDomeProgression",
        "poiDomeNumber",
        "poiMode",
        "poiCircles",
        "poiVerticalSpacing",
        "poiDome",
        "poiTaper",
        "poiCount",
        "poiAutoAim",
        "poiElevation",
        "droneSelect",
        "units",
        "alt",
        "speed",
        "gimbal",
        "action",
        "cameraMode",
        "finish",
        "lossAction",
        "heightmode",
        "spacing",
        "spacingunit",
        "direction",
        "crossPaths",
        "overlap",
        "sideOverlap",
        "resolution",
        "shutterSpeed",
        "interval",
        "reverse",
        "splitRule",
        "maxSegmentPoints",
        "maxSegmentMinutes",
      ];
      $("#savepreset").onclick = () => {
        const n = $("#presetname").value.trim();
        if (!n) return alert("Enter a preset name.");
        const all = JSON.parse(localStorage.getItem("waypointPresets") || "{}");
        all[n] = Object.fromEntries(
          presetFields.map((id) => [
            id,
            $("#" + id).type === "checkbox" ? $("#" + id).checked : $("#" + id).value,
          ]),
        );
        localStorage.setItem("waypointPresets", JSON.stringify(all));
        refreshPresets();
      };
      $("#loadpreset").onclick = () => {
        const n = $("#presets").value,
          all = JSON.parse(localStorage.getItem("waypointPresets") || "{}");
        if (all[n]) {
          for (const [id, v] of Object.entries(all[n])) {
            const el = $("#" + id);
            if (!el) continue;
            if (el.type === "checkbox")
              el.checked = typeof v === "boolean" ? v : v === "true" || v === "on";
            else el.value = v;
          }
          const imp = $("#units").value === "imperial";
          $("#alt").previousElementSibling.textContent = imp ? "Altitude (ft)" : "Altitude (m)";
          $("#speed").previousElementSibling.textContent = imp ? "Speed (ft/s)" : "Speed (m/s)";
          $("#spacingunit").dataset.previous = $("#spacingunit").value;
          $("#poiElevationLabel").textContent = imp ? "POI elevation (ft)" : "POI elevation (m)";
          $("#poiStepLabel").textContent = imp ? "Vertical spacing (ft)" : "Vertical spacing (m)";
          syncPoiModeControls();
          updatePoiAimStatus();
          syncDroneProfile();
          setLinkedValues("resolution");
          syncSplitFields();
        }
      };
      refreshPresets();

      const enc = new TextEncoder();

      $("#export").onclick = () => { //CDT
        try {
          const files = build(),
            blob = zipStore(files),
            a = document.createElement("a");
          a.href = URL.createObjectURL(blob);
          a.download =
            ($("#name").value.trim() || "waypoint-mission").replace(/[\\/:*?"<>|]/g, "_") + ".kmz";
          a.click();
          setTimeout(() => URL.revokeObjectURL(a.href), 1500);
          $("#status").textContent = `Exported ${pts.length} waypoint KMZ.`;
        } catch (e) {
          alert(e.message);
        }
      };

      $("#splitRule").onchange = syncSplitFields;
      for (const id of ["splitRule", "maxSegmentPoints", "maxSegmentMinutes"])
        $("#" + id).addEventListener("input", updateMissionSplitStatus);
      for (const id of [
        "alt",
        "speed",
        "gimbal",
        "cameraMode",
        "interval",
        "resolution",
        "shutterSpeed",
      ])
        $("#" + id).addEventListener("change", () => setTimeout(updateMissionSplitStatus, 0));
      syncSplitFields();
      $("#downloadSegments").onclick = async () => {
        try {
          const segments = splitMissionPoints();
          if (segments.length < 2)
            throw Error("This route fits in one KMZ. Use Download KMZ for a single mission.");
          const base =
              ($("#name").value.trim() || "mission")
                .replace(/[^a-z0-9_-]+/gi, "_")
                .replace(/^_+|_+$/g, "") || "mission",
            files = {};
          for (let i = 0; i < segments.length; i++) {
            const kmz = zipStore(build(segments[i])),
              bytes = new Uint8Array(await kmz.arrayBuffer());
            files[`${base}_Part_${String(i + 1).padStart(2, "0")}.kmz`] = bytes;
          }
          const batch = zipStore(files, "application/zip"),
            a = document.createElement("a");
          a.href = URL.createObjectURL(batch);
          a.download = `${base}_segments.zip`;
          a.click();
          setTimeout(() => URL.revokeObjectURL(a.href), 2000);
          $("#status").textContent =
            `Downloaded ${segments.length} KMZ mission files in a ZIP batch.`;
        } catch (e) {
          alert(e.message);
        }
      };
      $("#expandWaypoints").onclick = () => {
        const expanded = $(".panel").classList.toggle("waypoints-expanded");
        $("#expandWaypoints").textContent = expanded ? "Show settings" : "Expand list";
      };
      $("#saveStartupView").onclick = () => {
        try {
          localStorage.setItem(
            "waypointStartupView",
            JSON.stringify({ lat: center.lat, lon: center.lon, zoom }),
          );
          $("#status").textContent =
            `Opening map view saved at ${center.lat.toFixed(5)}, ${center.lon.toFixed(5)} (zoom ${zoom}).`;
        } catch {
          alert("Could not save the startup map view in this browser.");
        }
      };
      $("#printReport").onclick = printMissionReport;
      render();
      updateHistory();
      let mapStartupFrame = 0;
      if (typeof ResizeObserver !== "undefined") {
        const mapResizeObserver = new ResizeObserver(scheduleInitialMapRender);
        mapResizeObserver.observe(map);
      } else window.addEventListener("resize", scheduleInitialMapRender);
      requestAnimationFrame(() => requestAnimationFrame(scheduleInitialMapRender));
      requestAnimationFrame(refreshSpeedLimit);
      window.addEventListener(
        "load",
        () => {
          scheduleInitialMapRender();
          refreshSpeedLimit();
        },
        { once: true },
      );
      window.addEventListener("pageshow", () => {
        scheduleInitialMapRender();
        requestAnimationFrame(refreshSpeedLimit);
      });
      document.addEventListener("visibilitychange", () => {
        if (!document.hidden) scheduleInitialMapRender();
      });
