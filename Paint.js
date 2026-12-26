function Paint (container, settings) {
	this.eventHandlers = {};
	this.settings = this.utils.merge(this.utils.copy(settings), this.defaultSettings);

	this.container = container;
	this.container.classList.add("paint-container");
	this.boundingBoxList = [];

	this.scale = [1, 1]; // Used for horizontal and vertical mirror
	this.rotation = 0; // Rotation in degrees
	this.textRotation = this.normalizeTextRotation(this.settings.textRotation);
	
	this.frames = []; // The frames that will be displayed
	// Contains objects of the form: {leftTop: [0,0], width: 500, height: 100, shift: 200, opacity: 0.4}

	this.layerStates = {}; // layer id -> { id, name, background, public, local, canvases }
	this.layerOrder = []; // layer ids from bottom to top
	this.activeLayerId = 0;
	this.hiddenLayers = {}; // layer id -> true when hidden for this user
	this.loadingImage = null;
	this.requestUserChunk = null;
	this.initialLayerDefinitions = [
		{ id: 0, name: "Layer 1" },
		{ id: 1, name: "Layer 2" },
		{ id: 2, name: "Layer 3" }
	];

	this.addCanvas(container);
	this.resize();

	this.controlContainer = container.appendChild(document.createElement("div"));
	this.controlContainer.className = "control-container";
	this.controls = new Controls(this.controlContainer, this.createControlArray());
	this.hiddenControls = {};
	if (Array.isArray(this.settings.customControls)) {
		for (var customControlIndex = 0; customControlIndex < this.settings.customControls.length; customControlIndex++) {
			this.addControl(this.settings.customControls[customControlIndex]);
		}
	}
	if (Array.isArray(this.settings.hiddenControls)) {
		for (var hiddenControlIndex = 0; hiddenControlIndex < this.settings.hiddenControls.length; hiddenControlIndex++) {
			this.setControlVisible(this.settings.hiddenControls[hiddenControlIndex], false);
		}
	}
	this.syncTextRotationControl();

	this.addCoordDom(container);
	if (this.settings.showGrid) this.setGridVisible(true);

	// Set tool values
	this.changeTool("brush");
	this.setColor(new tinycolor());
	this.changeToolSize(5, true);

	$(this.controls.byName["tool-color"].input).spectrum("set", this.current_color);

	this.localDrawings = [];
	this.paths = {};
	this.localUserPaths = [];
	this.patchImages = {};
	this.movePlacement = null;
	this.imagePlacement = null;

	// Drawings that have not yet finalized
	// The server still has to write them to image
	// They could still be undone
	this.publicdrawings = [];
	
	this.altPressed = false;
	this.disableDrawing = false;
	this.rightClick = false;
	this.leftClick = false;
	this.shortcutsDisabled = false;
	this.loadShortcuts();
	this.keyMap = []; // https://stackoverflow.com/questions/29266602/javascript-when-having-pressed-2-keys-simultaneously-down-leaving-one-of-them

	window.addEventListener("resize", this.resize.bind(this));
	window.addEventListener("keypress", this.keypress.bind(this));
	window.addEventListener("keydown", this.keydown.bind(this));
	window.addEventListener("keyup", this.keyup.bind(this));
	window.addEventListener('wheel', this.wheel.bind(this));

	//addEventListener didn't work
	window.onmouseout = function detectAltTab() {
		this.altPressed = false;
	}.bind(this);
	
	//introJs().setOptions({ 'tooltipPosition': 'auto', 'showProgress': true }).start();
}

Paint.prototype.MAX_RANDOM_COORDS = 1048576;
Paint.prototype.FIX_CANVAS_PIXEL_SIZE = 0;
Paint.prototype.PATH_PRECISION = 1000;
Paint.prototype.MIN_PATH_WIDTH = 1.001;
Paint.prototype.FILL_MAX_PIXELS = 500000;
Paint.prototype.FILL_WARNING_THRESHOLD = 50000;
Paint.prototype.FILL_MAX_RECTS = 20000;
Paint.prototype.MOVE_MAX_PIXELS = 500000;
Paint.prototype.MOVE_MAX_IMAGE_CHARS = 4000000;
Paint.prototype.IMAGE_IMPORT_MAX_PIXELS = 500000;
Paint.prototype.IMAGE_IMPORT_MAX_IMAGE_CHARS = 4000000;
Paint.prototype.IMAGE_IMPORT_INITIAL_SIZE = 256;

Paint.prototype.defaultSettings = {
	maxSize: 100,
	maxLineLength: 200,
	brushSizeInput: "slider",
	textRotation: 0,
	showGrid: false,
	gridSize: 50,
	gridColor: "rgba(0, 0, 0, 0.25)",
	gridLineWidth: 1,
	hiddenControls: [],
	customControls: []
};

Paint.prototype.defaultShortcuts = [
	{ id: "brush", label: "Brush tool", key: 66 },
	{ id: "eraser", label: "Eraser tool", key: 69 },
	{ id: "fill", label: "Fill tool", key: 70 },
	{ id: "blend", label: "Blend tool", key: 68 },
	{ id: "spray", label: "Spray tool", key: 83 },
	{ id: "grab", label: "Grab tool", key: 71 },
	{ id: "line", label: "Line tool", key: 76 },
	{ id: "curve", label: "Curve tool", key: 85 },
	{ id: "picker", label: "Picker tool", key: 80 },
	{ id: "text", label: "Text tool", key: 84 },
	{ id: "zoom", label: "Zoom tool", key: 90 },
	{ id: "toggleColor", label: "Toggle color selector", key: 67 },
	{ id: "horizontalMirror", label: "Toggle horizontal mirror", key: 77 },
	{ id: "verticalMirror", label: "Toggle vertical mirror", key: 75 },
	{ id: "toggleAdvancedOptions", label: "Toggle advanced options", key: 65 }
];

Paint.prototype.SHORTCUT_STORAGE_KEY = "paintjs-keybindings";

Paint.prototype.normalizeShortcutKey = function normalizeShortcutKey (key) {
	key = parseInt(key, 10);
	if (isNaN(key)) return NaN;
	if (key >= 97 && key <= 122) key -= 32;
	return key;
};

Paint.prototype.isValidShortcutKey = function isValidShortcutKey (key) {
	key = this.normalizeShortcutKey(key);
	return key >= 65 && key <= 90;
};

Paint.prototype.getShortcutKeyName = function getShortcutKeyName (key) {
	key = this.normalizeShortcutKey(key);
	if (key >= 65 && key <= 90) return String.fromCharCode(key);
	return "?";
};

Paint.prototype.getShortcutLabel = function getShortcutLabel (actionId) {
	for (var k = 0; k < this.defaultShortcuts.length; k++) {
		if (this.defaultShortcuts[k].id === actionId) return this.defaultShortcuts[k].label;
	}
	return actionId;
};

Paint.prototype.loadShortcuts = function loadShortcuts () {
	this.shortcuts = {};
	for (var k = 0; k < this.defaultShortcuts.length; k++) {
		var def = this.defaultShortcuts[k];
		this.shortcuts[def.id] = def.key;
	}

	var stored = null;
	try {
		var raw = localStorage.getItem(this.SHORTCUT_STORAGE_KEY);
		if (raw) stored = JSON.parse(raw);
	} catch (e) {
		stored = null;
	}
	if (!stored || typeof stored !== "object") return;

	// A complete saved keybinding set can contain swaps between default keys,
	// so apply it as a whole when every action has a unique valid key.
	var hasOwn = Object.prototype.hasOwnProperty;
	var complete = true;
	var storedKeys = {};
	var usedKeys = {};
	for (var k = 0; k < this.defaultShortcuts.length; k++) {
		var actionId = this.defaultShortcuts[k].id;
		if (!hasOwn.call(stored, actionId)) {
			complete = false;
			break;
		}
		var candidate = this.normalizeShortcutKey(stored[actionId]);
		if (!this.isValidShortcutKey(candidate) || usedKeys[candidate]) {
			complete = false;
			break;
		}
		storedKeys[actionId] = candidate;
		usedKeys[candidate] = actionId;
	}
	if (complete) {
		for (var actionId in storedKeys) {
			this.shortcuts[actionId] = storedKeys[actionId];
		}
		return;
	}

	// Ignore invalid or partial stored data that would introduce duplicate keys
	usedKeys = {};
	for (var k = 0; k < this.defaultShortcuts.length; k++) {
		var def = this.defaultShortcuts[k];
		usedKeys[def.key] = def.id;
	}
	for (var k = 0; k < this.defaultShortcuts.length; k++) {
		var actionId = this.defaultShortcuts[k].id;
		if (!hasOwn.call(stored, actionId)) continue;
		var candidate = this.normalizeShortcutKey(stored[actionId]);
		if (!this.isValidShortcutKey(candidate)) continue;
		var owner = usedKeys[candidate];
		if (owner !== undefined && owner !== actionId) continue;
		if (candidate !== this.shortcuts[actionId]) {
			delete usedKeys[this.shortcuts[actionId]];
			this.shortcuts[actionId] = candidate;
			usedKeys[candidate] = actionId;
		}
	}
};

Paint.prototype.saveShortcuts = function saveShortcuts () {
	try {
		localStorage.setItem(this.SHORTCUT_STORAGE_KEY, JSON.stringify(this.shortcuts));
	} catch (e) {
		console.error("Could not save keybindings", e);
	}
};

Paint.prototype.getKeybindingActions = function getKeybindingActions () {
	var actions = [];
	for (var k = 0; k < this.defaultShortcuts.length; k++) {
		var def = this.defaultShortcuts[k];
		var key = this.shortcuts[def.id];
		actions.push({
			id: def.id,
			label: def.label,
			key: key,
			keyName: this.getShortcutKeyName(key)
		});
	}
	return actions;
};

Paint.prototype.getKeybindingKey = function getKeybindingKey (actionId) {
	return this.shortcuts[actionId];
};

Paint.prototype.getShortcutActionId = function getShortcutActionId (key) {
	key = this.normalizeShortcutKey(key);
	for (var k = 0; k < this.defaultShortcuts.length; k++) {
		var actionId = this.defaultShortcuts[k].id;
		if (this.shortcuts[actionId] === key) return actionId;
	}
	// Keep the old "v" picker shortcut working unless it is assigned to something else
	if (key === 86) return "picker";
	return null;
};

Paint.prototype.setKeybinding = function setKeybinding (actionId, key) {
	if (!this.shortcuts.hasOwnProperty(actionId)) {
		return { success: false, error: "Unknown action." };
	}
	key = this.normalizeShortcutKey(key);
	if (!this.isValidShortcutKey(key)) {
		return { success: false, error: "Keybindings must be a letter from A to Z." };
	}
	for (var k = 0; k < this.defaultShortcuts.length; k++) {
		var otherId = this.defaultShortcuts[k].id;
		if (otherId !== actionId && this.shortcuts[otherId] === key) {
			return {
				success: false,
				error: "That key is already used by " + this.getShortcutLabel(otherId) + "."
			};
		}
	}
	this.shortcuts[actionId] = key;
	this.saveShortcuts();
	return { success: true, keyName: this.getShortcutKeyName(key) };
};

Paint.prototype.resetKeybindings = function resetKeybindings () {
	this.shortcuts = {};
	for (var k = 0; k < this.defaultShortcuts.length; k++) {
		var def = this.defaultShortcuts[k];
		this.shortcuts[def.id] = def.key;
	}
	try {
		localStorage.removeItem(this.SHORTCUT_STORAGE_KEY);
	} catch (e) {
		console.error("Could not reset keybindings", e);
	}
};

Paint.prototype.applyShortcut = function applyShortcut (actionId) {
	if (actionId === "toggleColor") {
		$(this.controls.byName["tool-color"].input).spectrum("toggle");
	} else if (actionId === "horizontalMirror") {
		this.setHorizontalMirror(this.scale[0] == 1);
	} else if (actionId === "verticalMirror") {
		this.setVerticalMirror(this.scale[1] == 1);
	} else if (actionId === "toggleAdvancedOptions") {
		this.dispatchEvent({
			type: "toggleadvancedoptions"
		});
	} else {
		this.changeTool(actionId);
	}
};

// Redraws everything taking into account mirroring and rotation
Paint.prototype.redrawAll = function redrawAll () {
	for (var k = 0; k < this.canvasArray.length; k++) {
		var ctx = this.canvasArray[k].getContext("2d");

		ctx.save();
		ctx.setTransform(1, 0, 0, 1, 0, 0);
		ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
		ctx.restore();

		ctx.setTransform(
			this.scale[0], 0, 0,
			this.scale[1], this.canvasArray[k].width / 2, this.canvasArray[k].height / 2
		);

		ctx.rotate(this.rotation * Math.PI / 180);
		ctx.translate(-this.canvasArray[k].width / 2, -this.canvasArray[k].height / 2);
	}

	for (var layerIndex = 0; layerIndex < this.layerOrder.length; layerIndex++) {
		var layerState = this.layerStates[this.layerOrder[layerIndex]];
		if (!layerState) continue;
		layerState.background.redrawOnce();
		layerState.public.redrawOnce();
		layerState.local.redrawOnce();
	}

	this.redrawPaths();
	this.redrawFrames();
	this.redrawGrid();
};

// Draws a client-side grid overlay; it is not part of the exported/synced image.
Paint.prototype.redrawGrid = function redrawGrid () {
	if (!this.gridCanvas || !this.gridContext) return;

	var context = this.gridContext;
	context.save();
	context.setTransform(1, 0, 0, 1, 0, 0);
	context.clearRect(0, 0, this.gridCanvas.width, this.gridCanvas.height);
	context.restore();

	if (!this.settings.showGrid) return;

	var view = this.public;
	if (!view) return;
	var size = Number(this.settings.gridSize);
	if (!isFinite(size) || size <= 0) return;

	var zoom = view.zoom;
	if (size * zoom < 4) return;
	var left = view.leftTopX;
	var top = view.leftTopY;
	var width = this.gridCanvas.width;
	var height = this.gridCanvas.height;

	context.beginPath();
	var firstX = Math.ceil(left / size) * size;
	for (var worldX = firstX; worldX <= left + width / zoom; worldX += size) {
		var screenX = Math.round((worldX - left) * zoom) + 0.5;
		context.moveTo(screenX, 0);
		context.lineTo(screenX, height);
	}
	var firstY = Math.ceil(top / size) * size;
	for (var worldY = firstY; worldY <= top + height / zoom; worldY += size) {
		var screenY = Math.round((worldY - top) * zoom) + 0.5;
		context.moveTo(0, screenY);
		context.lineTo(width, screenY);
	}
	context.strokeStyle = this.settings.gridColor || "rgba(0, 0, 0, 0.25)";
	context.lineWidth = Number(this.settings.gridLineWidth) || 1;
	context.stroke();
};

Paint.prototype.setGridVisible = function setGridVisible (visible) {
	this.settings.showGrid = !!visible;
	if (this.controls && this.controls.byName && this.controls.byName["toggle-grid"] && this.controls.byName["toggle-grid"].input) {
		this.controls.byName["toggle-grid"].input.classList.toggle("paint-toggle-active", this.settings.showGrid);
	}
	this.redrawGrid();
	this.dispatchEvent({
		type: "gridchange",
		visible: this.settings.showGrid,
		size: this.settings.gridSize
	});
};

Paint.prototype.toggleGrid = function toggleGrid () {
	this.setGridVisible(!this.settings.showGrid);
};

Paint.prototype.setGridSize = function setGridSize (size) {
	size = Number(size);
	if (!isFinite(size) || size <= 0) return;
	this.settings.gridSize = size;
	this.redrawGrid();
	this.dispatchEvent({
		type: "gridchange",
		visible: !!this.settings.showGrid,
		size: this.settings.gridSize
	});
};

Paint.prototype.setCaptype = function setCaptype (value) {
    this.captype= value;
};

Paint.prototype.setHorizontalMirror = function setHorizontalMirror (value) {
	this.scale[0] = value ? -1 : 1;
	this.redrawAll();

	this.dispatchEvent({
		type: "canvaschange",
		rotation: this.rotation,
		scale: this.scale
	});
};

Paint.prototype.setVerticalMirror = function setVerticalMirror (value) {
	this.scale[1] = value ? -1 : 1;
	this.redrawAll();

	this.dispatchEvent({
		type: "canvaschange",
		rotation: this.rotation,
		scale: this.scale
	});
};

Paint.prototype.setRotation = function setRotation (value) {
	this.rotation = value % 360;
	this.redrawAll();

	this.dispatchEvent({
		type: "canvaschange",
		rotation: this.rotation,
		scale: this.scale
	});
};

Paint.prototype.normalizeTextRotation = function normalizeTextRotation (value) {
	value = Number(value);
	if (!isFinite(value)) return 0;
	value = value % 360;
	if (value > 180) value -= 360;
	if (value <= -180) value += 360;
	return value;
};

Paint.prototype.syncTextRotationControl = function syncTextRotationControl () {
	var control = this.controls && this.controls.byName && this.controls.byName["text-rotation"];
	if (!control) return;
	if (control.input) control.input.value = this.textRotation;
	if (control.integerOutput) control.integerOutput.textContent = Math.round(this.textRotation) + "°";
};

Paint.prototype.setTextRotation = function setTextRotation (value) {
	this.textRotation = this.normalizeTextRotation(value);
	this.settings.textRotation = this.textRotation;
	this.syncTextRotationControl();
	if (this.textToolInput && this.lastMovePoint) {
		this.drawTextPreview(this.textToolInput.value, this.lastMovePoint[0], this.lastMovePoint[1]);
	}
	this.dispatchEvent({
		type: "textrotationchange",
		rotation: this.textRotation
	});
	return this.textRotation;
};

Paint.prototype.drawTextPreview = function drawTextPreview (text, x, y) {
	var context = this.effectsCanvasCtx;
	context.clearRect(0, 0, this.effectsCanvas.width, this.effectsCanvas.height);
	if (!text) return;

	context.save();
	context.font = (this.current_size * this.local.zoom) + "px Verdana, Geneva, sans-serif";
	if (this.current_color && this.current_color.type === "gradient") {
		context.fillStyle = this.current_color[0] ? this.current_color[0].color.toRgbString() : "#000000";
	} else {
		context.fillStyle = this.current_color && typeof this.current_color.toRgbString === "function" ? this.current_color.toRgbString() : "#000000";
	}
	context.translate(x, y);
	context.rotate(this.textRotation * Math.PI / 180);
	context.fillText(text.slice(0, 256), 0, 0);
	context.restore();
};

Paint.prototype.createCanvasForLayer = function createCanvasForLayer (name, layerId) {
	var canvas = this.createCanvas(name);
	canvas.oncontextmenu = function () {
		return false;
	};
	if (typeof layerId === "number") canvas.setAttribute("data-layer", layerId);
	return canvas;
};

Paint.prototype.createLayerState = function createLayerState (def) {
	var paint = this;
	var backgroundC = this.createCanvasForLayer("background", def.id);
	var publicC = this.createCanvasForLayer("public", def.id);
	var localC = this.createCanvasForLayer("local", def.id);

	var backgroundCtx = backgroundC.getContext("2d");
	backgroundCtx.mozImageSmoothingEnabled = false;
	backgroundCtx.webkitImageSmoothingEnabled = false;
	backgroundCtx.msImageSmoothingEnabled = false;
	backgroundCtx.imageSmoothingEnabled = false;

	var state = {
		id: def.id,
		name: def.name || ("Layer " + (def.id + 1)),
		backgroundCanvas: backgroundC,
		publicCanvas: publicC,
		localCanvas: localC,
		background: new TiledCanvas(backgroundC),
		public: new TiledCanvas(publicC),
		local: new TiledCanvas(localC),
		baseSnapshots: {},
		canvases: [backgroundC, publicC, localC]
	};

	state.public.requestUserChunk = function requestPublicUserChunk (cx, cy, callback) {
		// We actually dont have background chunks, but we have to make sure
		// the background canvas requests background images when we get
		// drawings for that chunk so that no race condition happens when we
		// finalize all the drawings
		callback();
		state.background.requestChunk(cx, cy);
	};

	state.public.beforeUnloadChunk = function beforeUnloadChunk (cx, cy) {
		if ((state.public.canBeUnloaded(cx, cy) || (state.public.chunks[cx] && state.public.chunks[cx][cy] == "empty")) &&
		   (state.background.canBeUnloaded(cx, cy) || (state.background.chunks[cx] && state.background.chunks[cx][cy] == "empty"))) {
			state.background.chunks[cx][cy] = null;
			delete state.background.chunks[cx][cy];
			state.public.chunks[cx][cy] = null;
			delete state.public.chunks[cx][cy];
			return true;
		}
		return false;
	};

	state.background.beforeUnloadChunk = state.public.beforeUnloadChunk;

	state.background.requestUserChunk = function requestLayerUserChunk (cx, cy, callback) {
		if (typeof paint.requestUserChunk === "function")
			paint.requestUserChunk(state.id, cx, cy, callback);
		else
			callback();
	};

	if (this.loadingImage) state.background.loadingImage = this.loadingImage;

	return state;
};

Paint.prototype.setLayerCanvasVisibility = function setLayerCanvasVisibility (state, visible) {
	for (var k = 0; k < state.canvases.length; k++) {
		state.canvases[k].style.visibility = visible ? "" : "hidden";
	}
};

Paint.prototype.observePointerPressure = function observePointerPressure (event) {
	if (!event) return;
	if (event.type === "pointerup" || event.type === "pointercancel") {
		if (event.pointerType === "pen") {
			this.pointerPressure = 0;
			this.pointerType = "pen";
		}
		return;
	}

	if (event.pointerType === "pen") {
		this.pointerType = "pen";
		this.pointerPressure = (typeof event.pressure === "number" && isFinite(event.pressure)) ? event.pressure : 1;
	} else if (event.type === "pointerdown") {
		this.pointerType = event.pointerType || "mouse";
		this.pointerPressure = 1;
	}
};

Paint.prototype.getEventPressure = function getEventPressure (event) {
	if (this.pointerType === "pen") {
		var pressure = Number(this.pointerPressure);
		if (isFinite(pressure)) return Math.max(0, Math.min(1, pressure));
	}
	if (event && event.pointerType === "pen" && typeof event.pressure === "number" && isFinite(event.pressure)) {
		return Math.max(0, Math.min(1, event.pressure));
	}
	return 1;
};

Paint.prototype.createPathPoint = function createPathPoint (scaledCoords, pressure, includePressure) {
	var point = [
		Math.round((this.local.leftTopX + (scaledCoords[0] / this.local.zoom)) * this.PATH_PRECISION) / this.PATH_PRECISION,
		Math.round((this.local.leftTopY + (scaledCoords[1] / this.local.zoom)) * this.PATH_PRECISION) / this.PATH_PRECISION
	];
	if (includePressure) point.push(Math.max(0, Math.min(1, pressure)));
	return point;
};

Paint.prototype.addCanvas = function addCanvas (container) {
	this.canvasArray = [];

	for (var layerIndex = 0; layerIndex < this.initialLayerDefinitions.length; layerIndex++) {
		var def = this.initialLayerDefinitions[layerIndex];
		var state = this.createLayerState(def);
		this.layerStates[def.id] = state;
		this.layerOrder.push(def.id);
		for (var c = 0; c < state.canvases.length; c++) {
			container.appendChild(state.canvases[c]);
			this.canvasArray.push(state.canvases[c]);
		}
		this.setLayerCanvasVisibility(state, true);
	}

	// This canvas is used to display parts of the background and public
	// The use case is to display the previous frames in an animation
	var frameC = container.appendChild(this.createCanvas("frames"));
	frameC.oncontextmenu = function() {
		return false;
	};
	// Canvas for things like cursor that should always be at the top
	var effectC = container.appendChild(this.createCanvas("effect"));
	effectC.oncontextmenu = function() {
		return false;
	};

	this.effectsCanvas = effectC;
	this.effectsCanvasCtx = effectC.getContext("2d");

	effectC.addEventListener("mousedown", this.exectool.bind(this));
	effectC.addEventListener("mousemove", this.exectool.bind(this));
	effectC.addEventListener("mouseup", this.exectool.bind(this));
	effectC.addEventListener("mouseleave", this.exectool.bind(this));

	effectC.addEventListener("touchstart", this.exectool.bind(this));
	effectC.addEventListener("touchmove", this.exectool.bind(this));
	effectC.addEventListener("touchend", this.exectool.bind(this));
	effectC.addEventListener("dblclick", function (event) {
		if (this.current_tool !== "curve" || !this.curvePoints || !this.curvePoints.length) return;
		event.preventDefault();
		if (this.curvePoints.length >= 2) this.finishCurveTool();
		else this.cancelCurveTool();
	}.bind(this));

	effectC.addEventListener("pointerdown", this.observePointerPressure.bind(this));
	effectC.addEventListener("pointermove", this.observePointerPressure.bind(this));
	effectC.addEventListener("pointerup", this.observePointerPressure.bind(this));
	effectC.addEventListener("pointercancel", this.observePointerPressure.bind(this));

	// Keep the frames and effect canvases together in the canvas list.
	this.canvasArray.push(frameC);
	this.canvasArray.push(effectC);

	this.framesCanvas = frameC;
	this.framesContext = frameC.getContext("2d");

	// New overlay canvases (paths, user interaction) are inserted after this
	// canvas, which keeps them above all layer canvases but below the effect
	// canvas.
	this.lastCanvas = frameC;

	// The grid is a client-side overlay between the frames and path previews
	this.gridCanvas = this.newCanvasOnTop("grid");
	this.gridContext = this.gridCanvas.getContext("2d");

	// The paths are still being drawn, they are on top of everything else
	this.pathCanvas = this.newCanvasOnTop("paths");
	this.pathContext = this.pathCanvas.getContext("2d");
	this.redrawGrid();
};

