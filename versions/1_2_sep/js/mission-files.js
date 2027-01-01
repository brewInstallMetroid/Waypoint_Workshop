// Functions used by the application. Loaded before app.js.

      function parseMission(text) {
        const doc = new DOMParser().parseFromString(text, "application/xml");
        if (doc.querySelector("parsererror")) throw Error("Mission XML is not valid");
        const wp = doc.getElementsByTagNameNS("*", "Placemark");
        pts = [];
        for (const m of wp) {
          const c = m
            .getElementsByTagNameNS("*", "coordinates")[0]
            ?.textContent.trim()
            .split(/[\s,]+/)
            .map(Number);
          if (c?.length >= 2) pts.push({ lon: c[0], lat: c[1] });
        }
        const get = (t) => doc.getElementsByTagNameNS("*", t)[0]?.textContent;
        const alt = get("executeHeight"),
          spd = get("waypointSpeed"),
          gm = get("gimbalPitchRotateAngle"),
          fin = get("finishAction");
        if (alt) $("#alt").value = Number(alt);
        if (spd) $("#speed").value = Number(spd);
        $("#units").value = "metric";
        $("#alt").previousElementSibling.textContent = "Altitude (m)";
        $("#speed").previousElementSibling.textContent = "Speed (m/s)";
        if (gm) $("#gimbal").value = Number(gm);
        if (fin && $('#finish option[value="' + fin + '"]')) $("#finish").value = fin;
        const hm = get("executeHeightMode");
        if (hm && $('#heightmode option[value="' + hm + '"]')) $("#heightmode").value = hm;
      }

      function fitRoute() {
        if (!pts.length) return;
        center = {
          lat: pts.reduce((s, p) => s + p.lat, 0) / pts.length,
          lon: pts.reduce((s, p) => s + p.lon, 0) / pts.length,
        };
        zoom = baseMap === "sectional" ? 12 : 16;
        selected = 0;
        renderMap();
      }

      function esc(s) {
        return String(s).replace(
          /[<>&"']/g,
          (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" })[c],
        );
      }

      function num(v) {
        return Number(v).toFixed(6);
      }

      function build(points = pts) { //CDT
        if (points.length < 2) throw Error("Add at least two waypoints.");
        const profile = currentDroneProfile(),
          identity = aircraftIdentity();
        if (!identity)
          throw Error(
            "Register a DJI-generated KMZ from the selected aircraft in Camera and KMZ profile before exporting.",
          );
        const time = Date.now(),
          factor = $("#units").value === "imperial" ? 0.3048 : 1,
          alt = Number($("#alt").value) * factor,
          speed = Number($("#speed").value) * factor,
          gimbal = Number($("#gimbal").value),
          finish = $("#finish").value,
          loss = $("#lossAction").value,
          lossExit = loss === "continue" ? "goContinue" : "executeLostAction",
          lossBehavior = loss === "returnHome" ? "goBack" : loss === "land" ? "landing" : "hover",
          hm = $("#heightmode").value,
          action = $("#action").value,
          cameraMode = $("#cameraMode").value,
          cameraInterval = Number($("#interval").value);
        if (
          cameraMode === "camera" &&
          (!currentPhotoMode().intervals || !currentPhotoMode().intervals.includes(cameraInterval))
        )
          throw Error("Enter a positive camera shot interval.");
        if (!Number.isFinite(alt) || !Number.isFinite(speed) || speed <= 0)
          throw Error("Enter valid altitude and speed values.");
        if (points.some(isAutoAimPoint)) {
          if (hm !== "relativeToStartPoint")
            throw Error("Auto Aim requires height relative to takeoff.");
          if (
            points.filter(isAutoAimPoint).some((p) => {
              const pitch = waypointGimbalPitch(p);
              return !Number.isFinite(pitch) || pitch < -90 || pitch > 30;
            })
          )
            throw Error(
              "Auto Aim pitch is outside the supported range. Adjust POI elevation, altitude, or radius.",
            );
        }
        const header =
            '<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2" xmlns:wpml="http://www.dji.com/wpmz/1.0.2"><Document>',
          config = `<wpml:missionConfig><wpml:flyToWaylineMode>safely</wpml:flyToWaylineMode><wpml:finishAction>${finish}</wpml:finishAction><wpml:exitOnRCLost>${lossExit}</wpml:exitOnRCLost><wpml:executeRCLostAction>${lossBehavior}</wpml:executeRCLostAction><wpml:globalTransitionalSpeed>${speed}</wpml:globalTransitionalSpeed><wpml:droneInfo><wpml:droneEnumValue>${identity.droneEnum}</wpml:droneEnumValue><wpml:droneSubEnumValue>${identity.droneSubEnum}</wpml:droneSubEnumValue></wpml:droneInfo></wpml:missionConfig>`;
        let marks = "";
        points.forEach((p, i) => {
          const target =
              points[i].headingMode === "fixed" || points[i].headingMode === "route"
                ? null
                : points[i].poiCenter,
            heading =
              points[i].headingMode === "fixed"
                ? Number(points[i].headingDeg)
                : target
                  ? initialBearingDegrees(p, target)
                  : i < points.length - 1
                    ? (Math.atan2(points[i + 1].lon - p.lon, points[i + 1].lat - p.lat) * 180) /
                      Math.PI
                    : i > 0
                      ? (Math.atan2(p.lon - points[i - 1].lon, p.lat - points[i - 1].lat) * 180) /
                        Math.PI
                      : 0,
            waypointAltitude = waypointAltitudeMeters(points[i], alt),
            waypointSpeed = points[i].speedMps ?? speed,
            waypointGimbal = waypointGimbalPitch(points[i], gimbal),
            waypointAction =
              cameraMode === "camera"
                ? i === 0 || i === points.length - 1
                  ? "takePhoto"
                  : "none"
                : (points[i].action ?? action),
            poiPoint = target
              ? num(target.lat) + "," + num(target.lon) + "," + waypointAltitude
              : "0,0,0";
          const gimbalAction = `<wpml:action><wpml:actionId>1</wpml:actionId><wpml:actionActuatorFunc>gimbalRotate</wpml:actionActuatorFunc><wpml:actionActuatorFuncParam><wpml:gimbalHeadingYawBase>aircraft</wpml:gimbalHeadingYawBase><wpml:gimbalRotateMode>absoluteAngle</wpml:gimbalRotateMode><wpml:gimbalPitchRotateEnable>1</wpml:gimbalPitchRotateEnable><wpml:gimbalPitchRotateAngle>${waypointGimbal}</wpml:gimbalPitchRotateAngle><wpml:gimbalRollRotateEnable>0</wpml:gimbalRollRotateEnable><wpml:gimbalRollRotateAngle>0</wpml:gimbalRollRotateAngle><wpml:gimbalYawRotateEnable>0</wpml:gimbalYawRotateEnable><wpml:gimbalYawRotateAngle>0</wpml:gimbalYawRotateAngle><wpml:gimbalRotateTimeEnable>0</wpml:gimbalRotateTimeEnable><wpml:gimbalRotateTime>0</wpml:gimbalRotateTime><wpml:payloadPositionIndex>0</wpml:payloadPositionIndex></wpml:actionActuatorFuncParam></wpml:action>`,
            camAction =
              waypointAction === "none"
                ? ""
                : `<wpml:action><wpml:actionId>2</wpml:actionId><wpml:actionActuatorFunc>${waypointAction}</wpml:actionActuatorFunc><wpml:actionActuatorFuncParam><wpml:payloadPositionIndex>0</wpml:payloadPositionIndex></wpml:actionActuatorFuncParam></wpml:action>`,
            group = `<wpml:actionGroup><wpml:actionGroupId>${i + 1}</wpml:actionGroupId><wpml:actionGroupStartIndex>${i}</wpml:actionGroupStartIndex><wpml:actionGroupEndIndex>${i}</wpml:actionGroupEndIndex><wpml:actionGroupMode>parallel</wpml:actionGroupMode><wpml:actionTrigger><wpml:actionTriggerType>reachPoint</wpml:actionTriggerType></wpml:actionTrigger>${gimbalAction}${camAction}</wpml:actionGroup>`;
          marks += `<Placemark><Point><coordinates>${num(p.lon)},${num(p.lat)}</coordinates></Point><wpml:index>${i}</wpml:index><wpml:executeHeight>${waypointAltitude}</wpml:executeHeight><wpml:waypointSpeed>${waypointSpeed}</wpml:waypointSpeed><wpml:waypointHeadingParam><wpml:waypointHeadingMode>smoothTransition</wpml:waypointHeadingMode><wpml:waypointHeadingAngle>${heading.toFixed(3)}</wpml:waypointHeadingAngle><wpml:waypointPoiPoint>${poiPoint}</wpml:waypointPoiPoint><wpml:waypointHeadingAngleEnable>${target || points[i].headingMode === "fixed" ? 1 : 0}</wpml:waypointHeadingAngleEnable><wpml:waypointHeadingPathMode>followBadArc</wpml:waypointHeadingPathMode></wpml:waypointHeadingParam><wpml:waypointTurnParam><wpml:waypointTurnMode>${i === points.length - 1 ? "toPointAndStopWithContinuityCurvature" : "toPointAndPassWithContinuityCurvature"}</wpml:waypointTurnMode><wpml:waypointTurnDampingDist>0</wpml:waypointTurnDampingDist></wpml:waypointTurnParam><wpml:useStraightLine>0</wpml:useStraightLine>${group}</Placemark>`;
        });
        const intervalGroup = "";
        const way = `${header}${config}<Folder><wpml:templateId>0</wpml:templateId><wpml:executeHeightMode>${hm}</wpml:executeHeightMode><wpml:waylineId>0</wpml:waylineId><wpml:distance>0</wpml:distance><wpml:duration>0</wpml:duration><wpml:autoFlightSpeed>${speed}</wpml:autoFlightSpeed>${marks}${intervalGroup}</Folder></Document></kml>`,
          tmpl = `<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2" xmlns:wpml="http://www.dji.com/wpmz/1.0.2"><Document><wpml:author>Waypoint Workshop</wpml:author><wpml:createTime>${time}</wpml:createTime><wpml:updateTime>${time}</wpml:updateTime>${config}</Document></kml>`;
        return { "wpmz/template.kml": tmpl, "wpmz/waylines.wpml": way };
      }

      function crc32(a) {
        let c = ~0;
        for (const b of a) {
          c ^= b;
          for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
        }
        return ~c >>> 0;
      }

      function zipStore(files, mime = "application/vnd.google-earth.kmz") {
        const chunks = [],
          central = [];
        let offset = 0;
        for (const [name, str] of Object.entries(files)) {
          const n = enc.encode(name),
            d = str instanceof Uint8Array ? str : enc.encode(str),
            crc = crc32(d),
            h = new Uint8Array(30 + n.length),
            v = new DataView(h.buffer);
          v.setUint32(0, 0x04034b50, true);
          v.setUint16(4, 20, true);
          v.setUint32(14, crc, true);
          v.setUint32(18, d.length, true);
          v.setUint32(22, d.length, true);
          v.setUint16(26, n.length, true);
          h.set(n, 30);
          chunks.push(h, d);
          const c = new Uint8Array(46 + n.length),
            cv = new DataView(c.buffer);
          cv.setUint32(0, 0x02014b50, true);
          cv.setUint16(4, 20, true);
          cv.setUint16(6, 20, true);
          cv.setUint32(16, crc, true);
          cv.setUint32(20, d.length, true);
          cv.setUint32(24, d.length, true);
          cv.setUint16(28, n.length, true);
          cv.setUint32(42, offset, true);
          c.set(n, 46);
          central.push(c);
          offset += h.length + d.length;
        }
        const size = central.reduce((s, c) => s + c.length, 0),
          end = new Uint8Array(22),
          ev = new DataView(end.buffer);
        ev.setUint32(0, 0x06054b50, true);
        ev.setUint16(8, central.length, true);
        ev.setUint16(10, central.length, true);
        ev.setUint32(12, size, true);
        ev.setUint32(16, offset, true);
        return new Blob([...chunks, ...central, end], { type: mime });
      }

      async function readZip(buf) {
        const v = new DataView(buf),
          u8 = new Uint8Array(buf),
          out = {};
        let eocd = -1;
        for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65558); i--)
          if (v.getUint32(i, true) === 0x06054b50) {
            eocd = i;
            break;
          }
        if (eocd < 0) throw Error("ZIP directory missing");
        let pos = v.getUint32(eocd + 16, true),
          count = v.getUint16(eocd + 10, true);
        for (let i = 0; i < count; i++) {
          if (v.getUint32(pos, true) !== 0x02014b50) throw Error("Invalid ZIP entry");
          const method = v.getUint16(pos + 10, true),
            size = v.getUint32(pos + 20, true),
            nl = v.getUint16(pos + 28, true),
            xl = v.getUint16(pos + 30, true),
            cl = v.getUint16(pos + 32, true),
            local = v.getUint32(pos + 42, true),
            name = new TextDecoder().decode(u8.slice(pos + 46, pos + 46 + nl)),
            ln = v.getUint16(local + 26, true),
            lx = v.getUint16(local + 28, true),
            start = local + 30 + ln + lx,
            raw = u8.slice(start, start + size);
          let data = raw;
          if (method === 8) {
            const stream = new Blob([raw])
              .stream()
              .pipeThrough(new DecompressionStream("deflate-raw"));
            data = new Uint8Array(await new Response(stream).arrayBuffer());
          } else if (method !== 0) throw Error("Unsupported compression method " + method);
          out[name] = new TextDecoder().decode(data);
          pos += 46 + nl + xl + cl;
        }
        return out;
      }
