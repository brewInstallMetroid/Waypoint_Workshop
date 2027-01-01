// Functions used by the application. Loaded before app.js.

      function saveState() {//CDT
        undoStack.push(
          JSON.stringify({ pts, areas, areaKinds, pois, selected, centerlines, activeCenterline }),
        );
        if (undoStack.length > 100) undoStack.shift();
        redoStack = [];
        updateHistory();
      }

      function restoreState(s) {
        const q = JSON.parse(s);
        pts = q.pts;
        areas = q.areas || [];
        areaKinds = q.areaKinds || [];
        pois = q.pois || [];
        centerlines = q.centerlines || {};
        activeCenterline = q.activeCenterline ?? -1;
        selected = q.selected;
        render();
      }

      function updateHistory() {
        $("#undo").disabled = !undoStack.length;
        $("#redo").disabled = !redoStack.length;
      }

      function undo() {
        if (!undoStack.length) return;
        redoStack.push(
          JSON.stringify({ pts, areas, areaKinds, pois, selected, centerlines, activeCenterline }),
        );
        restoreState(undoStack.pop());
        updateHistory();
      }

      function redo() {
        if (!redoStack.length) return;
        undoStack.push(
          JSON.stringify({ pts, areas, areaKinds, pois, selected, centerlines, activeCenterline }),
        );
        restoreState(redoStack.pop());
        updateHistory();
      }