Object.defineProperty(Paint.prototype, "background", {
	get: function () { return this.getActiveLayerState().background; }
});
Object.defineProperty(Paint.prototype, "public", {
	get: function () { return this.getActiveLayerState().public; }
});
Object.defineProperty(Paint.prototype, "local", {
	get: function () { return this.getActiveLayerState().local; }
});

Paint.prototype.getActiveLayerState = function getActiveLayerState () {
	if (this.layerStates[this.activeLayerId]) return this.layerStates[this.activeLayerId];
	var firstId = this.layerOrder[0];
	if (firstId !== undefined && this.layerStates[firstId]) return this.layerStates[firstId];
	return null;
};

Paint.prototype.getLayerStateById = function getLayerStateById (layerId) {
	var id = parseInt(layerId, 10);
	if (isNaN(id)) return null;
	return this.layerStates[id] || null;
};

Paint.prototype.resolveLayerId = function resolveLayerId (layerId) {
	if (layerId === undefined || layerId === null || layerId === "") {
		return this.layerOrder[0];
	}
	var id = parseInt(layerId, 10);
	if (!isNaN(id) && this.layerStates[id]) return id;
	return this.layerOrder[0];
};

Paint.prototype.getDrawingLayerState = function getDrawingLayerState (drawing) {
	var id = this.resolveLayerId(drawing ? drawing.layer : undefined);
	return this.layerStates[id] || this.getActiveLayerState();
};

Paint.prototype.setActiveLayer = function setActiveLayer (layerId) {
	var id = parseInt(layerId, 10);
	if (isNaN(id) || !this.layerStates[id]) return false;
	if (this.activeLayerId !== id && this.movePlacement) this.cancelMovePlacement();
	if (this.activeLayerId !== id && this.imagePlacement) this.cancelImagePlacement();
	this.activeLayerId = id;
	return true;
};

Paint.prototype.isLayerVisible = function isLayerVisible (layerId) {
	var id = this.resolveLayerId(layerId);
	return !this.hiddenLayers[id];
};

Paint.prototype.isActiveLayerVisible = function isActiveLayerVisible () {
	return this.isLayerVisible(this.activeLayerId);
};

Paint.prototype.setLayerVisible = function setLayerVisible (layerId, visible) {
	var id = this.resolveLayerId(layerId);
	if (typeof id === "undefined") return;
	if (visible) delete this.hiddenLayers[id];
	else this.hiddenLayers[id] = true;
	var state = this.layerStates[id];
	if (state) {
		this.setLayerCanvasVisibility(state, !!visible);
		if (visible) {
			state.background.redrawOnce();
			state.public.redrawOnce();
			state.local.redrawOnce();
		}
	}
	this.redrawPaths();
};

Paint.prototype.showAllLayers = function showAllLayers () {
	this.hiddenLayers = {};
	for (var k = 0; k < this.layerOrder.length; k++) {
		var state = this.layerStates[this.layerOrder[k]];
		if (!state) continue;
		this.setLayerCanvasVisibility(state, true);
	}
	this.redrawPaths();
};

Paint.prototype.setLayers = function setLayers (layers) {
	if (!layers || !layers.length) return;

	var oldActiveState = this.getActiveLayerState();
	var view = oldActiveState ? {
		leftTopX: oldActiveState.public.leftTopX,
		leftTopY: oldActiveState.public.leftTopY,
		zoom: oldActiveState.public.zoom
	} : { leftTopX: 0, leftTopY: 0, zoom: 1 };

	var newIds = [];
	var defs = [];
	for (var k = 0; k < layers.length; k++) {
		var def = layers[k];
		if (!def) continue;
		var id = parseInt(def.id, 10);
		if (isNaN(id) || newIds.indexOf(id) !== -1) continue;
		newIds.push(id);
		defs.push({ id: id, name: def.name || ("Layer " + (id + 1)) });
	}
	if (!newIds.length) return;

	// Remove layers that do not exist in this room
	for (var existingId in this.layerStates) {
		var existingIdNum = parseInt(existingId, 10);
		if (newIds.indexOf(existingIdNum) === -1) {
			var stale = this.layerStates[existingId];
			for (var c = 0; c < stale.canvases.length; c++) {
				var canvas = stale.canvases[c];
				if (canvas.parentNode) canvas.parentNode.removeChild(canvas);
				var idx = this.canvasArray.indexOf(canvas);
				if (idx !== -1) this.canvasArray.splice(idx, 1);
			}
			delete this.layerStates[existingIdNum];
			delete this.hiddenLayers[existingIdNum];
		}
	}

	for (var d = 0; d < defs.length; d++) {
		var state = this.layerStates[defs[d].id];
		if (state) {
			state.name = defs[d].name;
		} else {
			state = this.createLayerState(defs[d]);
			state.public.leftTopX = view.leftTopX;
			state.public.leftTopY = view.leftTopY;
			state.public.zoom = view.zoom;
			state.background.leftTopX = view.leftTopX;
			state.background.leftTopY = view.leftTopY;
			state.background.zoom = view.zoom;
			state.local.leftTopX = view.leftTopX;
			state.local.leftTopY = view.leftTopY;
			state.local.zoom = view.zoom;
			if (oldActiveState) {
				var refCanvases = [oldActiveState.public, oldActiveState.background, oldActiveState.local];
				var newCanvases = [state.public, state.background, state.local];
				for (var s = 0; s < 3; s++) {
					newCanvases[s].settings.maxLoadedChunks = refCanvases[s].settings.maxLoadedChunks;
					newCanvases[s].settings.blurOnZoom = refCanvases[s].settings.blurOnZoom;
					newCanvases[s].settings.zoomLevelToPixelate = refCanvases[s].settings.zoomLevelToPixelate;
				}
			}
			this.layerStates[defs[d].id] = state;
			for (var ci = 0; ci < state.canvases.length; ci++) this.canvasArray.push(state.canvases[ci]);
		}
	}

	this.layerOrder = newIds;

	if (!this.layerStates[this.activeLayerId]) {
		this.activeLayerId = newIds[0];
	}

	// Put all layer canvases in stacking order right below the frames canvas
	if (this.framesCanvas && this.framesCanvas.parentNode) {
		var parent = this.framesCanvas.parentNode;
		for (var oi = 0; oi < newIds.length; oi++) {
			var orderedState = this.layerStates[newIds[oi]];
			for (var cv = 0; cv < orderedState.canvases.length; cv++) {
				parent.insertBefore(orderedState.canvases[cv], this.framesCanvas);
			}
		}
	}

	for (var vi = 0; vi < newIds.length; vi++) {
		var visState = this.layerStates[newIds[vi]];
		this.setLayerCanvasVisibility(visState, !this.hiddenLayers[newIds[vi]]);
		var tiledList = [visState.background, visState.public, visState.local];
		for (var ti = 0; ti < tiledList.length; ti++) {
			tiledList[ti].leftTopX = view.leftTopX;
			tiledList[ti].leftTopY = view.leftTopY;
			tiledList[ti].zoom = view.zoom;
		}
	}

	this.resize();
};

Paint.prototype.setLoadingImage = function setLoadingImage (image) {
	this.loadingImage = image;
	for (var id in this.layerStates) {
		this.layerStates[id].background.loadingImage = image;
	}
};

Paint.prototype.forEachTiledCanvas = function forEachTiledCanvas (callback) {
	for (var k = 0; k < this.layerOrder.length; k++) {
		var state = this.layerStates[this.layerOrder[k]];
		if (!state) continue;
		callback(state.background);
		callback(state.public);
		callback(state.local);
	}
};

Paint.prototype.isDrawingTool = function isDrawingTool (tool) {
	return tool === "brush" || tool === "pressure" || tool === "eraser" || tool === "blend" || tool === "spray" || tool === "fill" || tool === "line" || tool === "curve" || tool === "block" || tool === "text" ||
		tool === "stamp_ok" || tool === "stamp_up" || tool === "stamp_down" || tool === "stamp_smile";
};

Paint.prototype.stampGlyphs = {
	ok: "\u2705",
	up: "\uD83D\uDC4D",
	down: "\uD83D\uDC4E",
	smile: "\uD83D\uDE42"
};

Paint.prototype.placeStamp = function placeStamp (event, stamp) {
	if (event == "remove") {
		this.effectsCanvas.style.cursor = "";
		return;
	}
	if (event == "setup") {
		this.effectsCanvas.style.cursor = "copy";
		return;
	}
	if (!event || typeof event !== "object" || !this.stampGlyphs[stamp]) return;
	if (event.type !== "mousedown" && event.type !== "touchstart") return;
	if (event.type === "mousedown" && event.button !== 0) return;

	var targetCoords = this.getCoords(event);
	var scaledCoords = this.scaledCoords(targetCoords, event);

	this.addUserDrawing({
		type: "stamp",
		stamp: stamp,
		x: Math.round(this.local.leftTopX + scaledCoords[0] / this.local.zoom),
		y: Math.round(this.local.leftTopY + scaledCoords[1] / this.local.zoom),
		size: this.current_size,
		color: this.current_color
	});
};

Paint.prototype.addCoordDom = function addCoordDom (container) {
	this.coordDiv = container.appendChild(document.createElement("div"));
	this.coordDiv.className = "mouse-coords";

	var xLabel = this.coordDiv.appendChild(document.createElement("span"));
	xLabel.className = "coord-label";
	xLabel.textContent = "x:";
	var xInput = this.coordDiv.appendChild(document.createElement("input"));
	var yLabel = this.coordDiv.appendChild(document.createElement("span"));
	yLabel.className = "coord-label";
	yLabel.textContent = "y:";
	var yInput = this.coordDiv.appendChild(document.createElement("input"));

	xInput.type = "number";
	yInput.type = "number";

	xInput.min = -this.MAX_RANDOM_COORDS;
	yInput.min = -this.MAX_RANDOM_COORDS;

	xInput.max = this.MAX_RANDOM_COORDS;
	yInput.max = this.MAX_RANDOM_COORDS;

	xInput.addEventListener("input", function (event) {
		this.goto(parseInt(event.target.value) - this.canvasArray[0].width / this.public.zoom / 2 || 0, this.public.leftTopY);
	}.bind(this));

	yInput.addEventListener("input", function (event) {
		this.goto(this.public.leftTopX, parseInt(event.target.value) - this.canvasArray[0].height / this.public.zoom / 2 || 0);
	}.bind(this));

	var randomButton = this.coordDiv.appendChild(document.createElement("div"));
	randomButton.className = "control-button random-button";

	var randomButtonImage = randomButton.appendChild(document.createElement("img"));
	randomButtonImage.src = "images/icons/randomlocation.png";
	randomButtonImage.alt = "Jump to random location";
	randomButtonImage.title = "Jump to random location";
	randomButton.setAttribute("data-intro", "Since you are new, you are restricted on where you can draw. Use this button to find a spot.");

	randomButton.addEventListener("click", function () {
		var maxCoords = this.MAX_RANDOM_COORDS;
		this.dispatchEvent({
			type: "randomlocation",
			leftTopX: Math.random() * maxCoords * 2 - maxCoords,
			leftTopY: Math.random() * maxCoords * 2 - maxCoords
		});
	}.bind(this));

	var randomDrawingButton = this.coordDiv.appendChild(document.createElement("div"));
	randomDrawingButton.className = "control-button random-drawing-button";

	var randomDrawingButtonImage = randomDrawingButton.appendChild(document.createElement("img"));
	randomDrawingButtonImage.src = "images/icons/randomdrawing.png";
	randomDrawingButtonImage.alt = "Jump to a random drawing";
	randomDrawingButtonImage.title = "Jump to a random drawing";
	randomDrawingButton.title = "Jump to a random drawing";

	randomDrawingButton.addEventListener("click", function () {
		this.dispatchEvent({ type: "randomdrawing" });
	}.bind(this));
};

Paint.prototype.setMouseCoords = function setMouseCoords (x, y) {
	// Assume first input is x, second is y
	var xSet = false;
	for (var k = 0; k < this.coordDiv.children.length; k++) {
		if (this.coordDiv.children[k].type == "number") {
			this.coordDiv.children[k].value = xSet ? y.toFixed() : x.toFixed();
			if (xSet) return;
			xSet = true;
		}
	}
};

Paint.prototype.newCanvasOnTop = function newCanvasOnTop (name) {
	var canvas = this.createCanvas(name || "foreign");

	// Insert the canvas behind the current last canvas
	this.lastCanvas.parentNode.insertBefore(canvas, this.lastCanvas.nextSibling);

	// Put it as new canvas, put it in the canvasarray and return
	this.lastCanvas = canvas;
	this.canvasArray.push(canvas);

	// Set the coords
	canvas.leftTopX = this.public.leftTopX;
	canvas.leftTopY = this.public.leftTopY;

	// Invalidate canvas size
	this.resize();

	return canvas;
};

// Resets the paint (background, position, paths, ...)
Paint.prototype.clear = function clear () {
	if (this.movePlacement) this.cancelMovePlacement();
	if (this.imagePlacement) this.cancelImagePlacement();
	if (this.curvePoints) this.cancelCurveTool();
	if (this.sprayState) {
		clearInterval(this.sprayState.timer);
		delete this.sprayState;
	}
	delete this.blendState;
	this.effectsCanvasCtx.clearRect(0, 0, this.effectsCanvas.width, this.effectsCanvas.height);
	for (var k = 0; k < this.layerOrder.length; k++) {
		var state = this.layerStates[this.layerOrder[k]];
		if (!state) continue;
		state.public.clearAll();
		state.background.clearAll();
		state.local.clearAll();
		state.baseSnapshots = {};
		state.background.redrawOnce();
		state.public.redrawOnce();
		state.local.redrawOnce();
	}

	this.paths = {};
	this.localUserPaths = [];
	this.localDrawings = [];
	this.publicdrawings = [];

	this.redrawPaths();
	this.goto(0, 0);
};

Paint.prototype.goto = function goto (worldX, worldY) {
	if (typeof worldX !== "number") console.warn("worldX in goto was not a number!");
	if (typeof worldY !== "number") console.warn("worldY in goto was not a number!");

	if (worldX !== worldX) console.warn("worldX was NaN");
	if (worldY !== worldY) console.warn("worldY was NaN");

	// Move all layers to the same position
	for (var layerIndex = 0; layerIndex < this.layerOrder.length; layerIndex++) {
		var state = this.layerStates[this.layerOrder[layerIndex]];
		if (!state) continue;
		state.background.goto(worldX, worldY);
		state.local.goto(worldX, worldY);
		state.public.goto(worldX, worldY);
	}

	for (var k = 0; k < this.canvasArray.length; k++) {
		this.canvasArray[k].leftTopX = worldX;
		this.canvasArray[k].leftTopY = worldY;
	}

	this.redrawPaths();
	this.redrawFrames();
	this.redrawGrid();
	this.dispatchEvent({
		type: "move",
		leftTopX: worldX,
		leftTopY: worldY
	});
};

Paint.prototype.finalizeAll = function finalizeAll (amountToKeep) {
	var keep = amountToKeep || 0;
	var finalizeCount = this.publicdrawings.length - keep;
	if (finalizeCount < 0) finalizeCount = 0;
	var finalized = this.publicdrawings.slice(0, finalizeCount);

	// Undo temporary public eraser effects before merging finalized drawings into the base.
	for (var k = 0; k < this.layerOrder.length; k++) {
		var state = this.layerStates[this.layerOrder[k]];
		if (state) this.restoreBaseSnapshots(state);
	}

	this.drawDrawings("background", finalized);
	this.publicdrawings.splice(0, finalizeCount);

	for (var k = 0; k < this.layerOrder.length; k++) {
		var state = this.layerStates[this.layerOrder[k]];
		if (!state) continue;
		this.refreshBaseSnapshots(state);
		state.public.clearAll();
	}

	this.drawDrawings("public", this.publicdrawings);
	for (var k = 0; k < this.layerOrder.length; k++) {
		var state = this.layerStates[this.layerOrder[k]];
		if (state) this.reapplyBackgroundDrawings(state);
	}
};

Paint.prototype.createCanvas = function createCanvas (name) {
	var canvas = document.createElement("canvas");
	canvas.className = "paint-canvas paint-canvas-" + name;
	return canvas;
};

// Invalidate the canvas size
Paint.prototype.resize = function resize () {
	for (var cKey = 0; cKey < this.canvasArray.length; cKey++) {
		this.canvasArray[cKey].width = this.canvasArray[cKey].offsetWidth;
		this.canvasArray[cKey].height = this.canvasArray[cKey].offsetHeight;
	}
	this.forEachTiledCanvas(function (tiledCanvas) {
		tiledCanvas.reinitializeImageSmoothing();
	});
	this.redrawAll();

	for (var k = 0; k < this.boundingBoxList.length; k++) {
		this.boundingBoxList[k].boundingBoxCache = this.boundingBoxList[k].getBoundingClientRect();
	}
};

Paint.prototype.keypress = function keypress (event) {
	var key = event.keyCode || event.which;
	if(this.brushing || this.shortcutsDisabled){
		return;
	}
	if (event.target == document.body) {

		if (key > 47 && key < 58) {
			var number = key - 48;
			this.setColor(tinycolor(this.current_color.toRgb()).setAlpha(number / 9));
		}

		if (key == 91 || key == 44 || key == 45 || key == 219
		 || key == 186 || key == 96)
			this.changeToolSize(--this.current_size, true);
		
		if (key == 93 || key == 46 || key == 221
		 || key == 187 || key == 43 || key == 61)
			this.changeToolSize(++this.current_size, true);
	}
};

Paint.prototype.keydown = function keydown (event) {
	var key = event.keyCode || event.which;

	if ((this.movePlacement || this.imagePlacement) && key == 27) {
		if (this.movePlacement) this.cancelMovePlacement();
		if (this.imagePlacement) this.cancelImagePlacement();
		event.preventDefault();
		return;
	}

	if(this.brushing || this.shortcutsDisabled){
		return;
	}

	if (event.target == document.body) {
		this.keyMap[key] = true;		
		
		if (this.current_tool === "curve" && this.curvePoints && this.curvePoints.length) {
			if (key == 27) {
				this.cancelCurveTool();
				event.preventDefault();
				return;
			}
			if (key == 13) {
				if (this.curvePoints.length >= 2) this.finishCurveTool();
				else this.cancelCurveTool();
				event.preventDefault();
				return;
			}
			if (key == 8) {
				this.removeLastCurvePoint();
				event.preventDefault();
				return;
			}
		}

		if ( event.ctrlKey && (key == 32 || this.keyMap[32])) {
			if(this.current_tool !== "zoom") {
				this.previous_tool = this.current_tool;
				this.changeTool("zoom");
			}
			return;
		}

		if (key == 27) {
			this.setRotation(0);
			this.setHorizontalMirror(false);
			this.setVerticalMirror(false);
		}

		if ((this.current_tool !== "grab" || this.previous_tool == undefined) && key == 32) {
			this.previous_tool = this.current_tool;
			this.changeTool("grab");
		}

		if (this.current_tool !== "picker" && key == 18) {
			this.previous_tool = this.current_tool;
			this.changeTool("picker");
			this.altPressed = true;
		}

		if (event.ctrlKey && key == 89) {
			this.redo();
			event.preventDefault();
		} else if (event.ctrlKey && key == 90) {
			if (event.shiftKey) {
				this.redo();
			} else {
				this.undo();
			}
			event.preventDefault();
		} else if (!event.ctrlKey && !event.altKey && !event.metaKey && !event.repeat) {
			var actionId = this.getShortcutActionId(key);
			if (actionId) {
				this.applyShortcut(actionId);
			}
		}
	}
};

Paint.prototype.keyup = function keyup (event) {
	var key = event.keyCode || event.which;
	if(this.brushing){
		return;
	}
	if (event.target == document.body) {
		this.keyMap[key] = null;
		
		if (this.current_tool == "zoom" && event.ctrlKey || key == 32 || this.keyMap[32]) {
			this.changeTool(this.previous_tool);
			return;
		}

		if (this.current_tool == "grab" && key == 32 && this.previous_tool) {
			this.changeTool(this.previous_tool);
		}
		if (key == 18) {
			this.altPressed = false;
		}
		if (this.current_tool == "picker" && key == 18 && this.previous_tool) {
			this.changeTool(this.previous_tool);
		}
	}
};

Paint.prototype.wheel = function wheel (event) { // <---- new function
	if (this.altPressed) {
		var targetCoords = this.getCoords(event);
		var scaledCoords = this.scaledCoords(targetCoords, event);
		
		var x = scaledCoords[0];
		var y = scaledCoords[1];
		var zoomFactor = 1.1;

		if (event.deltaY < 0){
			//scrolling up
			this.zoomToPoint(this.public.zoom * ( zoomFactor ), x, y);
		} else
		if (event.deltaY > 0){
			//scrolling down
			this.zoomToPoint(this.public.zoom * ( 1 / zoomFactor ), x, y);
		}
	}
};

// From, to: [x, y] in world coordinates
// Returns a data url of the visible background, public and local layers
// Returns a canvas if returnCanvas is true
Paint.prototype.exportImage = function exportImage (from, to, returnCanvas) {
	var canvas = document.createElement("canvas");
	canvas.width = Math.abs(from[0] - to[0]);
	canvas.height = Math.abs(from[1] - to[1]);

	this.exportImageLayers(canvas, from, to);

	if (returnCanvas) return canvas;
	return canvas.toDataURL();
};

Paint.prototype.exportImageLayers = function exportImageLayers (canvas, from, to) {
	for (var k = 0; k < this.layerOrder.length; k++) {
		var state = this.layerStates[this.layerOrder[k]];
		if (!state || this.hiddenLayers[state.id]) continue;
		state.background.drawToCanvas(canvas, from, to);
		state.public.drawToCanvas(canvas, from, to);
		state.local.drawToCanvas(canvas, from, to);
	}
};

// Exports the currently visible viewport as a PNG data URL, or a canvas when
// returnCanvas is true. Editor overlays (grid, paths, selection, effects) are
// not part of the exported image.
Paint.prototype.exportView = function exportView (returnCanvas) {
	var layerState = this.getActiveLayerState();
	if (!layerState || !this.canvasArray[0]) return null;
	var view = layerState.public;
	var screenWidth = this.canvasArray[0].width;
	var screenHeight = this.canvasArray[0].height;
	var from = [view.leftTopX, view.leftTopY];
	var to = [
		view.leftTopX + screenWidth / view.zoom,
		view.leftTopY + screenHeight / view.zoom
	];
	return this.exportImage(from, to, returnCanvas);
};

// Downloads the currently visible viewport as a PNG, returning its data URL.
Paint.prototype.saveImage = function saveImage (filename) {
	var dataUrl = this.exportView();
	if (!dataUrl) return null;
	var link = document.createElement("a");
	link.href = dataUrl;
	link.download = filename || "paint.png";
	link.style.display = "none";
	document.body.appendChild(link);
	link.click();
	document.body.removeChild(link);
	return dataUrl;
};

Paint.prototype.redrawLocalDrawings = function redrawLocalDrawings () {
	this.redrawLocals();
};

// Shedule for the paths to be redrawn in the next frame
Paint.prototype.redrawPaths = function redrawPaths () {
	if (this.redrawPathsTimeout) return;
	this.redrawPathsTimeout = requestAnimationFrame(this._redrawPaths.bind(this));
};

// Shedule for the frames to be redrawn in the next frame
Paint.prototype.redrawFrames = function redrawFrames () {
	if (this.redrawFramesTimeout) return;
	this.redrawFramesTimeout = requestAnimationFrame(this._redrawFrames.bind(this));
};

Paint.prototype._redrawFrames = function _redrawFrames () {
	if (this._framesHaveBeenDrawn) {
		this.framesContext.clearRect(0, 0, this.framesContext.canvas.width, this.framesContext.canvas.height);
		this._framesHaveBeenDrawn = false;
	}

	delete this.redrawFramesTimeout;
	
	for (var k = 0; k < this.frames.length; k++) {
		this.drawFrame(this.frames[k], this.framesContext);
		this._framesHaveBeenDrawn = true;
	}
};

Paint.prototype.drawFrame = function drawFrame (frame, framesContext) {
	// TODO: Optimization possibility: only draw frames that are in vision
	if (frame.disabled) return;
	
	var to = [frame.leftTop[0] + frame.width, frame.leftTop[1] + frame.height];
	var frameCanvas = this.exportImage(frame.leftTop, to, true);
	
	var relativeX = frame.leftTop[0] - this.public.leftTopX + frame.shift;
	var relativeY = frame.leftTop[1] - this.public.leftTopY;
	
	framesContext.globalAlpha = frame.opacity;
	framesContext.drawImage(frameCanvas, relativeX * this.public.zoom, relativeY * this.public.zoom, frameCanvas.width * this.public.zoom, frameCanvas.height * this.public.zoom);
};

Paint.prototype._redrawPaths = function _redrawPaths () {
	this.pathContext.clearRect(0, 0, this.pathContext.canvas.width, this.pathContext.canvas.height);
	delete this.redrawPathsTimeout;

	for (var pathId in this.paths) {
		if (!this.isLayerVisible(this.paths[pathId].layer)) continue;
		if (this.paths[pathId].erase) this.drawEraserPreview(this.paths[pathId]);
		else this.drawPath(this.paths[pathId]);
	}

	for (var pathId = 0; pathId < this.localUserPaths.length; pathId++) {
		if (!this.isLayerVisible(this.localUserPaths[pathId].layer)) continue;
		if (this.localUserPaths[pathId].erase) this.drawEraserPreview(this.localUserPaths[pathId]);
		else this.drawPath(this.localUserPaths[pathId]);
	}
};

Paint.prototype.drawEraserPreview = function drawEraserPreview (path) {
	if (!path.points || !path.points.length) return;
	var preview = {
		points: path.points,
		size: path.size,
		captype: path.captype,
		layer: path.layer,
		color: tinycolor("#7f93a6")
	};
	this.pathContext.save();
	this.pathContext.globalAlpha = 0.5;
	this.drawPath(preview, this.pathContext);
	this.pathContext.restore();
};

Paint.prototype.copyCanvas = function copyCanvas (canvas) {
	var copy = document.createElement("canvas");
	copy.width = canvas.width;
	copy.height = canvas.height;
	copy.getContext("2d").drawImage(canvas, 0, 0);
	return copy;
};

Paint.prototype.copyCanvasIntoChunk = function copyCanvasIntoChunk (canvas, chunk) {
	chunk.save();
	chunk.setTransform(1, 0, 0, 1, 0, 0);
	chunk.clearRect(0, 0, chunk.canvas.width, chunk.canvas.height);
	chunk.drawImage(canvas, 0, 0);
	chunk.restore();
	chunk.hasBeenDrawnOn = true;
};

Paint.prototype.captureBaseSnapshot = function captureBaseSnapshot (state, chunkX, chunkY) {
	var chunk = state.background.chunks[chunkX] && state.background.chunks[chunkX][chunkY];
	if (!chunk || chunk === "empty") return null;

	var snapshots = state.baseSnapshots = state.baseSnapshots || {};
	snapshots[chunkX] = snapshots[chunkX] || {};
	if (!snapshots[chunkX][chunkY]) snapshots[chunkX][chunkY] = this.copyCanvas(chunk.canvas);
	return snapshots[chunkX][chunkY];
};

Paint.prototype.restoreBaseSnapshots = function restoreBaseSnapshots (state) {
	var snapshots = state.baseSnapshots;
	if (!snapshots) return;
	var background = state.background;
	var chunkSize = background.settings.chunkSize;
	var restored = false;

	for (var chunkX in snapshots) {
		for (var chunkY in snapshots[chunkX]) {
			var chunk = background.chunks[chunkX] && background.chunks[chunkX][chunkY];
			if (!chunk || chunk === "empty") {
				chunk = background.newCtx(chunkSize, chunkSize, -chunkX * chunkSize, -chunkY * chunkSize);
				background.chunks[chunkX] = background.chunks[chunkX] || {};
				background.chunks[chunkX][chunkY] = chunk;
			}
			this.copyCanvasIntoChunk(snapshots[chunkX][chunkY], chunk);
			restored = true;
		}
	}

	if (restored) background.redrawOnce();
};

Paint.prototype.refreshBaseSnapshots = function refreshBaseSnapshots (state) {
	var snapshots = state.baseSnapshots;
	if (!snapshots) return;
	for (var chunkX in snapshots) {
		for (var chunkY in snapshots[chunkX]) {
			var chunk = state.background.chunks[chunkX] && state.background.chunks[chunkX][chunkY];
			if (chunk && chunk !== "empty") snapshots[chunkX][chunkY] = this.copyCanvas(chunk.canvas);
		}
	}
};

Paint.prototype.getPathBounds = function getPathBounds (path) {
	if (!path || !path.points || !path.points.length) return null;

	var minX = path.points[0][0],
	    minY = path.points[0][1],
	    maxX = path.points[0][0],
	    maxY = path.points[0][1];

	for (var k = 1; k < path.points.length; k++) {
		var point = path.points[k];
		if (!point || typeof point[0] !== "number" || typeof point[1] !== "number") continue;
		if (point[0] < minX) minX = point[0];
		if (point[1] < minY) minY = point[1];
		if (point[0] > maxX) maxX = point[0];
		if (point[1] > maxY) maxY = point[1];
	}

	return { minX: minX, minY: minY, maxX: maxX, maxY: maxY };
};

Paint.prototype.drawEraserPathOnContext = function drawEraserPathOnContext (ctx, path) {
	if (!path || !path.points || !path.points.length) return;

	ctx.save();
	ctx.globalCompositeOperation = "destination-out";
	ctx.fillStyle = "#000000";
	ctx.strokeStyle = "#000000";

	if (path.points.length === 1) {
		var point = path.points[0];
		var pointX = point[0],
		    pointY = point[1] + this.FIX_CANVAS_PIXEL_SIZE;
		if (path.captype == "square") {
			ctx.fillRect(pointX - path.size / 2, pointY - path.size / 2, path.size, path.size);
		} else {
			ctx.beginPath();
			ctx.arc(pointX, pointY, path.size / 2, 0, 2 * Math.PI, false);
			ctx.fill();
		}
		ctx.restore();
		return;
	}

	ctx.beginPath();
	ctx.moveTo(path.points[0][0], path.points[0][1] + this.FIX_CANVAS_PIXEL_SIZE);
	for (var pointId = 1; pointId < path.points.length; pointId++) {
		ctx.lineTo(path.points[pointId][0], path.points[pointId][1] + this.FIX_CANVAS_PIXEL_SIZE);
	}

	ctx.lineWidth = path.size;
	ctx.lineJoin = "round";
	if (path.captype == "square") {
		ctx.lineCap = "square";
	} else if (path.captype == "butt") {
		ctx.lineCap = "butt";
	} else {
		ctx.lineCap = "round";
	}
	ctx.stroke();
	ctx.restore();
};

Paint.prototype.applyEraserToBackgroundChunk = function applyEraserToBackgroundChunk (state, path, chunkX, chunkY) {
	var background = state.background;
	if (background.chunks[chunkX] && background.chunks[chunkX][chunkY] === "empty") {
		background.chunks[chunkX][chunkY] = background.newCtx(
			background.settings.chunkSize,
			background.settings.chunkSize,
			-chunkX * background.settings.chunkSize,
			-chunkY * background.settings.chunkSize
		);
	}

	var chunk = background.chunks[chunkX] && background.chunks[chunkX][chunkY];
	if (!chunk || chunk === "empty") return false;

	this.captureBaseSnapshot(state, chunkX, chunkY);
	this.drawEraserPathOnContext(chunk, path);
	chunk.hasBeenDrawnOn = true;
	return true;
};

Paint.prototype.applyEraserToBackgroundChunkWhenReady = function applyEraserToBackgroundChunkWhenReady (state, path, chunkX, chunkY) {
	var background = state.background;
	var chunk = background.chunks[chunkX] && background.chunks[chunkX][chunkY];

	if (chunk && chunk !== "empty") {
		if (this.applyEraserToBackgroundChunk(state, path, chunkX, chunkY)) background.redrawOnce();
		return;
	}

	if (chunk === "empty") {
		if (this.applyEraserToBackgroundChunk(state, path, chunkX, chunkY)) background.redrawOnce();
		return;
	}

	if (typeof background.requestUserChunk === "function") {
		background.requestChunk(chunkX, chunkY, function () {
			if (this.applyEraserToBackgroundChunk(state, path, chunkX, chunkY)) background.redrawOnce();
		}.bind(this));
	}
};

Paint.prototype.applyEraserToBackgroundLayer = function applyEraserToBackgroundLayer (path, state) {
	var bounds = this.getPathBounds(path);
	if (!bounds) return;

	var border = path.size || 0;
	var chunkSize = state.background.settings.chunkSize;
	var startChunkX = Math.floor((bounds.minX - border) / chunkSize),
	    endChunkX = Math.ceil((bounds.maxX + border) / chunkSize),
	    startChunkY = Math.floor((bounds.minY - border) / chunkSize),
	    endChunkY = Math.ceil((bounds.maxY + border) / chunkSize);

	for (var chunkX = startChunkX; chunkX < endChunkX; chunkX++) {
		for (var chunkY = startChunkY; chunkY < endChunkY; chunkY++) {
			this.applyEraserToBackgroundChunkWhenReady(state, path, chunkX, chunkY);
		}
	}
};

Paint.prototype.applyEraserPath = function applyEraserPath (path, layerState) {
	if (!layerState) return;
	this.drawPath(path, layerState.public.context, layerState.public);
	this.applyEraserToBackgroundLayer(path, layerState);
};

Paint.prototype.isBackgroundFill = function isBackgroundFill (drawing) {
	return !!drawing && drawing.type === "fill" && !!drawing.behind;
};

Paint.prototype.isMoveCut = function isMoveCut (drawing) {
	return !!drawing && drawing.type === "move" && drawing.mode === "move";
};

Paint.prototype.isBackgroundOperation = function isBackgroundOperation (drawing) {
	return !!drawing && (!!drawing.erase || this.isBackgroundFill(drawing) || this.isMoveCut(drawing));
};

Paint.prototype.applyMoveCutToBackgroundChunk = function applyMoveCutToBackgroundChunk (state, drawing, chunkX, chunkY) {
	var background = state.background;
	if (background.chunks[chunkX] && background.chunks[chunkX][chunkY] === "empty") {
		background.chunks[chunkX][chunkY] = background.newCtx(
			background.settings.chunkSize,
			background.settings.chunkSize,
			-chunkX * background.settings.chunkSize,
			-chunkY * background.settings.chunkSize
		);
	}
	var chunk = background.chunks[chunkX] && background.chunks[chunkX][chunkY];
	if (!chunk || chunk === "empty") return false;

	this.captureBaseSnapshot(state, chunkX, chunkY);
	chunk.save();
	chunk.globalCompositeOperation = "destination-out";
	chunk.fillStyle = "#000000";
	chunk.fillRect(drawing.cutX, drawing.cutY, drawing.cutWidth, drawing.cutHeight);
	chunk.restore();
	chunk.hasBeenDrawnOn = true;
	return true;
};

Paint.prototype.applyMoveCutToBackgroundLayer = function applyMoveCutToBackgroundLayer (drawing, state) {
	if (!this.isMoveCut(drawing) || !state) return;
	if (typeof drawing.cutX !== "number" || typeof drawing.cutY !== "number" ||
	    typeof drawing.cutWidth !== "number" || typeof drawing.cutHeight !== "number" ||
	    drawing.cutWidth <= 0 || drawing.cutHeight <= 0) return;

	var background = state.background;
	var cs = background.settings.chunkSize;
	var startCX = Math.floor(drawing.cutX / cs),
	    endCX = Math.floor((drawing.cutX + drawing.cutWidth - 1) / cs),
	    startCY = Math.floor(drawing.cutY / cs),
	    endCY = Math.floor((drawing.cutY + drawing.cutHeight - 1) / cs);

	for (var cx = startCX; cx <= endCX; cx++) {
		for (var cy = startCY; cy <= endCY; cy++) {
			(function (chunkX, chunkY) {
				var chunk = background.chunks[chunkX] && background.chunks[chunkX][chunkY];
				if (chunk) {
					if (this.applyMoveCutToBackgroundChunk(state, drawing, chunkX, chunkY)) background.redrawOnce();
					return;
				}
				if (typeof background.requestUserChunk === "function") {
					background.requestChunk(chunkX, chunkY, function () {
						if (this.applyMoveCutToBackgroundChunk(state, drawing, chunkX, chunkY)) background.redrawOnce();
					}.bind(this));
				}
			}).call(this, cx, cy);
		}
	}
};

Paint.prototype.applyFillBehindToBackgroundLayer = function applyFillBehindToBackgroundLayer (drawing, state) {
	if (!drawing || !state || !Array.isArray(drawing.rects) || !drawing.rects.length) return;

	var paint = this;
	var background = state.background;
	var chunkSize = background.settings.chunkSize;
	var buckets = {};

	for (var k = 0; k < drawing.rects.length; k++) {
		var rect = drawing.rects[k];
		if (!Array.isArray(rect) || rect.length < 4) continue;
		var x = rect[0], y = rect[1], width = rect[2], height = rect[3];
		if (typeof x !== "number" || typeof y !== "number" || typeof width !== "number" || typeof height !== "number") continue;
		if (width <= 0 || height <= 0) continue;

		var startCX = Math.floor(x / chunkSize), endCX = Math.floor((x + width - 1) / chunkSize);
		var startCY = Math.floor(y / chunkSize), endCY = Math.floor((y + height - 1) / chunkSize);
		for (var cx = startCX; cx <= endCX; cx++) {
			for (var cy = startCY; cy <= endCY; cy++) {
				var key = cx + ":" + cy;
				if (!buckets[key]) buckets[key] = { cx: cx, cy: cy, rects: [] };
				buckets[key].rects.push(rect);
			}
		}
	}

	var color = drawing.color && typeof drawing.color.toRgbString === "function" ? drawing.color : tinycolor(drawing.color);
	var colorString = color.toRgbString();

	function applyBucket(bucket) {
		var cx = bucket.cx, cy = bucket.cy;
		if (background.chunks[cx] && background.chunks[cx][cy] === "empty") {
			background.chunks[cx][cy] = background.newCtx(chunkSize, chunkSize, -cx * chunkSize, -cy * chunkSize);
		}
		var chunk = background.chunks[cx] && background.chunks[cx][cy];
		if (!chunk || chunk === "empty") return false;

		paint.captureBaseSnapshot(state, cx, cy);
		chunk.save();
		chunk.globalCompositeOperation = "destination-over";
		chunk.fillStyle = colorString;
		for (var i = 0; i < bucket.rects.length; i++) {
			var r = bucket.rects[i];
			chunk.fillRect(r[0], r[1], r[2], r[3]);
		}
		chunk.restore();
		chunk.hasBeenDrawnOn = true;
		return true;
	}

	var redrew = false;
	for (var key in buckets) {
		(function (bucket) {
			var chunk = background.chunks[bucket.cx] && background.chunks[bucket.cx][bucket.cy];
			if (chunk) {
				if (applyBucket(bucket)) redrew = true;
				return;
			}
			if (typeof background.requestUserChunk === "function") {
				background.requestChunk(bucket.cx, bucket.cy, function () {
					if (applyBucket(bucket)) background.redrawOnce();
				});
			}
		})(buckets[key]);
	}

	if (redrew) background.redrawOnce();
};

Paint.prototype.applyBackgroundOperation = function applyBackgroundOperation (drawing, state) {
	if (!drawing || !state) return;
	if (drawing.erase) this.applyEraserToBackgroundLayer(drawing, state);
	else if (this.isBackgroundFill(drawing)) this.applyFillBehindToBackgroundLayer(drawing, state);
	else if (this.isMoveCut(drawing)) this.applyMoveCutToBackgroundLayer(drawing, state);
};

Paint.prototype.reapplyBackgroundDrawings = function reapplyBackgroundDrawings (state) {
	if (!state) return;
	for (var k = 0; k < this.publicdrawings.length; k++) {
		var drawing = this.publicdrawings[k];
		if (!this.isBackgroundOperation(drawing)) continue;
		if (this.getDrawingLayerState(drawing) !== state) continue;
		this.applyBackgroundOperation(drawing, state);
	}
};

Paint.prototype.getFillColor = function getFillColor () {
	var color = this.current_color;
	if (color && color.type === "gradient") {
		color = color[0] ? color[0].color : "#000000";
	}
	return tinycolor(color);
};

Paint.prototype.getFillColorKey = function getFillColorKey (color) {
	var rgb = color.toRgb();
	var alpha = typeof color.getAlpha === "function" ? color.getAlpha() : rgb.a;
	return (((rgb.r & 255) << 24) | ((rgb.g & 255) << 16) | ((rgb.b & 255) << 8) | (Math.round(alpha * 255) & 255)) >>> 0;
};

Paint.prototype.createLayerFillReader = function createLayerFillReader (layerState) {
	var chunkSize = layerState.background.settings.chunkSize;
	var rowCache = {};
	var rowCacheSize = 0;
	var MAX_CACHED_ROWS = 2048;
	var emptyRow = { pixels: null };

	function pack(r, g, b, a) {
		return (((r & 255) << 24) | ((g & 255) << 16) | ((b & 255) << 8) | (a & 255)) >>> 0;
	}

	function getRow(cx, cy, ly) {
		var key = cx + ":" + cy + ":" + ly;
		var cached = rowCache[key];
		if (cached) return cached;

		var bgChunk = layerState.background.chunks[cx] && layerState.background.chunks[cx][cy];
		var pubChunk = layerState.public.chunks[cx] && layerState.public.chunks[cx][cy];
		var hasBg = bgChunk && bgChunk !== "empty";
		var hasPub = pubChunk && pubChunk !== "empty";
		if (!hasBg && !hasPub) return emptyRow;

		var bgData = hasBg ? bgChunk.getImageData(0, ly, chunkSize, 1).data : null;
		var pubData = hasPub ? pubChunk.getImageData(0, ly, chunkSize, 1).data : null;
		var pixels = new Uint32Array(chunkSize);

		for (var k = 0; k < chunkSize; k++) {
			var offset = k * 4;
			var br = bgData ? bgData[offset] : 0,
			    bg = bgData ? bgData[offset + 1] : 0,
			    bb = bgData ? bgData[offset + 2] : 0,
			    ba = bgData ? bgData[offset + 3] : 0;
			var sr = pubData ? pubData[offset] : 0,
			    sg = pubData ? pubData[offset + 1] : 0,
			    sb = pubData ? pubData[offset + 2] : 0,
			    sa = pubData ? pubData[offset + 3] : 0;

			if (sa === 0) {
				pixels[k] = pack(br, bg, bb, ba);
			} else if (sa === 255) {
				pixels[k] = pack(sr, sg, sb, 255);
			} else if (ba === 0) {
				pixels[k] = pack(sr, sg, sb, sa);
			} else {
				var srcA = sa / 255;
				var dstA = ba / 255;
				var outA = srcA + dstA * (1 - srcA);
				if (outA <= 0) {
					pixels[k] = 0;
				} else {
					var dstFactor = dstA * (1 - srcA);
					var outR = Math.round((sr * srcA + br * dstFactor) / outA);
					var outG = Math.round((sg * srcA + bg * dstFactor) / outA);
					var outB = Math.round((sb * srcA + bb * dstFactor) / outA);
					pixels[k] = pack(outR, outG, outB, Math.round(outA * 255));
				}
			}
		}

		var row = { pixels: pixels };
		if (rowCacheSize >= MAX_CACHED_ROWS) {
			rowCache = {};
			rowCacheSize = 0;
		}
		rowCache[key] = row;
		rowCacheSize++;
		return row;
	}

	return function getPixel(x, y) {
		var cx = Math.floor(x / chunkSize);
		var cy = Math.floor(y / chunkSize);
		var row = getRow(cx, cy, y - cy * chunkSize);
		if (!row.pixels) return 0;
		return row.pixels[x - cx * chunkSize];
	};
};

Paint.prototype.buildFillRects = function buildFillRects (runsByRow, maxRects) {
	var ys = Object.keys(runsByRow).map(Number).sort(function (a, b) { return a - b; });
	var rects = [];
	var active = {};

	for (var yi = 0; yi < ys.length; yi++) {
		var y = ys[yi];
		var rowRuns = runsByRow[y];
		rowRuns.sort(function (a, b) { return a[0] - b[0]; });
		var nextActive = {};
		for (var ri = 0; ri < rowRuns.length; ri++) {
			var run = rowRuns[ri];
			var key = run[0] + ":" + run[1];
			var existing = active[key];
			if (existing && existing[1] + existing[3] === y) {
				existing[3]++;
				nextActive[key] = existing;
			} else {
				var rect = [run[0], y, run[1] - run[0] + 1, 1];
				rects.push(rect);
				nextActive[key] = rect;
			}
		}
		active = nextActive;
	}

	if (rects.length > maxRects) return { error: "This fill area is too complex to apply." };

	var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
	for (var k = 0; k < rects.length; k++) {
		var r = rects[k];
		minX = Math.min(minX, r[0]);
		minY = Math.min(minY, r[1]);
		maxX = Math.max(maxX, r[0] + r[2] - 1);
		maxY = Math.max(maxY, r[1] + r[3] - 1);
	}

	return {
		rects: rects,
		minX: minX,
		minY: minY,
		maxX: maxX,
		maxY: maxY
	};
};

Paint.prototype.computeLimitedFill = function computeLimitedFill (layerState, startX, startY) {
	var maxPixels = this.FILL_MAX_PIXELS;
	var maxRects = this.FILL_MAX_RECTS;
	var getPixel = this.createLayerFillReader(layerState);
	var targetColor = getPixel(startX, startY);

	var side = Math.ceil(Math.sqrt(maxPixels));
	if (side * side < maxPixels) side++;
	var minX = startX - Math.floor(side / 2);
	var minY = startY - Math.floor(side / 2);
	var width = side;
	var height = side;

	var visited = new Uint8Array(width * height);
	var queue = new Int32Array(maxPixels);
	var tail = 0;

	function enqueue(lx, ly) {
		if (tail >= maxPixels) return;
		if (lx < 0 || ly < 0 || lx >= width || ly >= height) return;
		var idx = ly * width + lx;
		if (visited[idx]) return;
		if (getPixel(minX + lx, minY + ly) !== targetColor) {
			visited[idx] = 2;
			return;
		}
		visited[idx] = 1;
		queue[tail++] = idx;
	}

	enqueue(startX - minX, startY - minY);
	var head = 0;
	while (head < tail && tail < maxPixels) {
		var idx = queue[head++];
		var lx = idx % width;
		var ly = (idx - lx) / width;
		enqueue(lx + 1, ly);
		if (tail >= maxPixels) break;
		enqueue(lx - 1, ly);
		if (tail >= maxPixels) break;
		enqueue(lx, ly + 1);
		if (tail >= maxPixels) break;
		enqueue(lx, ly - 1);
	}

	var runsByRow = {};
	var pixelCount = 0;
	for (var row = 0; row < height; row++) {
		var x = 0;
		while (x < width) {
			if (visited[row * width + x] === 1) {
				var runStart = x;
				while (x < width && visited[row * width + x] === 1) x++;
				(runsByRow[minY + row] = runsByRow[minY + row] || []).push([minX + runStart, minX + x - 1]);
				pixelCount += x - runStart;
			} else {
				x++;
			}
		}
	}

	var built = this.buildFillRects(runsByRow, maxRects);
	if (built.error) return built;
	built.pixelCount = pixelCount;
	built.targetColor = targetColor;
	return built;
};

Paint.prototype.computeFill = function computeFill (layerState, startX, startY) {
	if (!layerState) return { error: "Fill is not available." };

	var paint = this;
	var maxPixels = this.FILL_MAX_PIXELS;
	var maxRects = this.FILL_MAX_RECTS;
	var getPixel = this.createLayerFillReader(layerState);
	var targetColor = getPixel(startX, startY);
	var targetAlpha = targetColor & 255;
	var visitedRows = {};
	var runsByRow = {};
	var pixelCount = 0;

	function limitedFill() {
		var result = paint.computeLimitedFill(layerState, startX, startY);
		if (!result.error) {
			result.truncated = true;
			result.behind = targetAlpha === 0;
		}
		return result;
	}

	function isVisited(y, x) {
		var intervals = visitedRows[y];
		if (!intervals) return false;
		for (var k = 0; k < intervals.length; k++) {
			if (x < intervals[k][0]) return false;
			if (x <= intervals[k][1]) return true;
		}
		return false;
	}

	function addVisited(y, x1, x2) {
		var intervals = visitedRows[y] || [];
		var merged = [];
		var newStart = x1;
		var newEnd = x2;
		var inserted = false;

		for (var k = 0; k < intervals.length; k++) {
			var interval = intervals[k];
			if (interval[1] + 1 < newStart) {
				merged.push(interval);
			} else if (newEnd + 1 < interval[0]) {
				if (!inserted) {
					merged.push([newStart, newEnd]);
					inserted = true;
				}
				merged.push(interval);
			} else {
				newStart = Math.min(newStart, interval[0]);
				newEnd = Math.max(newEnd, interval[1]);
			}
		}
		if (!inserted) merged.push([newStart, newEnd]);
		visitedRows[y] = merged;
	}

	var stack = [[startX, startY]];

	function scanNeighbor(ny, x1, x2) {
		var x = x1;
		while (x <= x2) {
			if (getPixel(x, ny) !== targetColor) {
				x++;
				continue;
			}
			if (isVisited(ny, x)) {
				x++;
				continue;
			}
			stack.push([x, ny]);
			while (x <= x2 && getPixel(x, ny) === targetColor) x++;
		}
	}

	while (stack.length) {
		var seed = stack.pop();
		var sx = seed[0], sy = seed[1];
		if (isVisited(sy, sx) || getPixel(sx, sy) !== targetColor) continue;

		var x1 = sx, x2 = sx;
		while (true) {
			if (x2 - x1 + 1 > maxPixels) return limitedFill();
			var nx = x1 - 1;
			if (getPixel(nx, sy) === targetColor && !isVisited(sy, nx)) x1 = nx;
			else break;
		}
		while (true) {
			if (x2 - x1 + 1 > maxPixels) return limitedFill();
			var nx = x2 + 1;
			if (getPixel(nx, sy) === targetColor && !isVisited(sy, nx)) x2 = nx;
			else break;
		}

		var span = x2 - x1 + 1;
		if (pixelCount + span > maxPixels) return limitedFill();
		pixelCount += span;
		addVisited(sy, x1, x2);
		(runsByRow[sy] = runsByRow[sy] || []).push([x1, x2]);

		scanNeighbor(sy - 1, x1, x2);
		scanNeighbor(sy + 1, x1, x2);
	}

	if (targetAlpha === 0) {
		var fringeRows = {};
		var fringeSeen = {};
		var fringeQueue = [];
		var fringeCount = 0;
		var fringeLeaked = false;
		var maxFringe = maxPixels - pixelCount;

		function addFringe(x, y) {
			if (fringeLeaked) return;
			var pixel = getPixel(x, y);
			var alpha = pixel & 255;
			if (alpha === 0) {
				if (!isVisited(y, x)) fringeLeaked = true;
				return;
			}
			if (alpha === 255) return;
			var key = x + ":" + y;
			if (fringeSeen[key]) return;
			fringeSeen[key] = true;
			if (fringeCount >= maxFringe) {
				fringeLeaked = true;
				return;
			}
			fringeCount++;
			fringeQueue.push([x, y]);
			(fringeRows[y] = fringeRows[y] || []).push(x);
		}

		var exactYs = Object.keys(visitedRows);
		for (var eyi = 0; eyi < exactYs.length && !fringeLeaked; eyi++) {
			var ey = Number(exactYs[eyi]);
			var intervals = visitedRows[ey];
			for (var ii = 0; ii < intervals.length && !fringeLeaked; ii++) {
				var interval = intervals[ii];
				addFringe(interval[0] - 1, ey);
				addFringe(interval[1] + 1, ey);
				for (var ex = interval[0]; ex <= interval[1] && !fringeLeaked; ex++) {
					addFringe(ex, ey - 1);
					addFringe(ex, ey + 1);
				}
			}
		}

		var fHead = 0;
		while (fHead < fringeQueue.length && !fringeLeaked) {
			var fp = fringeQueue[fHead++];
			var fx = fp[0], fy = fp[1];
			addFringe(fx - 1, fy);
			addFringe(fx + 1, fy);
			addFringe(fx, fy - 1);
			addFringe(fx, fy + 1);
		}

		if (!fringeLeaked && fringeCount > 0) {
			pixelCount += fringeCount;
			for (var fyKey in fringeRows) {
				var fy = Number(fyKey);
				var xs = fringeRows[fy];
				var mergedIntervals = (runsByRow[fy] || []).slice();
				for (var xi = 0; xi < xs.length; xi++) mergedIntervals.push([xs[xi], xs[xi]]);
				mergedIntervals.sort(function (a, b) { return a[0] - b[0]; });
				var mergedRuns = [];
				for (var mi = 0; mi < mergedIntervals.length; mi++) {
					var mergedRun = mergedIntervals[mi];
					if (mergedRuns.length && mergedRun[0] <= mergedRuns[mergedRuns.length - 1][1] + 1) {
						mergedRuns[mergedRuns.length - 1][1] = Math.max(mergedRuns[mergedRuns.length - 1][1], mergedRun[1]);
					} else {
						mergedRuns.push([mergedRun[0], mergedRun[1]]);
					}
				}
				runsByRow[fy] = mergedRuns;
			}
		}
	}

	var built = this.buildFillRects(runsByRow, maxRects);
	if (built.error) return built;
	built.pixelCount = pixelCount;
	built.targetColor = targetColor;
	built.behind = targetAlpha === 0;
	built.truncated = false;
	return built;
};

Paint.prototype.applyFillDrawing = function applyFillDrawing (drawing, layerState) {
	if (!drawing || !this.isActiveLayerVisible()) return;
	if (this.activeLayerId !== drawing.layer) return;
	if (this.getLayerStateById(drawing.layer) !== layerState) return;
	this.addUserDrawing(drawing);
};

Paint.prototype.getPatchImage = function getPatchImage (dataUrl, callback) {
	if (!dataUrl) return null;
	this.patchImages = this.patchImages || {};
	var entry = this.patchImages[dataUrl];
	if (!entry) {
		var image = new Image();
		entry = { image: image, loaded: false, callbacks: [] };
		this.patchImages[dataUrl] = entry;
		image.onload = function () {
			entry.loaded = true;
			var callbacks = entry.callbacks;
			entry.callbacks = [];
			for (var k = 0; k < callbacks.length; k++) callbacks[k]();
		};
		image.onerror = function () {
			console.error("Could not load move patch image.");
		};
		image.src = dataUrl;
	}
	if (entry.loaded) return entry.image;
	if (typeof callback === "function") entry.callbacks.push(callback);
	return null;
};

Paint.prototype.registerPatchCanvas = function registerPatchCanvas (dataUrl, canvas) {
	this.patchImages = this.patchImages || {};
	this.patchImages[dataUrl] = { image: canvas, loaded: true, callbacks: [] };
};

Paint.prototype.redrawPublicDrawings = function redrawPublicDrawings () {
	for (var layerIndex = 0; layerIndex < this.layerOrder.length; layerIndex++) {
		var state = this.layerStates[this.layerOrder[layerIndex]];
		if (!state) continue;
		this.restoreBaseSnapshots(state);
		state.public.clearAll();
	}
	this.drawDrawings("public", this.publicdrawings);
	for (var layerIndex = 0; layerIndex < this.layerOrder.length; layerIndex++) {
		var state = this.layerStates[this.layerOrder[layerIndex]];
		if (state) this.reapplyBackgroundDrawings(state);
	}
	this.redrawFrames();
};

Paint.prototype.renderLayerRectToCanvas = function renderLayerRectToCanvas (state, x, y, width, height) {
	var canvas = document.createElement("canvas");
	canvas.width = width;
	canvas.height = height;
	var ctx = canvas.getContext("2d");
	var chunkSize = state.background.settings.chunkSize;
	var startCX = Math.floor(x / chunkSize),
	    endCX = Math.floor((x + width - 1) / chunkSize),
	    startCY = Math.floor(y / chunkSize),
	    endCY = Math.floor((y + height - 1) / chunkSize);

	function drawTiledCanvas (tiledCanvas) {
		for (var cx = startCX; cx <= endCX; cx++) {
			for (var cy = startCY; cy <= endCY; cy++) {
				var chunk = tiledCanvas.chunks[cx] && tiledCanvas.chunks[cx][cy];
				if (chunk && chunk !== "empty")
					ctx.drawImage(chunk.canvas, cx * chunkSize - x, cy * chunkSize - y);
			}
		}
	}

	drawTiledCanvas(state.background);
	drawTiledCanvas(state.public);
	return canvas;
};

Paint.prototype.startMovePlacement = function startMovePlacement (from, to, mode) {
	if (this.movePlacement) this.cancelMovePlacement();
	if (this.imagePlacement) this.cancelImagePlacement();
	if (!from || !to || (mode !== "move" && mode !== "copy")) return false;

	var state = this.getActiveLayerState();
	if (!state) return false;
	if (!this.isActiveLayerVisible()) {
		this.dispatchEvent({ type: "moveerror", message: "This layer is hidden. Show it or choose another layer to move from." });
		return false;
	}

	var x = Math.min(from[0], to[0]);
	var y = Math.min(from[1], to[1]);
	var width = Math.abs(to[0] - from[0]);
	var height = Math.abs(to[1] - from[1]);
	if (width <= 0 || height <= 0) return false;
	if (width > this.MOVE_MAX_PIXELS || height > this.MOVE_MAX_PIXELS || width * height > this.MOVE_MAX_PIXELS) {
		this.dispatchEvent({ type: "moveerror", message: "This selection is too large to move or copy (maximum 500,000 pixels)." });
		return false;
	}

	var patchCanvas = this.renderLayerRectToCanvas(state, x, y, width, height);
	var patchData = patchCanvas.getContext("2d").getImageData(0, 0, width, height).data;
	var hasPixels = false;
	for (var k = 3; k < patchData.length; k += 4) {
		if (patchData[k] !== 0) {
			hasPixels = true;
			break;
		}
	}
	if (!hasPixels) {
		this.dispatchEvent({ type: "moveerror", message: "The selected area is empty." });
		return false;
	}

	var dataUrl;
	try {
		dataUrl = patchCanvas.toDataURL("image/png");
	} catch (e) {
		console.error("Could not capture move selection", e);
		this.dispatchEvent({ type: "moveerror", message: "Could not capture the selected area." });
		return false;
	}
	if (dataUrl.length > this.MOVE_MAX_IMAGE_CHARS) {
		this.dispatchEvent({ type: "moveerror", message: "This selection is too complex to move or copy." });
		return false;
	}

	this.registerPatchCanvas(dataUrl, patchCanvas);
	this.movePlacement = {
		mode: mode,
		layerId: this.activeLayerId,
		state: state,
		from: { x: x, y: y, width: width, height: height },
		patchCanvas: patchCanvas,
		dataUrl: dataUrl,
		previewX: x,
		previewY: y
	};
	this.effectsCanvas.style.cursor = "move";
	this.drawMovePlacementPreview();
	this.dispatchEvent({ type: "cursorstatechange" });
	return true;
};

Paint.prototype.drawMovePlacementPreview = function drawMovePlacementPreview () {
	var placement = this.movePlacement;
	if (!placement) return;

	var ctx = this.effectsCanvasCtx;
	ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);

	var view = placement.state.public;
	var zoom = view.zoom;
	var leftX = view.leftTopX;
	var leftY = view.leftTopY;
	var width = placement.from.width;
	var height = placement.from.height;

	ctx.save();
	if (typeof ctx.setLineDash === "function") ctx.setLineDash([5, 4]);
	ctx.lineWidth = 2;
	ctx.strokeStyle = "rgba(69, 103, 137, 0.9)";
	if (placement.mode === "move") {
		var srcX = (placement.from.x - leftX) * zoom;
		var srcY = (placement.from.y - leftY) * zoom;
		ctx.strokeRect(srcX + 0.5, srcY + 0.5, width * zoom, height * zoom);
	}
	var destX = (placement.previewX - leftX) * zoom;
	var destY = (placement.previewY - leftY) * zoom;
	ctx.globalAlpha = 0.75;
	ctx.imageSmoothingEnabled = false;
	ctx.drawImage(placement.patchCanvas, destX, destY, width * zoom, height * zoom);
	ctx.globalAlpha = 1;
	ctx.strokeStyle = "#456789";
	ctx.strokeRect(destX + 0.5, destY + 0.5, width * zoom, height * zoom);
	ctx.restore();
};

Paint.prototype.updateMovePlacementPreview = function updateMovePlacementPreview (event) {
	var placement = this.movePlacement;
	if (!placement || !event || typeof event !== "object") return;
	var targetCoords = this.getCoords(event);
	var scaledCoords = this.scaledCoords(targetCoords, event);
	var view = placement.state.public;
	var worldX = view.leftTopX + scaledCoords[0] / view.zoom;
	var worldY = view.leftTopY + scaledCoords[1] / view.zoom;
	placement.previewX = Math.round(worldX - placement.from.width / 2);
	placement.previewY = Math.round(worldY - placement.from.height / 2);
	this.drawMovePlacementPreview();
};

Paint.prototype.finishMovePlacement = function finishMovePlacement (event) {
	var placement = this.movePlacement;
	if (!placement) return;
	if (event && typeof event === "object") this.updateMovePlacementPreview(event);

	var drawing = {
		type: "move",
		mode: placement.mode,
		x: placement.previewX,
		y: placement.previewY,
		width: placement.from.width,
		height: placement.from.height,
		image: placement.dataUrl,
		layer: placement.layerId,
		size: 0
	};
	if (placement.mode === "move") {
		drawing.cutX = placement.from.x;
		drawing.cutY = placement.from.y;
		drawing.cutWidth = placement.from.width;
		drawing.cutHeight = placement.from.height;
	}

	this.movePlacement = null;
	this.effectsCanvasCtx.clearRect(0, 0, this.effectsCanvas.width, this.effectsCanvas.height);
	this.effectsCanvas.style.cursor = "cell";
	this.addUserDrawing(drawing);
	this.dispatchEvent({ type: "cursorstatechange" });
};

Paint.prototype.cancelMovePlacement = function cancelMovePlacement () {
	if (!this.movePlacement) return;
	this.movePlacement = null;
	this.effectsCanvasCtx.clearRect(0, 0, this.effectsCanvas.width, this.effectsCanvas.height);
	this.effectsCanvas.style.cursor = "cell";
	this.dispatchEvent({ type: "cursorstatechange" });
};

Paint.prototype.drawMoveDrawing = function drawMoveDrawing (context, drawing, tiledCanvas) {
	if (!drawing) return;

	var cut = drawing.mode === "move" &&
		typeof drawing.cutX === "number" && typeof drawing.cutY === "number" &&
		typeof drawing.cutWidth === "number" && typeof drawing.cutHeight === "number" &&
		drawing.cutWidth > 0 && drawing.cutHeight > 0;
	var image = drawing.image ? this.getPatchImage(drawing.image, function () {
		this.redrawPublicDrawings();
	}.bind(this)) : null;

	if (!cut && !image) return;

	var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
	var drew = false;

	if (cut) {
		context.save();
		context.globalCompositeOperation = "destination-out";
		context.fillStyle = "#000000";
		context.fillRect(drawing.cutX, drawing.cutY, drawing.cutWidth, drawing.cutHeight);
		context.restore();
		minX = Math.min(minX, drawing.cutX);
		minY = Math.min(minY, drawing.cutY);
		maxX = Math.max(maxX, drawing.cutX + drawing.cutWidth - 1);
		maxY = Math.max(maxY, drawing.cutY + drawing.cutHeight - 1);
		drew = true;
	}

	if (image && typeof drawing.x === "number" && typeof drawing.y === "number" &&
	    typeof drawing.width === "number" && typeof drawing.height === "number" &&
	    drawing.width > 0 && drawing.height > 0) {
		context.save();
		context.globalCompositeOperation = "source-over";
		context.imageSmoothingEnabled = false;
		context.drawImage(image, drawing.x, drawing.y, drawing.width, drawing.height);
		context.restore();
		minX = Math.min(minX, drawing.x);
		minY = Math.min(minY, drawing.y);
		maxX = Math.max(maxX, drawing.x + drawing.width - 1);
		maxY = Math.max(maxY, drawing.y + drawing.height - 1);
		drew = true;
	}

	if (drew && tiledCanvas) {
		tiledCanvas.drawingRegion(minX, minY, maxX, maxY, 0);
		tiledCanvas.executeNoRedraw();
	}
};

Paint.prototype.openImageImport = function openImageImport () {
	if (this.imagePlacement) this.cancelImagePlacement();
	this.dispatchEvent({ type: "importimage" });
};

Paint.prototype.loadImportedImageFile = function loadImportedImageFile (file, callback) {
	if (!file) {
		callback("No image selected.");
		return;
	}
	if (!file.type || file.type.indexOf("image/") !== 0) {
		callback("Please choose an image file.");
		return;
	}
	if (file.size > 10 * 1024 * 1024) {
		callback("This image file is too large to import.");
		return;
	}

	var paint = this;
	var reader = new FileReader();
	reader.onload = function () {
		var image = new Image();
		image.onload = function () {
			paint.normalizeImportedImage(image, callback);
		};
		image.onerror = function () {
			callback("Could not load the selected image.");
		};
		image.src = reader.result;
	};
	reader.onerror = function () {
		callback("Could not read the selected image file.");
	};
	reader.readAsDataURL(file);
};

Paint.prototype.normalizeImportedImage = function normalizeImportedImage (image, callback) {
	var sourceWidth = image.naturalWidth || image.width;
	var sourceHeight = image.naturalHeight || image.height;
	if (!sourceWidth || !sourceHeight) {
		callback("The image has invalid dimensions.");
		return;
	}

	var maxPixels = this.IMAGE_IMPORT_MAX_PIXELS;
	var scale = Math.min(1, Math.sqrt(maxPixels / (sourceWidth * sourceHeight)));
	var width = Math.max(1, Math.floor(sourceWidth * scale));
	var height = Math.max(1, Math.floor(sourceHeight * scale));
	while (width * height > maxPixels) {
		if (width >= height) width--;
		else height--;
	}

	var canvas = document.createElement("canvas");
	canvas.width = width;
	canvas.height = height;
	var ctx = canvas.getContext("2d");
	ctx.imageSmoothingEnabled = true;
	if ("imageSmoothingQuality" in ctx) ctx.imageSmoothingQuality = "high";
	ctx.drawImage(image, 0, 0, width, height);

	var dataUrl;
	try {
		dataUrl = canvas.toDataURL("image/png");
	} catch (e) {
		callback("Could not read the image data. The image source may be blocked by cross-origin restrictions.");
		return;
	}
	if (dataUrl.length > this.IMAGE_IMPORT_MAX_IMAGE_CHARS) {
		callback("This image is too complex or too large to import.");
		return;
	}

	this.registerPatchCanvas(dataUrl, canvas);
	callback(null, { image: dataUrl, width: width, height: height });
};

Paint.prototype.startImagePlacement = function startImagePlacement (dataUrl, sourceWidth, sourceHeight) {
	if (this.movePlacement) this.cancelMovePlacement();
	if (this.imagePlacement) this.cancelImagePlacement();

	var state = this.getActiveLayerState();
	if (!state) return false;
	if (!this.isActiveLayerVisible()) {
		this.dispatchEvent({ type: "imageerror", message: "This layer is hidden. Show it or choose another layer to import onto." });
		return false;
	}
	if (!dataUrl || !sourceWidth || !sourceHeight) return false;

	var aspect = sourceWidth / sourceHeight;
	var initialScale = Math.min(1, this.IMAGE_IMPORT_INITIAL_SIZE / Math.max(sourceWidth, sourceHeight));
	var width = Math.max(1, Math.round(sourceWidth * initialScale));
	var height = Math.max(1, Math.round(width / aspect));

	var view = state.public;
	var centerX = view.leftTopX + view.canvas.width / 2 / view.zoom;
	var centerY = view.leftTopY + view.canvas.height / 2 / view.zoom;

	this.imagePlacement = {
		image: dataUrl,
		sourceWidth: sourceWidth,
		sourceHeight: sourceHeight,
		aspect: aspect,
		state: state,
		layerId: this.activeLayerId,
		phase: "place",
		anchorX: Math.round(centerX - width / 2),
		anchorY: Math.round(centerY - height / 2),
		previewX: Math.round(centerX - width / 2),
		previewY: Math.round(centerY - height / 2),
		width: width,
		height: height,
		pointerDown: false
	};
	this.effectsCanvas.style.cursor = "crosshair";
	this.drawImagePlacementPreview();
	this.dispatchEvent({ type: "cursorstatechange" });
	return true;
};

Paint.prototype.drawImagePlacementPreview = function drawImagePlacementPreview () {
	var placement = this.imagePlacement;
	if (!placement) return;

	var ctx = this.effectsCanvasCtx;
	ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);

	var image = this.getPatchImage(placement.image);
	var view = placement.state.public;
	var zoom = view.zoom;
	var worldX = placement.phase === "place" ? placement.previewX : placement.anchorX;
	var worldY = placement.phase === "place" ? placement.previewY : placement.anchorY;
	var x = (worldX - view.leftTopX) * zoom;
	var y = (worldY - view.leftTopY) * zoom;
	var width = placement.width * zoom;
	var height = placement.height * zoom;

	ctx.save();
	if (typeof ctx.setLineDash === "function") ctx.setLineDash([5, 4]);
	ctx.lineWidth = 2;
	ctx.strokeStyle = "#456789";
	if (image) {
		ctx.globalAlpha = 0.75;
		ctx.imageSmoothingEnabled = true;
		ctx.drawImage(image, x, y, width, height);
		ctx.globalAlpha = 1;
	}
	ctx.strokeRect(x + 0.5, y + 0.5, width, height);
	ctx.restore();
};

Paint.prototype.getPlacementWorldCoords = function getPlacementWorldCoords (event, state) {
	var targetCoords = this.getCoords(event);
	var scaledCoords = this.scaledCoords(targetCoords, event);
	var view = state.public;
	return [
		view.leftTopX + scaledCoords[0] / view.zoom,
		view.leftTopY + scaledCoords[1] / view.zoom
	];
};

Paint.prototype.updateImagePlacementSize = function updateImagePlacementSize (worldCoords) {
	var placement = this.imagePlacement;
	if (!placement) return;

	var dx = worldCoords[0] - placement.anchorX;
	var dy = worldCoords[1] - placement.anchorY;
	var width = Math.max(1, Math.round(Math.max(Math.abs(dx), Math.abs(dy) * placement.aspect)));
	var height = Math.max(1, Math.round(width / placement.aspect));
	var maxPixels = this.IMAGE_IMPORT_MAX_PIXELS;

	if (width > maxPixels || height > maxPixels || width * height > maxPixels) {
		var scale = Math.sqrt(maxPixels / (width * height));
		width = Math.max(1, Math.floor(width * scale));
		height = Math.max(1, Math.floor(height * scale));
		while (width * height > maxPixels) {
			if (width >= height) width--;
			else height--;
		}
	}

	placement.width = Math.max(1, width);
	placement.height = Math.max(1, height);
};

Paint.prototype.handleImagePlacementEvent = function handleImagePlacementEvent (event) {
	var placement = this.imagePlacement;
	if (!placement || !event || typeof event !== "object") return;

	if (event.type === "mousedown" && event.button === 2) {
		this.cancelImagePlacement();
		return;
	}

	if (event.type === "mousemove" || event.type === "touchmove") {
		var worldCoords = this.getPlacementWorldCoords(event, placement.state);
		if (placement.phase === "place") {
			placement.previewX = Math.round(worldCoords[0]);
			placement.previewY = Math.round(worldCoords[1]);
		} else {
			this.updateImagePlacementSize(worldCoords);
		}
		this.drawImagePlacementPreview();
		return;
	}

	if (event.type === "mousedown" || event.type === "touchstart") {
		if (event.type === "mousedown" && event.button !== 0) return;
		if (placement.phase === "place") {
			var anchor = this.getPlacementWorldCoords(event, placement.state);
			placement.anchorX = Math.round(anchor[0]);
			placement.anchorY = Math.round(anchor[1]);
			placement.previewX = placement.anchorX;
			placement.previewY = placement.anchorY;
			placement.phase = "size";
			placement.pointerDown = false;
			this.drawImagePlacementPreview();
		} else {
			placement.pointerDown = true;
		}
		return;
	}

	if (event.type === "mouseup" || event.type === "touchend") {
		if (placement.phase === "size" && placement.pointerDown) {
			this.finishImagePlacement();
		}
		return;
	}
};

Paint.prototype.finishImagePlacement = function finishImagePlacement () {
	var placement = this.imagePlacement;
	if (!placement) return;

	var drawing = {
		type: "image",
		image: placement.image,
		x: placement.anchorX,
		y: placement.anchorY,
		width: placement.width,
		height: placement.height,
		pixelCount: placement.width * placement.height,
		layer: placement.layerId,
		size: 0
	};

	this.imagePlacement = null;
	this.effectsCanvasCtx.clearRect(0, 0, this.effectsCanvas.width, this.effectsCanvas.height);
	this.effectsCanvas.style.cursor = "";
	this.addUserDrawing(drawing);
	this.dispatchEvent({ type: "cursorstatechange" });
};

Paint.prototype.cancelImagePlacement = function cancelImagePlacement () {
	if (!this.imagePlacement) return;
	this.imagePlacement = null;
	this.effectsCanvasCtx.clearRect(0, 0, this.effectsCanvas.width, this.effectsCanvas.height);
	this.effectsCanvas.style.cursor = "";
	this.dispatchEvent({ type: "cursorstatechange" });
};

Paint.prototype.drawImageDrawing = function drawImageDrawing (context, drawing, tiledCanvas) {
	if (!drawing || !drawing.image) return;
	if (typeof drawing.x !== "number" || typeof drawing.y !== "number" ||
	    typeof drawing.width !== "number" || typeof drawing.height !== "number" ||
	    drawing.width <= 0 || drawing.height <= 0) return;

	var image = this.getPatchImage(drawing.image, function () {
		this.redrawPublicDrawings();
	}.bind(this));
	if (!image) return;

	context.save();
	context.imageSmoothingEnabled = true;
	context.drawImage(image, drawing.x, drawing.y, drawing.width, drawing.height);
	context.restore();

	if (tiledCanvas) {
		tiledCanvas.drawingRegion(drawing.x, drawing.y, drawing.x + drawing.width - 1, drawing.y + drawing.height - 1, 0);
		tiledCanvas.executeNoRedraw();
	}
};

Paint.prototype.hasPressurePoints = function hasPressurePoints (path) {
	if (!path || !path.points) return false;
	for (var k = 0; k < path.points.length; k++) {
		var point = path.points[k];
		if (point && point.length > 2 && typeof point[2] === "number" && isFinite(point[2])) return true;
	}
	return false;
};

Paint.prototype.getPressurePointWidth = function getPressurePointWidth (path, point) {
	var size = path && typeof path.size === "number" ? path.size : 1;
	if (!point || point.length <= 2 || typeof point[2] !== "number" || !isFinite(point[2])) return Math.max(1, size);
	var pressure = Math.max(0, Math.min(1, point[2]));
	return Math.max(1, size * (0.1 + 0.9 * pressure));
};

Paint.prototype.getPathColorString = function getPathColorString (path) {
	var color = path && path.color;
	if (color && color.type === "gradient") {
		color = color[0] ? color[0].color : "#000000";
	}
	if (color && typeof color.toRgbString === "function") return color.toRgbString();
	return tinycolor(color || "#000000").toRgbString();
};

Paint.prototype.drawPressurePath = function drawPressurePath (ctx, path, transformPoint, widthScale) {
	if (!path || !path.points || !path.points.length) return;

	var renderPoints = [];
	for (var k = 0; k < path.points.length; k++) {
		var point = path.points[k];
		if (!point || typeof point[0] !== "number" || typeof point[1] !== "number") continue;
		var transformed = transformPoint(point);
		renderPoints.push({
			x: transformed[0],
			y: transformed[1],
			width: Math.max(1, this.getPressurePointWidth(path, point) * widthScale)
		});
	}
	if (!renderPoints.length) return;

	ctx.save();
	if (path.erase) {
		ctx.globalCompositeOperation = "destination-out";
		ctx.fillStyle = "#000000";
		ctx.strokeStyle = "#000000";
	} else {
		var color = this.getPathColorString(path);
		ctx.fillStyle = color;
		ctx.strokeStyle = color;
	}
	ctx.lineCap = "round";
	ctx.lineJoin = "round";

	if (renderPoints.length === 1) {
		var only = renderPoints[0];
		if (path.captype == "square") {
			ctx.fillRect(only.x - only.width / 2, only.y - only.width / 2, only.width, only.width);
		} else {
			ctx.beginPath();
			ctx.arc(only.x, only.y, only.width / 2, 0, 2 * Math.PI, false);
			ctx.fill();
		}
		ctx.restore();
		return;
	}

	var side1 = [];
	var side2 = [];
	for (var i = 0; i < renderPoints.length; i++) {
		var prev = renderPoints[i - 1] || renderPoints[i];
		var next = renderPoints[i + 1] || renderPoints[i];
		var dx = next.x - prev.x;
		var dy = next.y - prev.y;
		var length = Math.sqrt(dx * dx + dy * dy);
		if (length < 0.0001) {
			dx = 1;
			dy = 0;
			length = 1;
		}
		var nx = -dy / length;
		var ny = dx / length;
		var half = renderPoints[i].width / 2;
		side1.push([renderPoints[i].x - nx * half, renderPoints[i].y - ny * half]);
		side2.push([renderPoints[i].x + nx * half, renderPoints[i].y + ny * half]);
	}

	ctx.beginPath();
	ctx.moveTo(side1[0][0], side1[0][1]);
	for (var s1 = 1; s1 < side1.length; s1++) {
		ctx.lineTo(side1[s1][0], side1[s1][1]);
	}
	for (var s2 = side2.length - 1; s2 >= 0; s2--) {
		ctx.lineTo(side2[s2][0], side2[s2][1]);
	}
	ctx.closePath();
	for (var j = 0; j < renderPoints.length; j++) {
		var pointRadius = renderPoints[j].width / 2;
		ctx.moveTo(renderPoints[j].x + pointRadius, renderPoints[j].y);
		ctx.arc(renderPoints[j].x, renderPoints[j].y, pointRadius, 0, 2 * Math.PI, false);
	}
	ctx.fill();
	ctx.restore();
};

Paint.prototype.drawPathTiledCanvas = function drawPathTiledCanvas (path, ctx, tiledCanvas) {
	if (this.hasPressurePoints(path)) {
		var pressureBounds = this.getPathBounds(path);
		if (!pressureBounds) return;
		this.drawPressurePath(ctx, path, function (point) {
			return [point[0], point[1] + this.FIX_CANVAS_PIXEL_SIZE];
		}.bind(this), 1);
		tiledCanvas.drawingRegion(pressureBounds.minX, pressureBounds.minY, pressureBounds.maxX, pressureBounds.maxY, path.size);
		tiledCanvas.execute();
		this.redrawFrames();
		return;
	}

	if (path.points.length === 1) {
		if (!path.erase) path.color = tinycolor(path.color);
		var point = path.points[0];
		var pointX = point[0],
		    pointY = point[1] + this.FIX_CANVAS_PIXEL_SIZE;
		ctx.save();
		if (path.erase) {
			ctx.globalCompositeOperation = "destination-out";
			ctx.fillStyle = "#000000";
		} else {
			ctx.fillStyle = path.color.toRgbString();
		}
		if (path.captype == "square") {
			ctx.fillRect(pointX - path.size / 2, pointY - path.size / 2, path.size, path.size);
		} else {
			ctx.beginPath();
			ctx.arc(pointX, pointY, path.size / 2, 0, 2 * Math.PI, false);
			ctx.fill();
		}
		ctx.restore();
		tiledCanvas.drawingRegion(point[0], point[1], point[0], point[1], path.size);
		tiledCanvas.execute();
		this.redrawFrames();
		return;
	}

	var minX = path.points[0][0],
	    minY = path.points[0][1],
	    maxX = path.points[0][0],
	    maxY = path.points[0][1];

	// Start on the first point
	ctx.save();
	ctx.beginPath();
	ctx.moveTo(path.points[0][0], path.points[0][1] + this.FIX_CANVAS_PIXEL_SIZE); // Might not be necessary

	// Connect a line between all points
	for (var pointId = 1; pointId < path.points.length; pointId++) {
		ctx.lineTo(path.points[pointId][0], path.points[pointId][1] + this.FIX_CANVAS_PIXEL_SIZE); // Might not be necessary

		minX = Math.min(path.points[pointId][0], minX);
		minY = Math.min(path.points[pointId][1], minY);
		maxX = Math.max(path.points[pointId][0], maxX);
		maxY = Math.max(path.points[pointId][1], maxY);
	}

	if (path.erase) {
		ctx.globalCompositeOperation = "destination-out";
		ctx.strokeStyle = "#000000";
	} else {
		ctx.strokeStyle = path.color.toRgbString();
	}
	ctx.lineWidth = path.size; // Might not be necessary

	ctx.lineJoin = "round";
    //apply cap type
    if (path.captype == "square") {
        ctx.lineCap= "square";
    } else if (path.captype == "butt"){
        ctx.lineCap= "butt";
    } else {
        ctx.lineCap = "round";
    }

	ctx.stroke();
	ctx.restore();
	tiledCanvas.drawingRegion(minX, minY, maxX, maxY, path.size);
	tiledCanvas.execute();
	
	this.redrawFrames();
};

Paint.prototype.drawPath = function drawPath (path, ctx, tiledCanvas) {
	var ctx = ctx || this.pathContext;
	if (!path.points || !path.points[0]) return;

	if (tiledCanvas) {
		this.drawPathTiledCanvas(path, ctx, tiledCanvas);
		return;
	}

	if (this.hasPressurePoints(path)) {
		this.drawPressurePath(ctx, path, function (point) {
			return [
				(point[0] - this.public.leftTopX) * this.public.zoom,
				(point[1] - this.public.leftTopY) * this.public.zoom + this.FIX_CANVAS_PIXEL_SIZE
			];
		}.bind(this), this.public.zoom);
		return;
	}

	if (path.points.length === 1) {
		var point = path.points[0];
		var pointX = (point[0] - this.public.leftTopX) * this.public.zoom;
		var pointY = (point[1] - this.public.leftTopY) * this.public.zoom + this.FIX_CANVAS_PIXEL_SIZE;
		var radius = path.size * this.public.zoom / 2;

		if (path.color.type == "gradient") {
			var gradientColor = path.color[0] ? path.color[0].color : "black";
			ctx.fillStyle = typeof gradientColor.toRgbString == "function" ? gradientColor.toRgbString() : gradientColor;
		} else {
			path.color = tinycolor(path.color);
			ctx.fillStyle = path.color.toRgbString();
		}

		if (path.captype == "square") {
			ctx.fillRect(pointX - radius, pointY - radius, radius * 2, radius * 2);
		} else {
			ctx.beginPath();
			ctx.arc(pointX, pointY, radius, 0, 2 * Math.PI, false);
			ctx.fill();
		}
		return;
	}

	// Start on the first point
	ctx.beginPath();
	var x = path.points[0][0] - this.public.leftTopX,
	    y = path.points[0][1] - this.public.leftTopY;
	ctx.moveTo(x * this.public.zoom, y * this.public.zoom + this.FIX_CANVAS_PIXEL_SIZE);

	var minX = Infinity;
	var minY = Infinity;
	var maxX = -Infinity;
	var maxY = -Infinity;

	// Connect a line between all points
	for (var pointId = 1; pointId < path.points.length; pointId++) {
		var x = path.points[pointId][0] - this.public.leftTopX,
		    y = path.points[pointId][1] - this.public.leftTopY;
		ctx.lineTo(x * this.public.zoom, y * this.public.zoom + this.FIX_CANVAS_PIXEL_SIZE);
		if (x < minX) minX = x;
		if (x > maxX) maxX = x;
	}

	if (path.color.type == "gradient") {
		var lastX = path.points[path.points.length - 1][0];
		var lastY = path.points[path.points.length - 1][1];

		var gradient = ctx.createLinearGradient(minX, 0,
		                                        maxX, 0);

		for (var k = 0; k < path.color.length; k++) {
			gradient.addColorStop(path.color[k].pos, path.color[k].color);
		}

		ctx.strokeStyle = gradient;
	} else {
		path.color = tinycolor(path.color);
		ctx.strokeStyle = path.color.toRgbString();
	}

	ctx.lineWidth = path.size * this.public.zoom;

	ctx.lineJoin = "round";
    //apply cap type
    if (path.captype == "square") {
        ctx.lineCap= "square";
    } else if (path.captype == "butt"){
        ctx.lineCap= "butt";
    } else {
        ctx.lineCap = "round";
    }

	ctx.stroke();
};

Paint.prototype.redrawLocals = function redrawLocals (noclear) {
	// Force the redrawing of locals in this frame
	for (var k = 0; k < this.layerOrder.length; k++) {
		var state = this.layerStates[this.layerOrder[k]];
		if (state) state.local.clearAll();
	}
	this.localDrawings.forEach(this.drawDrawing.bind(this, "local"));

	for (var id in this.layerStates) {
		this.layerStates[id].local.redrawOnce();
	}
};

Paint.prototype.removeLocalDrawing = function removeLocalDrawing (drawing) {
	var index = this.localDrawings.indexOf(drawing);
	this.localDrawings.splice(index, 1);
	this.redrawLocalDrawings();
};

// From, to: [0, 0]
// frames: number of frames
Paint.prototype.addFrame = function addFrame (from, to, frames, opacity, gutter, shift, customWidth) {
	var width = Math.abs(from[0] - to[0]);
	this.frames.push({
		leftTop: [Math.min(from[0], to[0]), Math.min(from[1], to[1])],
		width: customWidth || width,
		height: Math.abs(from[1] - to[1]),
		shift: shift || (width / frames),
		opacity: opacity,
		gutter: gutter || 0
	});
	this.redrawFrames();
};

Paint.prototype.addPublicDrawings = function addPublicDrawings (drawings) {
	for (var k = 0; k < drawings.length; k++) this.addPublicDrawing(drawings[k]);
};

Paint.prototype.addPublicDrawing = function addPublicDrawing (drawing) {
	drawing.layer = this.resolveLayerId(drawing.layer);
	this.publicdrawings.push(drawing);
	var layerState = this.getDrawingLayerState(drawing);
	if (drawing.erase) {
		this.applyEraserPath(drawing, layerState);
	} else if (this.isBackgroundFill(drawing)) {
		this.applyFillBehindToBackgroundLayer(drawing, layerState);
	} else {
		if (this.isMoveCut(drawing)) this.applyMoveCutToBackgroundLayer(drawing, layerState);
		this.drawDrawing("public", drawing);
	}
	this.redrawFrames();
};

Paint.prototype.undodrawings = function undodrawings (socketid, all) {
	for (var k = this.publicdrawings.length - 1; k >= 0; k--) {
		if (this.publicdrawings[k].id == socketid || this.publicdrawings[k].socketid == socketid) {
			this.publicdrawings.splice(k, 1);

			if (!all) break;
		}
	}

	for (var layerIndex = 0; layerIndex < this.layerOrder.length; layerIndex++) {
		var state = this.layerStates[this.layerOrder[layerIndex]];
		if (!state) continue;
		this.restoreBaseSnapshots(state);
		state.public.clearAll();
	}
	this.drawDrawings("public", this.publicdrawings);
	for (var layerIndex = 0; layerIndex < this.layerOrder.length; layerIndex++) {
		var state = this.layerStates[this.layerOrder[layerIndex]];
		if (state) this.reapplyBackgroundDrawings(state);
	}
	this.redrawFrames();
};

Paint.prototype.isDrawingInProgress = function isDrawingInProgress () {
	return !!(this.brushing || this.blendState || this.sprayState || (this.lastLinePoint && this.leftClick) ||
		(this.curvePoints && this.curvePoints.length) || this.imagePlacement || this.movePlacement);
};

Paint.prototype.undo = function undo () {
	// Ignore undo requests while a stroke/edit is still being made so the
	// active stroke cannot be finalized against stale history.
	if (this.isDrawingInProgress()) return false;
	this.dispatchEvent({
		type: "undo"
	});
	return true;
};

Paint.prototype.redo = function redo () {
	if (this.isDrawingInProgress()) return false;
	this.dispatchEvent({
		type: "redo"
	});
	return true;
};

Paint.prototype.redodrawings = function redodrawings (socketid, drawing) {
	this.addPublicDrawing(drawing);
};

Paint.prototype.addPath = function addPath (id, props) {
	props.layer = this.resolveLayerId(props.layer);
	this.paths[id] = props;
	this.paths[id].points = this.paths[id].points || [];
	this.redrawPaths();
	this.redrawFrames();
};

Paint.prototype.addPathPoint = function addPathPoint (id, point) {
	if (!this.paths[id]) {
		console.error("Path ", id, " not known. Can't add point.");
		return;
	}

	this.paths[id].points.push(point);
	this.redrawPaths();
	this.redrawFrames();
};

Paint.prototype.generateGrid = function generateGrid (leftTop, squares, sqwidth, sqheight, gutter) {
	for (var k = 0; k < squares; k++) {
		var localLeftTop = [leftTop[0] + k * sqwidth + k * gutter, leftTop[1]];
		this.addUserPath();
		this.addUserPathPoint(localLeftTop);
		this.addUserPathPoint([localLeftTop[0] + sqwidth, localLeftTop[1]]);
		this.addUserPathPoint([localLeftTop[0] + sqwidth, localLeftTop[1] + sqheight]);
		this.addUserPathPoint([localLeftTop[0]          , localLeftTop[1] + sqheight]);
		this.addUserPathPoint(localLeftTop);
		this.endUserPath();
	}
};

Paint.prototype.previewGrid = function previewGrid (leftTop, squares, sqwidth, sqheight, gutter) {
	var context = this.effectsCanvasCtx;
	context.clearRect(0, 0, this.effectsCanvas.width, this.effectsCanvas.height);
	var x = (leftTop[0] - this.public.leftTopX) * this.public.zoom,
	    y = (leftTop[1] - this.public.leftTopY) * this.public.zoom;
	context.setLineDash([]); // overwrite the selection tool line dash effect
	for (var k = 0; k < squares; k++) {
		var localLeftTop = [x + k * sqwidth * this.public.zoom + k * gutter * this.public.zoom, y];
		context.beginPath();

		context.rect(localLeftTop[0], localLeftTop[1], sqwidth * this.public.zoom, sqheight * this.public.zoom);
		context.lineWidth = this.current_size * this.public.zoom;
		context.strokeStyle = this.current_color.toRgbString();
		context.stroke();
	}
};

// Draw the given path on the public layer and remove it
Paint.prototype.finalizePath = function finalizePath (id) {
	if (!this.paths[id]) {
		return;
	}

	var layerState = this.getDrawingLayerState(this.paths[id]);
	this.paths[id].layer = layerState.id;
	if (this.paths[id].erase) {
		this.applyEraserPath(this.paths[id], layerState);
	} else {
		this.drawPath(this.paths[id], layerState.public.context, layerState.public);
	}
	this.publicdrawings.push(this.paths[id]);
	this.removePath(id);
};

Paint.prototype.removePath = function removePath (id) {
	delete this.paths[id];
	this.redrawPaths();
};

// Remove the given point of the given path
// Returns true if removed, false if not
Paint.prototype.removePathPoint = function removePathPoint (id, point) {
	for (var k = this.paths.points.length - 1; k >= 0; k++) {
		if (this.paths.points[k] == point) {
			this.paths.points.splice(k, 1);
			this.redrawPaths();
			return true;
		}
	}

	return false;
};

// Function that should be called when a new drawing is added
// because of a user interaction. Calls the userdrawing event
Paint.prototype.addUserDrawing = function addUserDrawing (drawing) {
	if (!this.isActiveLayerVisible()) return;
	drawing.layer = this.activeLayerId;
	this.drawDrawing("local", drawing);
	this.localDrawings.push(drawing);

	this.dispatchEvent({
		type: "userdrawing",
		drawing: drawing,
		removeDrawing: this.removeLocalDrawing.bind(this, drawing)
	});
};

// Functions for the current user path (user path = path we are drawing)
Paint.prototype.addUserPath = function addUserPath (captype, erase) {
	if (!this.isActiveLayerVisible()) return;
	erase = !!erase;
	this.localUserPaths.push({
		type: "path",
        captype: captype,
		color: erase ? tinycolor("#000000") : this.current_color,
		size: this.current_size,
		layer: this.activeLayerId,
		erase: erase
	});

	this.dispatchEvent({
		type: "startuserpath",
		props: this.localUserPaths[this.localUserPaths.length - 1]
	});
};

Paint.prototype.addUserPathPoint = function dispatchPathPoint (point) {
	var lastPath = this.localUserPaths[this.localUserPaths.length - 1];
	lastPath.points = lastPath.points || [];
	lastPath.points.push(point);

	this.dispatchEvent({
		type: "userpathpoint",
		point: point,
		removePathPoint: this.removeUserPathPoint.bind(this, lastPath, point)
	});

	this.redrawPaths();
};

Paint.prototype.endUserPath = function endUserPath () {
	var lastPath = this.localUserPaths[this.localUserPaths.length - 1];
	
	if (typeof lastPath === 'undefined')
		return;
	
	this.dispatchEvent({
		type: "enduserpath",
		removePath: this.removeUserPath.bind(this, lastPath)
	});
};

Paint.prototype.removeUserPathPoint = function removeUserPathPoint (path, point) {
	for (var k = 0; k < path.points.length; k++) {
		if (path.points[k] == point) {
			path.points.splice(k, 1);
			return;
		}
	}
};

Paint.prototype.removeUserPath = function removeUserPath (path, finalize, id) {
	path.socketid = id;
	path.layer = this.resolveLayerId(path.layer);
	this.publicdrawings.push(path);
	for (var k = 0; k < this.localUserPaths.length; k++) {
		if (this.localUserPaths[k] == path) {
            if (finalize) {
                var layerState = this.getDrawingLayerState(path);
                if (path.erase) {
                    this.applyEraserPath(path, layerState);
                } else {
                    this.drawPath(path, layerState.public.context, layerState.public);
                }
            }

			this.localUserPaths.splice(k, 1);
			this.redrawPaths();
			return true;
		}
	}

	return false;
};

// Put the drawings on the given layer ('background', 'public', 'local', 'effects')
// This function forces a redraw after the drawings have been added
Paint.prototype.drawDrawings = function drawDrawings (layer, drawings) {
	for (var dKey = 0; dKey < drawings.length; dKey++) {
		var drawing = drawings[dKey];
		var layerState = this.getDrawingLayerState(drawing);
		var target = layerState && layerState[layer];
		if (!target) continue;
		if (layer === "public" && this.isBackgroundFill(drawing)) continue;

		if (typeof this.drawFunctions[drawing.type] == "function")
			this.drawFunctions[drawing.type].call(this, target.context, drawing, target);
		else if (drawing.points)
			this.drawFunctions.path.call(this, target.context, drawing, target);
		else
			console.error("Unkown drawing", drawing);
	}

	for (var k = 0; k < this.layerOrder.length; k++) {
		var state = this.layerStates[this.layerOrder[k]];
		if (state && state[layer] && typeof state[layer].redrawOnce === "function")
			state[layer].redrawOnce();
	}
};

// Put the drawing on the given layer ('background', 'public', 'local', 'effects')
// This function only redraws at the next browser drawframe
Paint.prototype.drawDrawing = function drawDrawing (layer, drawing) {
	var layerState = this.getDrawingLayerState(drawing);
	var target = layerState && layerState[layer];
	if (!target) return;
	if (layer === "public" && this.isBackgroundFill(drawing)) {
		this.applyFillBehindToBackgroundLayer(drawing, layerState);
		return;
	}

	if (typeof this.drawFunctions[drawing.type] == "function")
		this.drawFunctions[drawing.type].call(this, target.context, drawing, target);
	else if (drawing.points)
		this.drawFunctions.path.call(this, target.context, drawing, target);
	else
		console.error("Unkown drawing", drawing);

	target.redrawOnce();
};

Paint.prototype.pickColorFromEvent = function pickColorFromEvent (event) {
	var targetCoords = this.getCoords(event);
	this.setColor(this.getColorAt(targetCoords).setAlpha(this.current_color.getAlpha()));
};

// User interaction on the canvas
Paint.prototype.exectool = function exectool (event) {
	// Don't do the default stuff
	if (event && typeof event.preventDefault == "function")
		event.preventDefault();

	if (this.imagePlacement && event && typeof event === "object") {
		this.handleImagePlacementEvent(event);
		return;
	}

	if (this.movePlacement && event && typeof event === "object") {
		if (event.type === "mousedown" && event.button === 2) {
			this.cancelMovePlacement();
			return;
		}
		if (event.type === "mousemove" || event.type === "touchmove") {
			this.updateMovePlacementPreview(event);
			return;
		}
		if (event.type === "mousedown" || event.type === "touchstart") {
			this.updateMovePlacementPreview(event);
			return;
		}
		if (event.type === "mouseup" || event.type === "touchend") {
			this.finishMovePlacement(event);
			return;
		}
		return;
	}
	
	if (event.type == "mousedown") {
		if (event.button === 0) {
			this.leftClick = true;
		}
		if (event.button === 2) {
			this.rightClick = true;
		}
	}
	else if (event.type == "mouseup") {
		if (event.button === 0) {
			this.leftClick = false;
		}
		if (event.button === 2) {
			this.rightClick = false;
		}
	}

	// Right click picks the color under the cursor without changing tools.
	// Alt+right-drag keeps its existing brush size behavior, and right click
	// still finishes an in-progress curve.
	if (event && typeof event === "object") {
		var curveInProgress = this.current_tool === "curve" && this.curvePoints && this.curvePoints.length;
		if (!curveInProgress && event.type === "mousedown" && event.button === 2 && !event.altKey) {
			this.rightPicking = true;
			this.pickColorFromEvent(event);
			return;
		}
		if (this.rightPicking && (event.type === "mousemove" || event.type === "mouseleave" || (event.type === "mouseup" && event.button === 2))) {
			if (event.type === "mousemove") this.pickColorFromEvent(event);
			if (event.type === "mouseleave") {
				this.leftClick = false;
				this.rightClick = false;
			}
			if (event.type !== "mousemove") delete this.rightPicking;
			return;
		}
	}

	var drawingPointerEvent = event && typeof event === "object";
	var isDrawingStart = drawingPointerEvent && ((event.type === "mousedown" && event.button === 0) || event.type === "touchstart");
	var isDrawingEnd = drawingPointerEvent && ((event.type === "mouseup" && event.button === 0) || event.type === "touchend" || event.type === "mouseleave");

	if (isDrawingStart && this.current_tool !== "text" && this.isDrawingTool(this.current_tool) &&
		this.isActiveLayerVisible() && !this.rightClick && !(this.leftClick && this.keyMap[82])) {
		if (!this._drawingActive) {
			this._drawingActive = true;
			this.dispatchEvent({ type: "startdrawing" });
		}
	} else if ((isDrawingEnd || (!drawingPointerEvent && event === "remove")) && this._drawingActive) {
		delete this._drawingActive;
		this.dispatchEvent({ type: "stopdrawing" });
	}

	if (typeof this.tools[this.current_tool] == "function") {
		var blockedByHiddenLayer = typeof event === "object" && this.isDrawingTool(this.current_tool) && !this.isActiveLayerVisible();
		if (blockedByHiddenLayer) {
			this.leftClick = false;
			this.rightClick = false;
			if (event.type === "mousedown" || event.type === "touchstart") {
				this.dispatchEvent({ type: "blockeddrawing" });
			}
		} else if (this.rightClick && event.altKey) { // right click
			this.tools["change_size"](this, event);
		} else if (this.leftClick && this.keyMap[82]) {
			this.tools["change_rotation"](this, event);
		}
		else
			this.tools[this.current_tool](this, event);
	}

	if (typeof event == "object") {
		var coords = this.getCoords(event);
		coords = this.scaledCoords(coords, event);
		coords[0] = this.local.leftTopX + (coords[0] / this.local.zoom);
		coords[1] = this.local.leftTopY + (coords[1] / this.local.zoom);

		this.setMouseCoords(coords[0], coords[1]);
	}

	if (document.activeElement && document.activeElement !== this.textToolInput)
		document.activeElement.blur();
};

Paint.prototype.getCursorTool = function getCursorTool () {
	if (this.imagePlacement) return "importimage";
	if (this.movePlacement) return this.movePlacement.mode === "copy" ? "copy" : "move";
	return this.current_tool;
};

Paint.prototype.getCursorState = function getCursorState () {
	var color = this.current_color;
	if (color && color.type === "gradient") {
		color = color[0] ? color[0].color : "#000000";
	}
	return {
		tool: this.getCursorTool(),
		size: this.current_size,
		color: color && typeof color.toRgbString === "function" ? color.toRgbString() : "#000000"
	};
};

Paint.prototype.changeTool = function changeTool (tool) {
	if (this.movePlacement) this.cancelMovePlacement();
	if (this.imagePlacement) this.cancelImagePlacement();
	if (this.disableDrawing && this.isDrawingTool(tool)) tool = "grab";
	this.exectool("remove");
	this.current_tool = tool;
	this.effectsCanvasCtx.clearRect(0, 0, this.effectsCanvas.width, this.effectsCanvas.height);

	for (var name in this.controls.byName)
		this.controls.byName[name].input.classList.remove("paint-selected-tool");

	var textRotationControl = this.controls.byName["text-rotation"];
	if (textRotationControl && textRotationControl.containerAppend) {
		this.updateControlVisibility("text-rotation");
	}

	this.controls.byName[tool].input.classList.add("paint-selected-tool");
	this.exectool("setup");
	this.dispatchEvent({ type: "cursorstatechange" });
};

Paint.prototype.isControlVisible = function isControlVisible (name) {
	return !(this.hiddenControls && this.hiddenControls[name]);
};

Paint.prototype.updateControlVisibility = function updateControlVisibility (name) {
	var control = this.controls && this.controls.byName && this.controls.byName[name];
	if (!control || !control.containerAppend) return;

	var visible = this.isControlVisible(name);
	if (name === "text-rotation") visible = visible && this.current_tool === "text";

	var element = control.containerAppend;
	var next = element.nextSibling;
	if (next && next.classList && next.classList.contains("sp-replacer")) {
		// Spectrum hides the original color input and inserts a replacer next to it.
		next.style.display = visible ? "" : "none";
		return;
	}
	if (element.style) element.style.display = visible ? "" : "none";
};

Paint.prototype.setControlVisible = function setControlVisible (name, visible) {
	if (!this.controls || !this.controls.byName || !this.controls.byName[name]) return false;
	this.hiddenControls = this.hiddenControls || {};
	if (visible) delete this.hiddenControls[name];
	else this.hiddenControls[name] = true;
	this.updateControlVisibility(name);
	return true;
};

Paint.prototype.addControl = function addControl (control, beforeName) {
	if (!this.controls || !control || !control.name) return false;
	var built = this.controls.addControl(control, beforeName || control.before);
	if (!built) return false;
	this.hiddenControls = this.hiddenControls || {};
	this.updateControlVisibility(control.name);
	return true;
};

Paint.prototype._changeColor = function _changeColor (color) {
	this.current_color = tinycolor(color);
	this.currentColorMode = "color";
	this.effectsCanvasCtx.clearRect(0, 0, this.effectsCanvas.width, this.effectsCanvas.height);
	this.dispatchEvent({ type: "cursorstatechange" });
};

// Change gradient coming from the gradientcreator
Paint.prototype._changeGradient = function _changeGradient (event) {
	this.current_color = event.stops;
	this.current_color.type = "gradient";
	this.effectsCanvasCtx.clearRect(0, 0, this.effectsCanvas.width, this.effectsCanvas.height);
	this.dispatchEvent({ type: "cursorstatechange" });
};

Paint.prototype.changeToolSize = function changeToolSize (size, setinput) {
	if (this.brushing) return;

	if (size > this.settings.maxSize) size = this.settings.maxSize;
	if (size <= 1) size = this.MIN_PATH_WIDTH;
	if (size == 2.001) size = 2;

	this.current_size = parseFloat(size);
	
	this.effectsCanvasCtx.clearRect(0, 0, this.effectsCanvas.width, this.effectsCanvas.height);

	if (setinput) {
		this.controls.byName["tool-size"].input.value = size;
		this.controls.byName["tool-size"].integerOutput.textContent = (size==this.MIN_PATH_WIDTH) ? '1' : size; // display 1 instead of min path size fraction
	}
	if (this.lastMovePoint) {
		var context = this.effectsCanvasCtx;
		context.beginPath();
		context.arc(this.lastMovePoint[0], this.lastMovePoint[1], (this.current_size * this.local.zoom) / 2, 0, 2 * Math.PI, true);
		context.fillStyle = this.current_color.toRgbString();
		context.fill();
	}
	this.dispatchEvent({ type: "cursorstatechange" });
};

Paint.prototype.setColor = function setColor (color) {
	if (this.brushing) return;
	this._changeColor(color);
	$(this.controls.byName["tool-color"].input).spectrum("set", this.current_color);
};

Paint.prototype.createControlArray = function createControlArray () {
	return [{
		name: "grab",
		type: "button",
		image: "images/icons/grab.png",
		title: "Change tool to grab",
		value: "grab",
		action: this.changeTool.bind(this)
	}, {
		name: "line",
		type: "button",
		image: "images/icons/line.png",
		title: "Change tool to line",
		value: "line",
		action: this.changeTool.bind(this)
	}, {
		name: "curve",
		type: "button",
		image: "images/icons/curve.png",
		title: "Change tool to curve (click points, double-click or Enter to finish)",
		value: "curve",
		action: this.changeTool.bind(this)
	}, {
		name: "brush",
		type: "button",
		image: "images/icons/brush.png",
		title: "Change tool to brush",
		value: "brush",
		action: this.changeTool.bind(this)
	}, {
		name: "pressure",
		type: "button",
		image: "images/icons/pressurebrush.png",
		title: "Change tool to pressure brush (reacts to pen pressure)",
		value: "pressure",
		action: this.changeTool.bind(this)
	}, {
		name: "eraser",
		type: "button",
		image: "images/icons/eraser.png",
		title: "Change tool to eraser",
		value: "eraser",
		action: this.changeTool.bind(this)
	}, {
		name: "fill",
		type: "button",
		image: "images/icons/fill.png",
		title: "Change tool to fill",
		value: "fill",
		action: this.changeTool.bind(this)
	}, {
		name: "blend",
		type: "button",
		image: "images/icons/blend.svg",
		title: "Change tool to blend (smudge colors)",
		value: "blend",
		action: this.changeTool.bind(this)
	}, {
		name: "spray",
		type: "button",
		image: "images/icons/spray.svg",
		title: "Change tool to spray",
		value: "spray",
		action: this.changeTool.bind(this)
	}, {
		name: "stamp_ok",
		type: "button",
		classAppend: "stamp-button ",
		text: "\u2705",
		title: "Stamp a green OK",
		value: "stamp_ok",
		action: this.changeTool.bind(this)
	}, {
		name: "stamp_up",
		type: "button",
		classAppend: "stamp-button ",
		text: "\uD83D\uDC4D",
		title: "Stamp a thumbs up",
		value: "stamp_up",
		action: this.changeTool.bind(this)
	}, {
		name: "stamp_down",
		type: "button",
		classAppend: "stamp-button ",
		text: "\uD83D\uDC4E",
		title: "Stamp a thumbs down",
		value: "stamp_down",
		action: this.changeTool.bind(this)
	}, {
		name: "stamp_smile",
		type: "button",
		classAppend: "stamp-button ",
		text: "\uD83D\uDE42",
		title: "Stamp a smiley",
		value: "stamp_smile",
		action: this.changeTool.bind(this)
	}, {
		name: "importimage",
		type: "button",
		image: "images/icons/importimage.png",
		title: "Import an image",
		action: this.openImageImport.bind(this)
	}, {
		name: "text",
		type: "button",
		image: "images/icons/text.png",
		title: "Change tool to text",
		value: "text",
		action: this.changeTool.bind(this)
	}, {
		name: "picker",
		type: "button",
		image: "images/icons/picker.png",
		title: "Change tool to picker",
		value: "picker",
		action: this.changeTool.bind(this)
	}, {
		name: "zoom",
		type: "button",
		image: "images/icons/zoom.png",
		title: "Change tool to zoom",
		value: "zoom",
		action: this.changeTool.bind(this)
	}, {
		name: "select",
		type: "button",
		image: "images/icons/select.png",
		title: "Change tool to select",
		value: "select",
		action: this.changeTool.bind(this)
	}, {
		name: "undo",
		type: "button",
		image: "images/icons/undo.png",
		title: "Undo drawing",
		action: this.undo.bind(this)
	}, {
		name: "redo",
		type: "button",
		image: "images/icons/redo.png",
		title: "Redo drawing",
		action: this.redo.bind(this)
	}, /*{
		name: "block",
		type: "button",
		image: "images/icons/block.png",
		title: "Change tool to block",
		value: "block",
		action: this.changeTool.bind(this)
	},*/ {
		name: "tool-size",
		type: "integer",
		range: this.settings.brushSizeInput !== "number",
		text: "Tool size",
		min: 1,
		max: this.defaultSettings.maxSize,
		value: 5,
		title: "Change the size of the tool",
		action: this.changeToolSize.bind(this)
	}, {
		name: "text-rotation",
		type: "integer",
		classAppend: "text-rotation ",
		range: true,
		text: "Text rotation",
		min: -180,
		max: 180,
		value: this.textRotation,
		title: "Rotation of new text in degrees",
		action: this.setTextRotation.bind(this)
	}, {
		name: "zoom-in",
		type: "button",
		image: "images/icons/zoomin.png",
		title: "Zoom in",
		value: 1.2,
		action: this.zoom.bind(this)
	}, {
		name: "zoom-reset",
		type: "button",
		image: "images/icons/zoomreset.png",
		title: "Reset zoom",
		value: 1,
		action: this.zoomAbsolute.bind(this)
	}, {
		name: "zoom-out",
		type: "button",
		image: "images/icons/zoomout.png",
		title: "Zoom out",
		value: 1 / 1.2,
		action: this.zoom.bind(this)
	}, {
		name: "toggle-grid",
		type: "button",
		image: "images/icons/grid.svg",
		title: "Toggle grid",
		action: this.toggleGrid.bind(this)
	}, {
		name: "tool-color",
		type: "color",
		text: "Tool color",
		value: "#FFFFFF",
		title: "Change the color of the tool",
		action: this._changeColor.bind(this)
	}/*, {
		name: "gradient",
		type: "gradient",
		action: this._changeGradient.bind(this)
	}*/];
};

Paint.prototype.zoom = function zoom (zoomFactor) {
	this.zoomAbsolute(this.public.zoom * zoomFactor);
};

Paint.prototype.zoomToPoint = function zoomToPoint(zoomFactor, pointX, pointY){
	if((zoomFactor>0.98)&&(zoomFactor<1.02)) zoomFactor=1;
	if (zoomFactor < 0.1) zoomFactor = 0.1;
	
	pointX = this.public.leftTopX + (pointX / this.public.zoom);
	pointY = this.public.leftTopY + (pointY / this.public.zoom);
	
	var ratioX = (pointX - this.public.leftTopX) / (this.canvasArray[0].width / this.public.zoom);
	var ratioY = (pointY - this.public.leftTopY) / (this.canvasArray[0].height / this.public.zoom);
	
	var newX = pointX - ((ratioX * this.canvasArray[0].width) / zoomFactor);
	var newY = pointY - ((ratioY * this.canvasArray[0].height) / zoomFactor);
	
	if(zoomFactor==1){
		newX=Math.round(newX)
		newY=Math.round(newY)
	}
	
	this.absoluteZoomLayers(zoomFactor);

	this.goto(newX, newY);

	this.effectsCanvasCtx.clearRect(0, 0, this.effectsCanvas.width, this.effectsCanvas.height);
	this.redrawPaths();
	this.redrawFrames();
}

Paint.prototype.zoomAbsolute = function zoomAbsolute (zoomFactor) {
	if((zoomFactor>0.98)&&(zoomFactor<1.02)) zoomFactor=1;
	if (zoomFactor < 0.1) zoomFactor = 0.1;
	
	var currentMiddleX = this.public.leftTopX + this.canvasArray[0].width / this.public.zoom / 2;
	var currentMiddleY = this.public.leftTopY + this.canvasArray[0].height / this.public.zoom / 2;

	var newX = currentMiddleX - this.canvasArray[0].width / zoomFactor / 2;
	var newY = currentMiddleY - this.canvasArray[0].height / zoomFactor / 2;
	
	if(zoomFactor==1){
		newX=Math.round(newX)
		newY=Math.round(newY)
	}

	this.absoluteZoomLayers(zoomFactor);

	this.goto(newX, newY);

	this.effectsCanvasCtx.clearRect(0, 0, this.effectsCanvas.width, this.effectsCanvas.height);
	this.redrawPaths();
	this.redrawFrames();
};

Paint.prototype.absoluteZoomLayers = function absoluteZoomLayers (zoomFactor) {
	for (var k = 0; k < this.layerOrder.length; k++) {
		var state = this.layerStates[this.layerOrder[k]];
		if (!state) continue;
		state.public.absoluteZoom(zoomFactor);
		state.background.absoluteZoom(zoomFactor);
		state.local.absoluteZoom(zoomFactor);
	}
};

// Get the coordinates of the event relative to the upper left corner of the target element
Paint.prototype.getCoords = function getCoords (event) {
	// If there is no clientX/Y (meaning no mouse event) and there are no changed touches
	// meaning no touch event, then we can't get the coords relative to the target element
	// for this event
	if ((typeof event.clientX !== "number" && (!event.changedTouches || !event.changedTouches[0])) ||
		(typeof event.clientY !== "number" && (!event.changedTouches || !event.changedTouches[0])))
		return [0, 0];


	// Return the coordinates relative to the target element
	var clientX = (typeof event.clientX === 'number') ? event.clientX : event.changedTouches[0].clientX,
	    clientY = (typeof event.clientY === 'number') ? event.clientY : event.changedTouches[0].clientY,
	    target = event.target || document.elementFromPoint(clientX, clientY);

	if (this.boundingBoxList.indexOf(target) == -1)
		this.boundingBoxList.push(target);

	target.boundingBoxCache = target.boundingBoxCache || target.getBoundingClientRect();

	var relativeX = clientX - target.boundingBoxCache.left,
	    relativeY = clientY - target.boundingBoxCache.top;

	return [relativeX, relativeY];
};

// TODO: Fix rotation and mirror
Paint.prototype.getColorAt = function getColorAt (point) {
	var context = this.tempPixelCtx;
	context.save();
	context.setTransform(1, 0, 0, 1, 0, 0);
	context.clearRect(0, 0, 1, 1);
	context.restore();

	for (var k = 0; k < this.layerOrder.length; k++) {
		var layerId = this.layerOrder[k];
		if (this.hiddenLayers[layerId]) continue;
		var state = this.layerStates[layerId];
		if (!state) continue;
		context.drawImage(state.background.canvas, point[0], point[1], 1, 1, 0, 0, 1, 1);
		context.drawImage(state.public.canvas, point[0], point[1], 1, 1, 0, 0, 1, 1);
		context.drawImage(state.local.canvas, point[0], point[1], 1, 1, 0, 0, 1, 1);
	}

	var pixel = context.getImageData(0, 0, 1, 1).data;

	return tinycolor(this.rgbToHex(pixel[0], pixel[1], pixel[2])).setAlpha(pixel[3] / 255);
};

Paint.prototype.scaledCoords = function scaledCoords (point, event) {
	var newPoint = [point[0], point[1]];
	var target = event.target || document.elementFromPoint(point[0], point[1]);

	if (this.rotation !== 0 || this.scale[0] !== 1 || this.scale[1] !== 1) {
		newPoint[0] -= target.offsetWidth / 2;
		newPoint[1] -= target.offsetHeight / 2;

		newPoint[0] *= this.scale[0];
		newPoint[1] *= this.scale[1];

		var oldX = newPoint[0];
		var cos = Math.cos(-this.rotation * Math.PI / 180);
		var sin = Math.sin(-this.rotation * Math.PI / 180);
		newPoint[0] = newPoint[0] * cos - newPoint[1] * sin;
		newPoint[1] =        oldX * sin + newPoint[1] * cos;

		newPoint[0] += target.offsetWidth / 2;
		newPoint[1] += target.offsetHeight / 2;
	}

	return newPoint;
};

Paint.prototype.rgbToHex = function rgbToHex (r, g, b) {
	var hex = ((r << 16) | (g << 8) | b).toString(16);
	return "#" + ("000000" + hex).slice(-6);
};

Paint.prototype.tempPixelCtx = document.createElement("canvas").getContext("2d");

Paint.prototype.getCurveWorldPoint = function getCurveWorldPoint (scaledCoords) {
	return [
		Math.round((this.local.leftTopX + (scaledCoords[0] / this.local.zoom)) * this.PATH_PRECISION) / this.PATH_PRECISION,
		Math.round((this.local.leftTopY + (scaledCoords[1] / this.local.zoom)) * this.PATH_PRECISION) / this.PATH_PRECISION
	];
};

// Samples a smooth Catmull-Rom spline through the anchor points into plain path points.
Paint.prototype.sampleCurveThroughPoints = function sampleCurveThroughPoints (points) {
	if (!points || points.length < 2) return points ? points.slice() : [];

	var sampled = [];
	var precision = this.PATH_PRECISION;

	function addSample (x, y) {
		var roundedX = Math.round(x * precision) / precision;
		var roundedY = Math.round(y * precision) / precision;
		var last = sampled[sampled.length - 1];
		if (last && Math.abs(last[0] - roundedX) < 0.0001 && Math.abs(last[1] - roundedY) < 0.0001) return;
		sampled.push([roundedX, roundedY]);
	}

	var stepSize = Math.max(2, 12 / Math.max(0.1, this.local.zoom));

	for (var i = 0; i < points.length - 1; i++) {
		var p0 = i === 0 ? points[0] : points[i - 1];
		var p1 = points[i];
		var p2 = points[i + 1];
		var p3 = i + 2 < points.length ? points[i + 2] : points[points.length - 1];
		var dx = p2[0] - p1[0];
		var dy = p2[1] - p1[1];
		var distance = Math.sqrt(dx * dx + dy * dy);
		var steps = Math.max(4, Math.min(48, Math.ceil(distance / stepSize) + 2));

		for (var step = 0; step < steps; step++) {
			var t = step / steps;
			var t2 = t * t;
			var t3 = t2 * t;
			var x = 0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3);
			var y = 0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3);
			addSample(x, y);
		}
	}

	addSample(points[points.length - 1][0], points[points.length - 1][1]);
	return sampled;
};

Paint.prototype.getCurvePreviewColor = function getCurvePreviewColor () {
	var color = this.current_color;
	if (color && color.type === "gradient") return color[0] ? color[0].color.toRgbString() : "#000000";
	return color && typeof color.toRgbString === "function" ? color.toRgbString() : "#000000";
};

Paint.prototype.drawCurvePreview = function drawCurvePreview (cursorPoint) {
	var ctx = this.effectsCanvasCtx;
	ctx.clearRect(0, 0, this.effectsCanvas.width, this.effectsCanvas.height);
	if (!this.curvePoints || !this.curvePoints.length) return;

	var previewPoints = this.curvePoints.slice();
	if (cursorPoint) previewPoints.push(cursorPoint);

	if (previewPoints.length >= 2) {
		var sampled = this.sampleCurveThroughPoints(previewPoints);
		ctx.save();
		ctx.beginPath();
		for (var k = 0; k < sampled.length; k++) {
			var x = (sampled[k][0] - this.local.leftTopX) * this.local.zoom;
			var y = (sampled[k][1] - this.local.leftTopY) * this.local.zoom;
			if (k === 0) ctx.moveTo(x, y);
			else ctx.lineTo(x, y);
		}
		ctx.strokeStyle = this.getCurvePreviewColor();
		ctx.lineWidth = this.current_size * this.local.zoom;
		ctx.lineJoin = "round";
		if (this.captype == "square") {
			ctx.lineCap = "square";
		} else if (this.captype == "butt") {
			ctx.lineCap = "butt";
		} else {
			ctx.lineCap = "round";
		}
		ctx.stroke();
		ctx.restore();
	}

	var markerRadius = Math.max(3, Math.min(6, (this.current_size * this.local.zoom) / 2 + 2));
	ctx.save();
	for (var pk = 0; pk < this.curvePoints.length; pk++) {
		var markerX = (this.curvePoints[pk][0] - this.local.leftTopX) * this.local.zoom;
		var markerY = (this.curvePoints[pk][1] - this.local.leftTopY) * this.local.zoom;
		ctx.beginPath();
		ctx.arc(markerX, markerY, markerRadius, 0, 2 * Math.PI, false);
		ctx.fillStyle = "#ffffff";
		ctx.fill();
		ctx.lineWidth = 2;
		ctx.strokeStyle = "rgba(0, 0, 0, 0.65)";
		ctx.stroke();
	}
	ctx.restore();
};

Paint.prototype.cancelCurveTool = function cancelCurveTool () {
	delete this.curvePoints;
	delete this.curveTouchTime;
	delete this.curveTouchScreen;
	if (this.effectsCanvasCtx) {
		this.effectsCanvasCtx.clearRect(0, 0, this.effectsCanvas.width, this.effectsCanvas.height);
	}
};

Paint.prototype.removeLastCurvePoint = function removeLastCurvePoint () {
	if (!this.curvePoints || !this.curvePoints.length) return;
	this.curvePoints.pop();
	if (!this.curvePoints.length) this.cancelCurveTool();
	else this.drawCurvePreview(null);
};

Paint.prototype.finishCurveTool = function finishCurveTool () {
	if (!this.curvePoints || this.curvePoints.length < 2) {
		this.cancelCurveTool();
		return false;
	}
	if (!this.isActiveLayerVisible()) {
		this.cancelCurveTool();
		return false;
	}

	var sampled = this.sampleCurveThroughPoints(this.curvePoints);
	delete this.curvePoints;
	delete this.curveTouchTime;
	delete this.curveTouchScreen;
	this.effectsCanvasCtx.clearRect(0, 0, this.effectsCanvas.width, this.effectsCanvas.height);

	if (!sampled.length) return false;

	this.addUserPath(this.captype, false);
	for (var k = 0; k < sampled.length; k++) {
		this.addUserPathPoint(sampled[k]);
	}
	this.endUserPath();
	return true;
};

// Soft, deterministic dab used by the blend (smudge) tool
Paint.prototype.drawBlendDab = function drawBlendDab (context, x, y, radius, color, alpha) {
	var rgb = tinycolor(color).toRgb();
	alpha = Number(alpha);
	if (!isFinite(alpha)) alpha = 1;
	alpha = Math.max(0, Math.min(1, alpha));

	var layers = [
		[1, 0.12],
		[0.68, 0.22],
		[0.4, 0.36]
	];
	for (var k = 0; k < layers.length; k++) {
		context.beginPath();
		context.arc(x, y, radius * layers[k][0], 0, 2 * Math.PI, false);
		context.fillStyle = "rgba(" + rgb.r + "," + rgb.g + "," + rgb.b + "," + (alpha * layers[k][1]) + ")";
		context.fill();
	}
};

Paint.prototype.addBlendDab = function addBlendDab (state, targetPoint, scaledPoint, radius) {
	if (!state || state.dabs.length >= (this.BLEND_MAX_DABS || 500)) return;

	var sampled = this.getColorAt(targetPoint);
	var alpha = sampled.getAlpha();
	var hex = sampled.toHexString();
	if (isFinite(alpha) && alpha >= 0.05) {
		state.lastColor = hex;
		state.lastAlpha = alpha;
	} else if (state.lastColor) {
		// Keep smearing the last sampled color across transparent areas.
		hex = state.lastColor;
		alpha = state.lastAlpha;
	} else {
		var fallback = this.current_color;
		if (fallback && fallback.type === "gradient") fallback = fallback[0] ? fallback[0].color : null;
		if (!fallback || typeof fallback.toHexString !== "function") fallback = tinycolor("#000000");
		hex = fallback.toHexString();
		alpha = typeof fallback.getAlpha === "function" ? fallback.getAlpha() : 1;
		state.lastColor = hex;
		state.lastAlpha = alpha;
	}

	var worldX = this.local.leftTopX + scaledPoint[0] / this.local.zoom;
	var worldY = this.local.leftTopY + scaledPoint[1] / this.local.zoom;
	state.dabs.push([worldX, worldY, radius, hex, alpha]);
	this.drawBlendDab(this.effectsCanvasCtx, targetPoint[0], targetPoint[1], radius * this.local.zoom, hex, alpha);
};

Paint.prototype.spawnSprayDab = function spawnSprayDab (state) {
	if (!state || state.dabs.length >= (this.SPRAY_MAX_DABS || 800)) return false;

	var angle = Math.random() * Math.PI * 2;
	var distance = Math.sqrt(Math.random()) * state.size * 2;
	var dotRadius = Math.max(1, state.size * 0.25);
	var worldX = state.worldX + Math.cos(angle) * distance;
	var worldY = state.worldY + Math.sin(angle) * distance;

	state.dabs.push([worldX, worldY, dotRadius]);

	var screenX = (worldX - this.local.leftTopX) * this.local.zoom;
	var screenY = (worldY - this.local.leftTopY) * this.local.zoom;
	this.drawSprayPreview(screenX, screenY, dotRadius * this.local.zoom, state.color);
	return true;
};

Paint.prototype.spawnSprayBurst = function spawnSprayBurst (state, count) {
	if (!state || this.sprayState !== state) return;
	for (var k = 0; k < count; k++) {
		if (!this.spawnSprayDab(state)) break;
	}
};

Paint.prototype.drawSprayPreview = function drawSprayPreview (x, y, radius, color) {
	var context = this.effectsCanvasCtx;
	context.save();
	context.fillStyle = color && typeof color.toRgbString === "function" ? color.toRgbString() : tinycolor(color || "#000000").toRgbString();
	context.beginPath();
	context.arc(x, y, radius, 0, 2 * Math.PI, false);
	context.fill();
	context.restore();
};

// Tools, called on events
Paint.prototype.tools = {
	blend: function blend (paint, event) {
		if (event == "remove") {
			delete paint.blendState;
			paint.effectsCanvasCtx.clearRect(0, 0, paint.effectsCanvas.width, paint.effectsCanvas.height);
			paint.effectsCanvas.style.cursor = "";
			return;
		}
		if (event == "setup") {
			paint.effectsCanvas.style.cursor = "crosshair";
			return;
		}
		if (!event || typeof event !== "object") return;

		var targetCoords = paint.getCoords(event);
		var scaledCoords = paint.scaledCoords(targetCoords, event);
		var state = paint.blendState;

		if ((event.type == "mousedown" || event.type == "touchstart") && !state) {
			if (event.type == "mousedown" && event.button !== 0) return;
			var radius = Math.max(1, paint.current_size / 2);
			state = {
				dabs: [],
				size: paint.current_size,
				radius: radius,
				lastTarget: [targetCoords[0], targetCoords[1]],
				lastScaled: [scaledCoords[0], scaledCoords[1]]
			};
			paint.blendState = state;
			paint.addBlendDab(state, targetCoords, scaledCoords, radius);
			return;
		}

		if (!state) return;

		if (event.type == "mousemove" || event.type == "touchmove") {
			var dx = targetCoords[0] - state.lastTarget[0];
			var dy = targetCoords[1] - state.lastTarget[1];
			var distance = Math.sqrt(dx * dx + dy * dy);
			var step = Math.max(1, state.radius * paint.local.zoom * 0.35);
			if (distance >= step) {
				var steps = Math.min(Math.ceil(distance / step), 60);
				for (var k = 1; k <= steps; k++) {
					var t = k / steps;
					var targetPoint = [
						state.lastTarget[0] + dx * t,
						state.lastTarget[1] + dy * t
					];
					var scaledPoint = [
						state.lastScaled[0] + (scaledCoords[0] - state.lastScaled[0]) * t,
						state.lastScaled[1] + (scaledCoords[1] - state.lastScaled[1]) * t
					];
					paint.addBlendDab(state, targetPoint, scaledPoint, state.radius);
				}
				state.lastTarget = [targetCoords[0], targetCoords[1]];
				state.lastScaled = [scaledCoords[0], scaledCoords[1]];
			}
			return;
		}

		if (event.type == "mouseup" || event.type == "touchend" || event.type == "mouseleave") {
			paint.effectsCanvasCtx.clearRect(0, 0, paint.effectsCanvas.width, paint.effectsCanvas.height);
			delete paint.blendState;
			if (state.dabs.length) {
				paint.addUserDrawing({
					type: "blend",
					x: Math.round(state.dabs[0][0]),
					y: Math.round(state.dabs[0][1]),
					size: state.size,
					dabs: state.dabs
				});
			}
		}
	},
	spray: function spray (paint, event) {
		if (event == "remove") {
			if (paint.sprayState) {
				clearInterval(paint.sprayState.timer);
				delete paint.sprayState;
			}
			paint.effectsCanvasCtx.clearRect(0, 0, paint.effectsCanvas.width, paint.effectsCanvas.height);
			paint.effectsCanvas.style.cursor = "";
			return;
		}
		if (event == "setup") {
			paint.effectsCanvas.style.cursor = "crosshair";
			return;
		}
		if (!event || typeof event !== "object") return;

		var targetCoords = paint.getCoords(event);
		var scaledCoords = paint.scaledCoords(targetCoords, event);
		var state = paint.sprayState;

		if ((event.type == "mousedown" || event.type == "touchstart") && !state) {
			if (event.type == "mousedown" && event.button !== 0) return;
			// tinycolor uses ARGB hex8 (alpha first); it round-trips alpha correctly in this codebase
			var color = paint.current_color && typeof paint.current_color.toHex8String === "function" ? tinycolor(paint.current_color.toHex8String()) : tinycolor(paint.current_color || "#000000");
			state = {
				dabs: [],
				size: paint.current_size,
				color: color,
				worldX: paint.local.leftTopX + scaledCoords[0] / paint.local.zoom,
				worldY: paint.local.leftTopY + scaledCoords[1] / paint.local.zoom
			};
			paint.sprayState = state;
			state.timer = setInterval(function () {
				paint.spawnSprayBurst(state, 2);
			}, paint.SPRAY_INTERVAL || 30);
			paint.spawnSprayBurst(state, 3);
			return;
		}

		if (!state) return;

		if (event.type == "mousemove" || event.type == "touchmove") {
			state.worldX = paint.local.leftTopX + scaledCoords[0] / paint.local.zoom;
			state.worldY = paint.local.leftTopY + scaledCoords[1] / paint.local.zoom;
			paint.spawnSprayBurst(state, 2);
			return;
		}

		if (event.type == "mouseup" || event.type == "touchend" || event.type == "mouseleave") {
			clearInterval(state.timer);
			paint.effectsCanvasCtx.clearRect(0, 0, paint.effectsCanvas.width, paint.effectsCanvas.height);
			delete paint.sprayState;
			if (state.dabs.length) {
				paint.addUserDrawing({
					type: "spray",
					x: Math.round(state.dabs[0][0]),
					y: Math.round(state.dabs[0][1]),
					size: state.size,
					color: state.color,
					dabs: state.dabs
				});
			}
		}
	},
	stamp_ok: function stampOk (paint, event) {
		paint.placeStamp(event, "ok");
	},
	stamp_up: function stampUp (paint, event) {
		paint.placeStamp(event, "up");
	},
	stamp_down: function stampDown (paint, event) {
		paint.placeStamp(event, "down");
	},
	stamp_smile: function stampSmile (paint, event) {
		paint.placeStamp(event, "smile");
	},
	zoom: function zoom (paint, event) {
		if (event == "remove") {
			delete paint.lastZoomPoint;
			delete paint.lastZoomPointDelta;
			delete paint.lastZoomStart;
			delete paint.lastZoomDragged;
			paint.effectsCanvas.style.cursor = "";

			if (typeof paint.effectsCanvasCtx.setLineDash == "function")
				paint.effectsCanvasCtx.setLineDash([]);

			return;
		}

		if (event && event.type == "mouseleave") {
			delete paint.lastZoomPoint;
			delete paint.lastZoomPointDelta;
			delete paint.lastZoomStart;
			delete paint.lastZoomDragged;
			paint.effectsCanvasCtx.clearRect(0, 0, paint.effectsCanvas.width, paint.effectsCanvas.height);
			return;
		}

		paint.effectsCanvas.style.cursor = "zoom-in";

		// Get the coordinates relative to the canvas
		var targetCoords = paint.getCoords(event);
		var scaledCoords = paint.scaledCoords(targetCoords, event);
		
		if ((event.type == "mousedown" || event.type == "touchstart") && !paint.lastZoomPoint) {
			paint.lastTargetZoomPoint = targetCoords;
			paint.lastZoomPoint = scaledCoords;
			paint.lastZoomPointDelta = scaledCoords;
			paint.lastZoomStart = {
				x: targetCoords[0],
				y: targetCoords[1],
				scaledX: scaledCoords[0],
				scaledY: scaledCoords[1],
				zoomOut: event.button === 2 || !!event.altKey
			};
			paint.lastZoomDragged = false;
		}

		if ((event.type == "mouseup" || event.type == "touchend") && paint.lastZoomPoint) {
			// A press without dragging zooms in on the clicked point.
			// Right click or alt+click zooms out.
			if (paint.lastZoomStart && !paint.lastZoomDragged) {
				var clickFactor = paint.ZOOM_STEP || 1.2;
				var clickZoom = paint.lastZoomStart.zoomOut ? (1 / clickFactor) : clickFactor;
				paint.zoomToPoint(paint.public.zoom * clickZoom, paint.lastZoomStart.scaledX, paint.lastZoomStart.scaledY);
			}
			delete paint.lastZoomPoint;
			delete paint.lastZoomPointDelta;
			delete paint.lastZoomStart;
			delete paint.lastZoomDragged;
		}

		if ((event.type == "mousemove" || event.type == "touchmove") && paint.lastZoomPoint) {
			if (!paint.lastZoomDragged && paint.lastZoomStart) {
				var moveX = targetCoords[0] - paint.lastZoomStart.x;
				var moveY = targetCoords[1] - paint.lastZoomStart.y;
				if (Math.sqrt(moveX * moveX + moveY * moveY) < 4) return;
				paint.lastZoomDragged = true;
			}

			paint.effectsCanvasCtx.clearRect(0, 0, paint.effectsCanvas.width, paint.effectsCanvas.height);
			
			var x1 = scaledCoords[0];
			var y1 = scaledCoords[1];
			var x2 = paint.lastZoomPoint[0];
			var y2 = paint.lastZoomPoint[1];
			
			var x3 = paint.lastZoomPointDelta[0];
			var y3 = paint.lastZoomPointDelta[1];

			var minX = Math.min(x1, x2);
			var minY = Math.min(y1, y2);

			var width = x1 - x2;
			var height = Math.abs(y1 - y2);
			
			delta = targetCoords[0] - paint.lastTargetZoomPoint[0]; 
			zoomFactor = 1.1;
			if(delta < 0) { // zoom out
				paint.zoomToPoint(paint.public.zoom * ( 1 / zoomFactor ), x2, y2);
				
			} else if (delta > 0) {//zoom in
				paint.zoomToPoint(paint.public.zoom * ( zoomFactor ), x2, y2);
			}

			paint.lastZoomPointDelta = scaledCoords;
			paint.lastTargetZoomPoint = targetCoords; 
		}	
	},
	select: function select (paint, event) {
		if (event == "remove") {
			delete paint.lastSelectPoint;
			paint.effectsCanvas.style.cursor = "";

			if (typeof paint.effectsCanvasCtx.setLineDash == "function")
				paint.effectsCanvasCtx.setLineDash([]);

			return;
		}

		paint.effectsCanvas.style.cursor = "cell";

		// Get the coordinates relative to the canvas
		var targetCoords = paint.getCoords(event);
		var scaledCoords = paint.scaledCoords(targetCoords, event);

		if ((event.type == "mousedown" || event.type == "touchstart") && !paint.lastSelectPoint) {
			paint.lastSelectPoint = scaledCoords;
		}

		if (event.type == "mouseup" || event.type == "touchend") {
			if (!paint.lastSelectPoint) return;
			// If mouseup is on the same point as mousedown we switch behaviour by making
			// a box between two clicks instead of dragging the box around
			if (paint.lastSelectPoint[0] == scaledCoords[0] && paint.lastSelectPoint[1] == scaledCoords[1]) {
				return;
			}

			var x1 = Math.round(paint.local.leftTopX + (paint.lastSelectPoint[0] / paint.local.zoom));
			var y1 = Math.round(paint.local.leftTopY + (paint.lastSelectPoint[1] / paint.local.zoom));

			var x2 = Math.round(paint.local.leftTopX + (scaledCoords[0] / paint.local.zoom));
			var y2 = Math.round(paint.local.leftTopY + (scaledCoords[1] / paint.local.zoom));

			paint.dispatchEvent({
				type: "select",
				from: [x1, y1],
				to: [x2, y2]
			});

			delete paint.lastSelectPoint;
			paint.effectsCanvasCtx.clearRect(0, 0, paint.effectsCanvas.width, paint.effectsCanvas.height);
		}

		if ((event.type == "mousemove" || event.type == "touchmove") && paint.lastSelectPoint) {
			paint.effectsCanvasCtx.clearRect(0, 0, paint.effectsCanvas.width, paint.effectsCanvas.height);

			var x1 = scaledCoords[0];
			var y1 = scaledCoords[1];
			var x2 = paint.lastSelectPoint[0];
			var y2 = paint.lastSelectPoint[1];

			var minX = Math.min(x1, x2);
			var minY = Math.min(y1, y2);

			var width = Math.abs(x1 - x2);
			var height = Math.abs(y1 - y2);

			var context = paint.effectsCanvasCtx;
			context.beginPath();

			if (typeof context.setLineDash == "function")
				context.setLineDash([4]);

			context.rect(minX, minY, width, height);
			context.lineWidth = 2;
			context.strokeStyle = "darkgray";
			context.stroke();
		}	
	},
	grab: function grab (paint, event) {
		// Tool canceled or deselected
		if (event == "remove" || event.type == "mouseup" || event.type == "touchend" || event.type === 'mouseleave') {
			delete paint.lastGrabCoords;
			paint.effectsCanvas.style.cursor = "";
			return;
		}

		// Get the coordinates relative to the canvas
		var targetCoords = paint.getCoords(event);
		var scaledCoords = paint.scaledCoords(targetCoords, event);

		// First time we grab?
		if (!paint.lastGrabCoords) {
			// If this is just a mousemove we are just moving
			// our mouse without holding the button down
			if (event.type == "mousedown" || event.type == "touchstart") {
				paint.lastGrabCoords = scaledCoords;
				paint.effectsCanvas.style.cursor = "move";
			}
		}

		if ((event.type == "mousemove" || event.type == "touchmove") && paint.lastGrabCoords) {
			// How much should the drawings be moved
			var relativeMotionX = paint.lastGrabCoords[0] - scaledCoords[0],
			    relativeMotionY = paint.lastGrabCoords[1] - scaledCoords[1];

			paint.goto(paint.local.leftTopX + (relativeMotionX / paint.local.zoom), paint.local.leftTopY + (relativeMotionY / paint.local.zoom));

			// Update last grab position
			paint.lastGrabCoords = scaledCoords;
		}		
	},
	line: function line (paint, event) {
		if (event == "remove") {
			delete paint.lastLinePoint;
			paint.effectsCanvas.style.cursor = "";
			return;
		}

		// Get the coordinates relative to the canvas
		var targetCoords = paint.getCoords(event);
		var scaledCoords = paint.scaledCoords(targetCoords, event);

		if ((event.type == "mousedown" || event.type == "touchstart") && !paint.lastLinePoint) {
			paint.lastLinePoint = scaledCoords;
		}

		if (event.type == "mouseup" || event.type == "touchend") {
			// If mouseup is on the same point as mousedown we switch behaviour by making
			// a line between two clicks instead of dragging
			if (paint.lastLinePoint[0] == scaledCoords[0] && paint.lastLinePoint[1] == scaledCoords[1]) {
				return;
			}

			paint.addUserDrawing({
				type: "line",
				x: Math.round((paint.local.leftTopX + (paint.lastLinePoint[0] / paint.local.zoom)) * paint.PATH_PRECISION)/ paint.PATH_PRECISION,
				y: Math.round((paint.local.leftTopY + (paint.lastLinePoint[1] / paint.local.zoom)) * paint.PATH_PRECISION) / paint.PATH_PRECISION,
				x1: Math.round((paint.local.leftTopX + (scaledCoords[0] / paint.local.zoom)) * paint.PATH_PRECISION) / paint.PATH_PRECISION,
				y1: Math.round((paint.local.leftTopY + (scaledCoords[1] / paint.local.zoom)) * paint.PATH_PRECISION) / paint.PATH_PRECISION,
				size: paint.current_size,
				color: paint.current_color,
				captype: paint.captype
			});

			delete paint.lastLinePoint;
			paint.effectsCanvasCtx.clearRect(0, 0, paint.effectsCanvas.width, paint.effectsCanvas.height);
		}

		if ((event.type == "mousemove" || event.type == "touchmove") && paint.lastLinePoint) {
			paint.effectsCanvasCtx.clearRect(0, 0, paint.effectsCanvas.width, paint.effectsCanvas.height);

			// TODO refactor this to use drawFunctions
			var context = paint.effectsCanvasCtx;
			context.beginPath();
			context.moveTo(paint.lastLinePoint[0], paint.lastLinePoint[1]);
			context.lineTo(scaledCoords[0], scaledCoords[1]);			
			context.strokeStyle = paint.current_color.toRgbString();
			context.lineWidth = paint.current_size * paint.local.zoom ;
			if (paint.captype == "square") {
				context.lineCap = "square";
			} else if (paint.captype == "butt") {
				context.lineCap = "butt";
			} else {
				context.lineCap = "round";
			}
			context.stroke();
		}
	},
	curve: function curve (paint, event) {
		if (event == "remove") {
			paint.cancelCurveTool();
			paint.effectsCanvas.style.cursor = "";
			return;
		}
		if (event == "setup") {
			paint.effectsCanvas.style.cursor = "crosshair";
			return;
		}
		if (!event || typeof event !== "object") return;

		var targetCoords = paint.getCoords(event);
		var scaledCoords = paint.scaledCoords(targetCoords, event);
		var worldPoint = paint.getCurveWorldPoint(scaledCoords);

		if (event.type === "mousedown" || event.type === "touchstart") {
			if (event.type === "mousedown" && event.button === 2) {
				if (paint.curvePoints && paint.curvePoints.length >= 2) paint.finishCurveTool();
				else paint.cancelCurveTool();
				return;
			}
			if (event.type === "mousedown" && event.button !== 0) return;

			if (!paint.curvePoints) paint.curvePoints = [];

			if (event.type === "touchstart") {
				var now = Date.now();
				if (paint.curvePoints.length && paint.curveTouchTime && now - paint.curveTouchTime < 400 && paint.curveTouchScreen) {
					var tdx = scaledCoords[0] - paint.curveTouchScreen[0];
					var tdy = scaledCoords[1] - paint.curveTouchScreen[1];
					if (tdx * tdx + tdy * tdy < 20 * 20) {
						if (paint.curvePoints.length >= 2) paint.finishCurveTool();
						else paint.cancelCurveTool();
						return;
					}
				}
				paint.curveTouchTime = now;
				paint.curveTouchScreen = [scaledCoords[0], scaledCoords[1]];
			}

			var last = paint.curvePoints[paint.curvePoints.length - 1];
			if (last) {
				var ldx = (last[0] - worldPoint[0]) * paint.local.zoom;
				var ldy = (last[1] - worldPoint[1]) * paint.local.zoom;
				if (ldx * ldx + ldy * ldy < 3 * 3) {
					paint.drawCurvePreview(null);
					return;
				}
			}

			paint.curvePoints.push(worldPoint);
			paint.drawCurvePreview(null);
			return;
		}

		if (event.type === "mousemove" || event.type === "touchmove") {
			if (!paint.curvePoints || !paint.curvePoints.length) return;
			paint.drawCurvePreview(worldPoint);
		}
	},
	brush: function brush (paint, event, type) {
		var isEraser = type === "eraser";
		var isPressure = type === "pressure";
		if (event == "remove") {
			delete paint.lastMovePoint;
			delete paint.lockcolor;
			delete paint.brushing;
			return;
		}
		if (event == "setup") return;

		paint.lastMovePoint = paint.lastMovePoint || [0, 0];

		// Get the coordinates relative to the canvas
		var targetCoords = paint.getCoords(event);
		var scaledCoords = paint.scaledCoords(targetCoords, event);
		var pressure = isPressure ? paint.getEventPressure(event) : 1;

		if (event.type == "mousedown" || event.type == "touchstart") {
			paint.brushing = true;
            paint.addUserPath(paint.captype, isEraser);
			paint.addUserPathPoint(paint.createPathPoint(scaledCoords, pressure, isPressure));

			// Clear the previous mouse dot
			paint.effectsCanvasCtx.clearRect(paint.lastMovePoint[0] - paint.current_size * paint.local.zoom * 2, paint.lastMovePoint[1] - paint.current_size * paint.local.zoom * 2, paint.current_size * paint.local.zoom * 4, paint.current_size * paint.local.zoom * 4);

		}

		if (event.type == "mouseup" || event.type == "touchend" || event.type == "mouseleave") {
			paint.endUserPath();
			paint.brushing = false;
		}

		if (event.type == "mousemove" || event.type == "touchmove") {
			// If we are brushing we don't need to draw a preview
			if (!this.brushing) {
				// Clear the previous mouse dot
				paint.effectsCanvasCtx.clearRect(paint.lastMovePoint[0] - paint.current_size * paint.local.zoom * 2, paint.lastMovePoint[1] - paint.current_size * paint.local.zoom * 2, paint.current_size * paint.local.zoom * 4, paint.current_size * paint.local.zoom * 4);

				// Draw the current mouse position
				var context = paint.effectsCanvasCtx;
				context.beginPath();
				context.arc(scaledCoords[0], scaledCoords[1], (paint.current_size * paint.local.zoom) / 2, 0, 2 * Math.PI, true);

				if (isEraser) {
					context.save();
					context.strokeStyle = "rgba(0, 0, 0, 0.75)";
					context.lineWidth = 3;
					context.stroke();
					context.strokeStyle = "rgba(255, 255, 255, 0.95)";
					context.lineWidth = 1.5;
					context.stroke();
					context.restore();
				} else {
					if (paint.current_color.type == "gradient") {
						if (!paint.current_color[0]) {
							context.fillStyle = "black";
						} else {
							context.fillStyle = paint.current_color[0].color.toRgbString();	
						}
					} else {
						context.fillStyle = paint.current_color.toRgbString();
					}

					context.fill();
				}
				
				// Save the last move point for efficient clearing
				paint.lastMovePoint[0] = scaledCoords[0];
				paint.lastMovePoint[1] = scaledCoords[1];
			}


			// If the last brush point is set we are currently drawing
			if (paint.brushing) {
				paint.addUserPathPoint(paint.createPathPoint(scaledCoords, pressure, isPressure));
			}
		}
	},
	pressure: function pressure (paint, event) {
		this.brush(paint, event, "pressure");
	},
	eraser: function eraser (paint, event) {
		this.brush(paint, event, "eraser");
	},
	fill: function fill (paint, event) {
		if (event === "remove") {
			paint.effectsCanvas.style.cursor = "";
			return;
		}
		if (event === "setup") {
			paint.effectsCanvas.style.cursor = "crosshair";
			return;
		}
		if (!event || typeof event !== "object") return;
		if (event.type !== "mousedown" && event.type !== "touchstart") return;
		if (paint.rightClick || (event.type === "mousedown" && event.button !== 0)) return;

		var targetCoords = paint.getCoords(event);
		var scaledCoords = paint.scaledCoords(targetCoords, event);
		var layerState = paint.getActiveLayerState();
		if (!layerState) return;

		var worldX = Math.floor(layerState.background.leftTopX + scaledCoords[0] / layerState.background.zoom);
		var worldY = Math.floor(layerState.background.leftTopY + scaledCoords[1] / layerState.background.zoom);
		var fill = paint.computeFill(layerState, worldX, worldY);
		if (fill.error) {
			paint.dispatchEvent({ type: "fillerror", message: fill.error });
			return;
		}
		if (!fill.rects || !fill.rects.length) return;

		var color = paint.getFillColor();
		if (paint.getFillColorKey(color) === fill.targetColor) return;

		var drawing = {
			type: "fill",
			color: color,
			rects: fill.rects,
			pixelCount: fill.pixelCount,
			behind: !!fill.behind,
			x: fill.minX,
			y: fill.minY,
			x1: fill.maxX,
			y1: fill.maxY,
			size: 0,
			layer: layerState.id
		};

		if (fill.truncated || fill.pixelCount >= paint.FILL_WARNING_THRESHOLD) {
			paint.dispatchEvent({
				type: "fillwarning",
				drawing: drawing,
				pixelCount: fill.pixelCount,
				inkUsage: fill.pixelCount,
				truncated: !!fill.truncated,
				limit: paint.FILL_MAX_PIXELS,
				confirm: paint.applyFillDrawing.bind(paint, drawing, layerState)
			});
		} else {
			paint.applyFillDrawing(drawing, layerState);
		}
	},
	picker: function picker (paint, event) {
		if (event == "remove") {
			delete paint.picking;
			paint.effectsCanvas.style.cursor = "";
			return;
		}
		// Get the coordinates relative to the canvas
		var targetCoords = paint.getCoords(event);

		if ((event.type == "mousedown" || event.type == "touchstart") && !paint.picking && !paint.rightClick) {
			paint.picking = true;
			paint.setColor(paint.getColorAt(targetCoords).setAlpha(paint.current_color.getAlpha()));
			paint.effectsCanvas.style.cursor = "crosshair";
		}

		if (event.type == "mouseup" || event.type == "touchend") {
			delete paint.picking;
			paint.effectsCanvas.style.cursor = "";
			this.change_size(paint,"remove");
		}

		if (event.type == "mousemove" || event.type == "touchmove") {
			if (paint.picking)
				paint.setColor(paint.getColorAt(targetCoords).setAlpha(paint.current_color.getAlpha()));
		}
	},
	block: function block (paint, event) {
		this.brush(paint, event, "block");
	},
	text: function text (paint, event) {
		if (event == "remove") {
			// Remove lastmove data
			delete paint.lastMovePoint;
			delete paint.lastToolText;
			paint.effectsCanvasCtx.clearRect(0, 0, paint.effectsCanvas.width, paint.effectsCanvas.height);

			// Remove the text tool from dom and paint object
			paint.textToolInput && paint.container.removeChild(paint.textToolInput);
			delete paint.textToolInput;
			return;
		}

		var targetCoords = null;
		var scaledCoords = null;
		if (event && typeof event === "object") {
			// Get the coordinates relative to the canvas
			targetCoords = paint.getCoords(event);
			scaledCoords = paint.scaledCoords(targetCoords, event);
		}

		// Create an input for the text if one doesn't exist
		if (!paint.textToolInput) {
			paint.textToolInput = document.createElement("input");

			paint.textToolInput.className = "paint-texttool";
			paint.textToolInput.placeholder = "Type some text";
			
			paint.container.appendChild(paint.textToolInput);
			paint.textToolInput.addEventListener("input", function () {
				this.exectool("redraw");
			}.bind(paint));
		}

		paint.textToolInput.focus();

		if ((event.type == "mousedown" || event.type == "touchstart") && scaledCoords) {
			paint.lastMovePoint = scaledCoords;
			paint.drawTextPreview(paint.textToolInput.value, scaledCoords[0], scaledCoords[1]);
		}

		if ((event.type == "mouseup" || event.type == "touchend") && scaledCoords && paint.textToolInput.value) {
			paint.lastMovePoint = scaledCoords;
			paint.addUserDrawing({
				type: "text",
				text: paint.textToolInput.value.slice(0, 256) || "",
				x: Math.round(paint.local.leftTopX + (scaledCoords[0] / paint.local.zoom)),
				y: Math.round(paint.local.leftTopY + (scaledCoords[1] / paint.local.zoom)),
				size: paint.current_size,
				color: paint.current_color,
				rotation: paint.textRotation || 0
			});
			paint.textToolInput.value = "";
			paint.lastToolText = "";
			paint.effectsCanvasCtx.clearRect(0, 0, paint.effectsCanvas.width, paint.effectsCanvas.height);
		}

		if ((event.type == "mousemove" || event.type == "touchmove") && scaledCoords) {
			paint.lastMovePoint = scaledCoords;
			paint.lastToolText = paint.textToolInput.value.slice(0, 256);
			paint.drawTextPreview(paint.lastToolText, scaledCoords[0], scaledCoords[1]);
		}

		if (event == "redraw") {
			if (paint.lastMovePoint) {
				paint.lastToolText = paint.textToolInput.value.slice(0, 256);
				paint.drawTextPreview(paint.lastToolText, paint.lastMovePoint[0], paint.lastMovePoint[1]);
			}
		}
	},
	change_size: function change_size (paint, event) {
		if (event == "remove") {
			delete paint.lastChangeSizePoint;
			delete paint.lastChangeSizePointAlt;
			return;
		}
		
		// Get the coordinates relative to the canvas
		var targetCoords = paint.getCoords(event);
		var scaledCoords = paint.scaledCoords(targetCoords, event);
		
		if ((event.type == "mousedown" || event.type == "touchstart") && !paint.lastChangeSizePoint && !paint.leftClick) {
			paint.lastTargetZoomPoint = targetCoords;
			paint.lastChangeSizePoint = scaledCoords;
			paint.lastChangeSizePointAlt = scaledCoords;
		}
		
		if ((event.type == "mousemove" || event.type == "touchmove") && paint.lastChangeSizePoint) {
			var x1 = scaledCoords[0];
			var y1 = scaledCoords[1];

			var x3 = paint.lastChangeSizePointAlt[0];
			var y3 = paint.lastChangeSizePointAlt[1];
			
			var delta = targetCoords[0] - paint.lastTargetZoomPoint[0];
			var change = 1;
			
			if (delta < 0) { // mouse move left
				paint.current_size -= change;
			} else if (delta > 0) {
				paint.current_size += change;
			}
			paint.changeToolSize(paint.current_size, true);
			paint.lastChangeSizePointAlt = scaledCoords;
			paint.lastTargetZoomPoint = targetCoords;
			
			// Clear the previous mouse dot
			paint.effectsCanvasCtx.clearRect(0, 0, paint.effectsCanvas.width, paint.effectsCanvas.height);
            
			// Draw the current mouse position
			var context = paint.effectsCanvasCtx;
			context.beginPath();
			context.arc(paint.lastChangeSizePoint[0], paint.lastChangeSizePoint[1], (paint.current_size * paint.local.zoom) / 2, 0, 2 * Math.PI, true);
            
			if (paint.current_color.type == "gradient") {
				if (!paint.current_color[0]) {
					context.fillStyle = "black";
				} else {
					context.fillStyle = paint.current_color[0].color.toRgbString();	
				}
			} else {
				context.fillStyle = paint.current_color.toRgbString();
			}
            
			context.fill();
		}
	},
	change_rotation: function change_rotation (paint, event) {
		if (event == "remove") {
			delete paint.lastChangeRotationPoint;
			delete paint.RotationPointOnRight;
			return;
		}
		
		// Get the coordinates relative to the canvas
		var targetCoords = paint.getCoords(event);
		var scaledCoords = paint.scaledCoords(targetCoords, event);
		
		if ((event.type == "mousedown" || event.type == "touchstart") && !paint.lastChangeRotationPoint && paint.leftClick) {
			paint.lastChangeRotationPoint = targetCoords;
		}
		
		if ((event.type == "mousedown" || event.type == "touchstart")){
			if(targetCoords[0] > paint.canvasArray[0].width / 2)
				paint.RotationPointOnRight = true;
			else 
				paint.RotationPointOnRight = false;
			var x1 = targetCoords[0];
			var y1 = targetCoords[1];
			var p1 = {
				x: x1,
				y: y1
			};

			var p2 = {
				x: paint.canvasArray[0].width / 2,
				y: paint.canvasArray[0].height / 2
			};
			
			if(paint.RotationPointOnRight){
				p3 = p1;
				p1 = p2;
				p2 = p3;
			}
			paint.anglething =  Math.atan2(p2.y - p1.y, p2.x - p1.x) * 180 / Math.PI;
			paint.anglething -= paint.rotation;
		}
		
		if ((event.type == "mousemove" || event.type == "touchmove") && paint.lastChangeRotationPoint) {
			var x1 = targetCoords[0];
			var y1 = targetCoords[1];

			var x3 = paint.lastChangeRotationPoint[0];
			var y3 = paint.lastChangeRotationPoint[1];
			
			var p1 = {
				x: x1,
				y: y1
			};

			var p2 = {
				x: paint.canvasArray[0].width / 2,
				y: paint.canvasArray[0].height / 2
			};
			
			if(paint.RotationPointOnRight){
				p3 = p1;
				p1 = p2;
				p2 = p3;
			}

			var angleDeg = Math.atan2(p2.y - p1.y, p2.x - p1.x) * 180 / Math.PI;
			angleDeg = angleDeg - paint.anglething;
			
			paint.setRotation(angleDeg * paint.scale[0] * paint.scale[1]);

			paint.lastChangeRotationPoint = targetCoords;
		}
	}
};

// Drawfunctions
// this = current paint

Paint.prototype.drawFunctions = {
	brush: function (context, drawing, tiledCanvas) {
		context.beginPath();
		context.arc(drawing.x, drawing.y, drawing.size, 0, 2 * Math.PI, true);
		context.fillStyle = drawing.color.toRgbString();
		context.fill();

		if (tiledCanvas) {
			tiledCanvas.drawingRegion(drawing.x, drawing.y, drawing.x, drawing.y, drawing.size);
			tiledCanvas.executeNoRedraw();
		}
	},
	block: function (context, drawing, tiledCanvas) {
		context.fillStyle = drawing.color.toRgbString();
		context.fillRect(drawing.x, drawing.y, drawing.size, drawing.size);

		if (tiledCanvas) {
			tiledCanvas.drawingRegion(drawing.x, drawing.y, drawing.x, drawing.y, drawing.size);
			tiledCanvas.executeNoRedraw();
		}
	},
	line: function (context, drawing, tiledCanvas) {
		context.beginPath();

		context.moveTo(drawing.x, drawing.y + this.FIX_CANVAS_PIXEL_SIZE);
		context.lineTo(drawing.x1, drawing.y1 + this.FIX_CANVAS_PIXEL_SIZE);
		
		context.strokeStyle = drawing.color.toRgbString();
		context.lineWidth = drawing.size;

		if (drawing.captype == "square") {
			context.lineCap = "square";
		} else if (drawing.captype == "butt") {
			context.lineCap = "butt";
		} else {
			context.lineCap = "round";
		}

		context.stroke();
		
		if (tiledCanvas) {
			tiledCanvas.drawingRegion(drawing.x, drawing.y, drawing.x1, drawing.y1, drawing.size);
			tiledCanvas.executeNoRedraw();
		}
	},
	path: function (context, drawing, tiledCanvas) {
		this.drawPath(drawing, context, tiledCanvas);
	},
	text: function (context, drawing, tiledCanvas) {
		var rotation = typeof drawing.rotation === "number" && isFinite(drawing.rotation) ? drawing.rotation : 0;
		var color = drawing.color && typeof drawing.color.toRgbString === "function" ? drawing.color.toRgbString() : tinycolor(drawing.color || "#000000").toRgbString();

		context.save();
		context.font = drawing.size + "px Verdana, Geneva, sans-serif";
		context.fillStyle = color;
		if (rotation) {
			context.translate(drawing.x, drawing.y);
			context.rotate(rotation * Math.PI / 180);
			context.fillText(drawing.text, 0, 0);
		} else {
			context.fillText(drawing.text, drawing.x, drawing.y);
		}
		context.restore();

		if (tiledCanvas) {
			// Context can't be used because it's a tiledCanvas context
			// and that doesnt have a meastureText function that actually returns
			// valid data, so we need to create a hidden context
			var hiddenContext = document.createElement("canvas").getContext("2d");
			hiddenContext.font = drawing.size + "px Verdana, Geneva, sans-serif";
			var textWidth = hiddenContext.measureText(drawing.text).width;

			if (rotation) {
				var angle = rotation * Math.PI / 180;
				var cos = Math.cos(angle);
				var sin = Math.sin(angle);
				var corners = [
					[0, -drawing.size],
					[textWidth, -drawing.size],
					[textWidth, drawing.size * 0.4],
					[0, drawing.size * 0.4]
				];
				var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
				for (var k = 0; k < corners.length; k++) {
					var cornerX = drawing.x + corners[k][0] * cos - corners[k][1] * sin;
					var cornerY = drawing.y + corners[k][0] * sin + corners[k][1] * cos;
					minX = Math.min(minX, cornerX);
					minY = Math.min(minY, cornerY);
					maxX = Math.max(maxX, cornerX);
					maxY = Math.max(maxY, cornerY);
				}
				tiledCanvas.drawingRegion(minX, minY, maxX, maxY, drawing.size);
			} else {
				tiledCanvas.drawingRegion(drawing.x, drawing.y - drawing.size, drawing.x + textWidth, drawing.y, drawing.size);
			}
			tiledCanvas.executeNoRedraw();
		}
	},
	fill: function (context, drawing, tiledCanvas) {
		if (!drawing || !Array.isArray(drawing.rects) || !drawing.rects.length) return;

		var color = drawing.color && typeof drawing.color.toRgbString === "function" ? drawing.color : tinycolor(drawing.color);
		var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
		var drew = false;

		context.save();
		if (drawing.behind) context.globalCompositeOperation = "destination-over";
		context.fillStyle = color.toRgbString();
		for (var k = 0; k < drawing.rects.length; k++) {
			var rect = drawing.rects[k];
			if (!Array.isArray(rect) || rect.length < 4) continue;
			var x = rect[0], y = rect[1], width = rect[2], height = rect[3];
			if (typeof x !== "number" || typeof y !== "number" || typeof width !== "number" || typeof height !== "number") continue;
			if (width <= 0 || height <= 0) continue;
			context.fillRect(x, y, width, height);
			minX = Math.min(minX, x);
			minY = Math.min(minY, y);
			maxX = Math.max(maxX, x + width - 1);
			maxY = Math.max(maxY, y + height - 1);
			drew = true;
		}
		context.restore();

		if (drew && tiledCanvas) {
			tiledCanvas.drawingRegion(minX, minY, maxX, maxY, 0);
			tiledCanvas.executeNoRedraw();
		}
	},
	move: function (context, drawing, tiledCanvas) {
		this.drawMoveDrawing(context, drawing, tiledCanvas);
	},
	image: function (context, drawing, tiledCanvas) {
		this.drawImageDrawing(context, drawing, tiledCanvas);
	},
	blend: function (context, drawing, tiledCanvas) {
		if (!drawing || !Array.isArray(drawing.dabs) || !drawing.dabs.length) return;

		var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
		var drew = false;
		for (var k = 0; k < drawing.dabs.length; k++) {
			var dab = drawing.dabs[k];
			if (!Array.isArray(dab) || dab.length < 4) continue;
			var x = Number(dab[0]), y = Number(dab[1]), radius = Number(dab[2]);
			if (!isFinite(x) || !isFinite(y) || !isFinite(radius) || radius <= 0) continue;
			var alpha = dab.length > 4 ? Number(dab[4]) : 1;
			this.drawBlendDab(context, x, y, radius, dab[3], alpha);
			minX = Math.min(minX, x - radius);
			minY = Math.min(minY, y - radius);
			maxX = Math.max(maxX, x + radius);
			maxY = Math.max(maxY, y + radius);
			drew = true;
		}

		if (drew && tiledCanvas) {
			tiledCanvas.drawingRegion(minX, minY, maxX, maxY, 0);
			tiledCanvas.executeNoRedraw();
		}
	},
	spray: function (context, drawing, tiledCanvas) {
		if (!drawing || !Array.isArray(drawing.dabs) || !drawing.dabs.length) return;

		var color = drawing.color && typeof drawing.color.toRgbString === "function" ? drawing.color : tinycolor(drawing.color || "#000000");
		var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
		var drew = false;

		context.save();
		context.fillStyle = color.toRgbString();
		for (var k = 0; k < drawing.dabs.length; k++) {
			var dab = drawing.dabs[k];
			if (!Array.isArray(dab) || dab.length < 3) continue;
			var x = Number(dab[0]), y = Number(dab[1]), radius = Number(dab[2]);
			if (!isFinite(x) || !isFinite(y) || !isFinite(radius) || radius <= 0) continue;
			context.beginPath();
			context.arc(x, y, radius, 0, 2 * Math.PI, false);
			context.fill();
			minX = Math.min(minX, x - radius);
			minY = Math.min(minY, y - radius);
			maxX = Math.max(maxX, x + radius);
			maxY = Math.max(maxY, y + radius);
			drew = true;
		}
		context.restore();

		if (drew && tiledCanvas) {
			tiledCanvas.drawingRegion(minX, minY, maxX, maxY, 0);
			tiledCanvas.executeNoRedraw();
		}
	},
	stamp: function (context, drawing, tiledCanvas) {
		var glyph = this.stampGlyphs[drawing.stamp];
		if (!glyph) return;

		var fontSize = Math.max(8, Number(drawing.size) * 4 || 20);
		var color = drawing.color && typeof drawing.color.toRgbString === "function" ? drawing.color.toRgbString() : (drawing.color || "#000000");

		context.save();
		context.font = fontSize + 'px "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif';
		context.textAlign = "center";
		context.textBaseline = "middle";
		context.fillStyle = color;
		context.fillText(glyph, drawing.x, drawing.y);
		context.restore();

		if (tiledCanvas) {
			var radius = fontSize * 0.6;
			tiledCanvas.drawingRegion(drawing.x - radius, drawing.y - radius, drawing.x + radius, drawing.y + radius, 0);
			tiledCanvas.executeNoRedraw();
		}
	}
};

Paint.prototype.utils = {
	copy: function (object) {
		// Returns a deep copy of the object, preserving arrays and functions
		if (Array.isArray(object)) {
			var copiedArray = [];
			for (var i = 0; i < object.length; i++) {
				copiedArray[i] = (object[i] !== null && typeof object[i] == "object") ? this.copy(object[i]) : object[i];
			}
			return copiedArray;
		}
		if (object === null || typeof object != "object") return object;
		var copied_object = {};
		for (var key in object) {
			if (object[key] !== null && typeof object[key] == "object") {
				copied_object[key] = this.copy(object[key]);
			} else {
				copied_object[key] = object[key];
			}
		}
		return copied_object;
	},
	merge: function (targetobject, object) {
		// All undefined keys from targetobject will be filled
		// by those of object (goes deep)
		if (targetobject === null || typeof targetobject != "object") {
			targetobject = {};
		}

		for (var key in object) {
			if (Array.isArray(object[key])) {
				if (!Array.isArray(targetobject[key])) targetobject[key] = object[key].slice();
			} else if (object[key] !== null && typeof object[key] == "object") {
				targetobject[key] = this.merge(targetobject[key], object[key]);
			} else if (typeof targetobject[key] == "undefined") {
				targetobject[key] = object[key];
			}
		}

		return targetobject;
	},
	sqDistance: function sqDistance (point1, point2) {
		var xDist = point1[0] - point2[0];
		var yDist = point1[1] - point2[1];
		return xDist * xDist + yDist * yDist;
	}
};

/**
 * Event dispatcher
 * License mit
 * https://github.com/mrdoob/eventdispatcher.js
 * @author mrdoob / http://mrdoob.com/
 */

var EventDispatcher = function () {}

EventDispatcher.prototype = {

	constructor: EventDispatcher,

	apply: function ( object ) {

		object.addEventListener = EventDispatcher.prototype.addEventListener;
		object.hasEventListener = EventDispatcher.prototype.hasEventListener;
		object.removeEventListener = EventDispatcher.prototype.removeEventListener;
		object.dispatchEvent = EventDispatcher.prototype.dispatchEvent;

	},

	addEventListener: function ( type, listener ) {

		if ( this._listeners === undefined ) this._listeners = {};

		var listeners = this._listeners;

		if ( listeners[ type ] === undefined ) {

			listeners[ type ] = [];

		}

		if ( listeners[ type ].indexOf( listener ) === - 1 ) {

			listeners[ type ].push( listener );

		}

	},

	hasEventListener: function ( type, listener ) {

		if ( this._listeners === undefined ) return false;

		var listeners = this._listeners;

		if ( listeners[ type ] !== undefined && listeners[ type ].indexOf( listener ) !== - 1 ) {

			return true;

		}

		return false;

	},

	removeEventListener: function ( type, listener ) {

		if ( this._listeners === undefined ) return;

		var listeners = this._listeners;
		var listenerArray = listeners[ type ];

		if ( listenerArray !== undefined ) {

			var index = listenerArray.indexOf( listener );

			if ( index !== - 1 ) {

				listenerArray.splice( index, 1 );

			}

		}

	},

	dispatchEvent: function ( event ) {
			
		if ( this._listeners === undefined ) return;

		var listeners = this._listeners;
		var listenerArray = listeners[ event.type ];

		if ( listenerArray !== undefined ) {

			event.target = this;

			var array = [];
			var length = listenerArray.length;

			for ( var i = 0; i < length; i ++ ) {

				array[ i ] = listenerArray[ i ];

			}

			for ( var i = 0; i < length; i ++ ) {

				array[ i ].call( this, event );

			}

		}

	}

};

EventDispatcher.prototype.apply(Paint.prototype);
