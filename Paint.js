function Paint (container, settings) {
	this.eventHandlers = {};
	this.settings = this.utils.merge(this.utils.copy(settings), this.defaultSettings);

	this.container = container;
	this.container.classList.add("paint-container");
	this.boundingBoxList = [];

	this.scale = [1, 1]; // Used for horizontal and vertical mirror
	this.rotation = 0; // Rotation in degrees
	this.textRotation = this.normalizeTextRotation(this.settings.textRotation);
	this.textFontFamily = this.normalizeTextFontFamily(this.settings.textFontFamily);
	this.textBold = !!this.settings.textBold;
	this.textItalic = !!this.settings.textItalic;
	this.textLineHeight = this.normalizeTextLineHeight(this.settings.textLineHeight);
	this.textAlign = this.normalizeTextAlign(this.settings.textAlign);
	this.textValign = this.normalizeTextValign(this.settings.textValign);
	this.textEffect = this.normalizeTextEffect(this.settings.textEffect);
	this.shapeKind = this.normalizeShapeKind(this.settings.shapeKind);
	this.shapeMode = this.normalizeShapeMode(this.settings.shapeMode);
	this.gradientKind = this.normalizeGradientKind(this.settings.gradientKind);
	this.gradientStyle = this.normalizeGradientStyle(this.settings.gradientStyle);
	this.fillTolerance = this.normalizeFillTolerance(this.settings.fillTolerance);
	this.fillContiguous = this.settings.fillContiguous !== false;
	this.symmetryMode = this.normalizeSymmetryMode(this.settings.symmetryMode);
	this.symmetryFolds = this.normalizeSymmetryFolds(this.settings.symmetryFolds);
	this.symmetryCenter = this.normalizeSymmetryCenter(this.settings.symmetryCenter);
	
	this.frames = []; // The frames that will be displayed
	// Contains objects of the form: {leftTop: [0,0], width: 500, height: 100, shift: 200, opacity: 0.4}

	this.layerStates = {}; // layer id -> { id, name, background, public, local, canvases }
	this.layerOrder = []; // layer ids from bottom to top
	this.activeLayerId = 0;
	this.hiddenLayers = {}; // layer id -> true when hidden for this user
	this.loadingImage = null;
	this.chunkLoadingPaused = false;
	this.overviewLevel = 0;
	this.stampImages = this.createStampImages();
	this.requestUserChunk = null;
	this.initialLayerDefinitions = [
		{ id: 0, name: "Layer 1" },
		{ id: 1, name: "Layer 2" },
		{ id: 2, name: "Layer 3" }
	];

	this.addCanvas(container);
	this.symmetryCanvas = this.createCanvas("symmetry");
	this.symmetryCanvas.style.pointerEvents = "none";
	container.appendChild(this.symmetryCanvas);
	this.symmetryContext = this.symmetryCanvas.getContext("2d");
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
	this.syncTextFormatControls();
	this.syncShapeControls();
	this.syncGradientFillControls();
	this.syncSymmetryControls();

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
	this.eraserPreviews = [];
	this.patchImages = {};
	this.movePlacement = null;
	this.imagePlacement = null;
	this.selection = null;
	this.selectionCreate = null;
	this.selectionTransform = null;
	this.selectionWindowHandlers = null;
	this._lastSelectionEventHandled = null;
	this.shapeState = null;
	this.shapePoints = null;
	this.shapeTouchTime = null;
	this.shapeTouchScreen = null;
	this.gradientState = null;
	this.touchGesture = null;
	this.suppressTouchUntilAllUp = false;

	// Drawings that have not yet finalized
	// The server still has to write them to image
	// They could still be undone
	this.publicdrawings = [];
	this.publicDrawingsByLayer = {};
	this.publicBackgroundOpsByLayer = {};
	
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
	window.addEventListener('wheel', this.wheel.bind(this), { passive: false });

	//addEventListener didn't work
	window.onmouseout = function detectAltTab() {
		this.altPressed = false;
	}.bind(this);
	
	//introJs().setOptions({ 'tooltipPosition': 'auto', 'showProgress': true }).start();
}

Paint.prototype.MAX_RANDOM_COORDS = 1048576;
Paint.prototype.FIX_CANVAS_PIXEL_SIZE = 0;
Paint.prototype.PATH_PRECISION = 1000;
Paint.prototype.MIN_ZOOM = 0.001;
Paint.prototype.MAX_ZOOM = 10;
Paint.prototype.DEEP_ZOOM_THRESHOLD = 0.1;
Paint.prototype.MIN_DRAW_ZOOM = 0.1;
Paint.prototype.MAX_VISIBLE_CHUNKS_TO_LOAD = 1200;
Paint.prototype.OVERVIEW_BASE_ZOOM = 0.25;
Paint.prototype.MAX_OVERVIEW_LEVEL = 8;
Paint.prototype.MIN_PATH_WIDTH = 1.001;
Paint.prototype.FILL_MAX_PIXELS = 500000;
Paint.prototype.FILL_WARNING_THRESHOLD = 50000;
Paint.prototype.FILL_MAX_RECTS = 20000;
Paint.prototype.MOVE_MAX_PIXELS = 500000;
Paint.prototype.MOVE_MAX_IMAGE_CHARS = 4000000;
Paint.prototype.IMAGE_IMPORT_MAX_PIXELS = 500000;
Paint.prototype.IMAGE_IMPORT_MAX_IMAGE_CHARS = 4000000;
Paint.prototype.IMAGE_IMPORT_INITIAL_SIZE = 256;
Paint.prototype.MAX_SHAPE_POINTS = 2000;
Paint.prototype.MAX_SHAPE_PIXELS = 4000000;
Paint.prototype.MAX_GRADIENT_PIXELS = 4000000;
Paint.prototype.MAX_GRADIENT_STOPS = 8;
Paint.prototype.FILL_TOLERANCE_MAX = 100;

Paint.prototype.defaultSettings = {
	maxSize: 100,
	maxLineLength: 200,
	brushSizeInput: "slider",
	textRotation: 0,
	textFontFamily: "sans-serif",
	textBold: false,
	textItalic: false,
	textLineHeight: 1.2,
	textAlign: "left",
	textValign: "baseline",
	textEffect: "none",
	shapeKind: "rectangle",
	shapeMode: "both",
	gradientKind: "linear",
	gradientStyle: "fade-out",
	fillTolerance: 0,
	fillContiguous: true,
	symmetryMode: "off",
	symmetryFolds: 6,
	symmetryCenter: null,
	showGrid: false,
	gridSize: 50,
	gridColor: "rgba(0, 0, 0, 0.25)",
	gridLineWidth: 1,
	hiddenControls: [],
	customControls: [],
	storageKeys: {
		shortcuts: "paintjs-keybindings",
		palette: "paintjs-palette",
		colorModel: "paintjs-color-model"
	}
};

Paint.prototype.defaultShortcuts = [
	{ id: "brush", label: "Brush tool", key: 66 },
	{ id: "eraser", label: "Eraser tool", key: 69 },
	{ id: "fill", label: "Fill tool", key: 70 },
	{ id: "blend", label: "Blend tool", key: 68 },
	{ id: "spray", label: "Spray tool", key: 83 },
	{ id: "grab", label: "Grab tool", key: 71 },
	{ id: "line", label: "Line tool", key: 76 },
	{ id: "shape", label: "Shape tool", key: 81 },
	{ id: "curve", label: "Curve tool", key: 85 },
	{ id: "picker", label: "Picker tool", key: 80 },
	{ id: "text", label: "Text tool", key: 84 },
	{ id: "zoom", label: "Zoom tool", key: 90 },
	{ id: "toggleColor", label: "Toggle color selector", key: 67 },
	{ id: "horizontalMirror", label: "Toggle horizontal mirror", key: 77 },
	{ id: "verticalMirror", label: "Toggle vertical mirror", key: 75 },
	{ id: "toggleAdvancedOptions", label: "Toggle advanced options", key: 65 }
];

Paint.prototype.getStorageKey = function getStorageKey (name) {
	var keys = this.settings && this.settings.storageKeys;
	if (keys && typeof keys[name] !== "undefined") return keys[name];
	return this.defaultSettings.storageKeys[name];
};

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
	var storageKey = this.getStorageKey("shortcuts");
	try {
		if (storageKey) {
			var raw = localStorage.getItem(storageKey);
			if (raw) stored = JSON.parse(raw);
		}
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
	var storageKey = this.getStorageKey("shortcuts");
	if (!storageKey) return;
	try {
		localStorage.setItem(storageKey, JSON.stringify(this.shortcuts));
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
	var storageKey = this.getStorageKey("shortcuts");
	if (!storageKey) return;
	try {
		localStorage.removeItem(storageKey);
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

Paint.prototype.TEXT_FONT_STACKS = {
	"sans-serif": "Verdana, Geneva, sans-serif",
	"serif": "serif",
	"monospace": "monospace"
};

Paint.prototype.normalizeTextRotation = function normalizeTextRotation (value) {
	value = Number(value);
	if (!isFinite(value)) return 0;
	value = value % 360;
	if (value > 180) value -= 360;
	if (value <= -180) value += 360;
	return value;
};

Paint.prototype.normalizeTextFontFamily = function normalizeTextFontFamily (value) {
	if (typeof value === "string") {
		value = value.toLowerCase();
		if (Object.prototype.hasOwnProperty.call(this.TEXT_FONT_STACKS, value)) return value;
	}
	return "sans-serif";
};

Paint.prototype.getTextFontStack = function getTextFontStack (fontFamily) {
	var normalized = this.normalizeTextFontFamily(fontFamily);
	return this.TEXT_FONT_STACKS[normalized];
};

Paint.prototype.buildTextFont = function buildTextFont (size, fontFamily, bold, italic) {
	var font = "";
	if (italic) font += "italic ";
	if (bold) font += "bold ";
	return font + size + "px " + this.getTextFontStack(fontFamily);
};

Paint.prototype.syncTextRotationControl = function syncTextRotationControl () {
	var control = this.controls && this.controls.byName && this.controls.byName["text-rotation"];
	if (!control) return;
	if (control.input) control.input.value = this.textRotation;
	if (control.integerOutput) control.integerOutput.textContent = Math.round(this.textRotation) + "°";
};

Paint.prototype.normalizeTextLineHeight = function normalizeTextLineHeight (value) {
	var valueNumber = Number(value);
	if (!isFinite(valueNumber)) valueNumber = 1.2;
	if (valueNumber > 10) valueNumber = valueNumber / 100;
	if (valueNumber < 0.5) valueNumber = 0.5;
	if (valueNumber > 3) valueNumber = 3;
	return valueNumber;
};

Paint.prototype.normalizeTextAlign = function normalizeTextAlign (value) {
	return value === "center" || value === "right" ? value : "left";
};

Paint.prototype.normalizeTextValign = function normalizeTextValign (value) {
	if (value === "top" || value === "middle" || value === "bottom") return value;
	return "baseline";
};

Paint.prototype.normalizeTextEffect = function normalizeTextEffect (value) {
	if (value === "outline" || value === "background") return value;
	return "none";
};

Paint.prototype.normalizeTextContent = function normalizeTextContent (text) {
	if (typeof text !== "string") return "";
	text = text.replace(/\r\n?/g, "\n");
	var lines = text.split("\n").slice(0, 32);
	text = lines.join("\n");
	return text.slice(0, 2048);
};

Paint.prototype.syncTextFormatControls = function syncTextFormatControls () {
	var controls = this.controls && this.controls.byName;
	if (!controls) return;
	var fontControl = controls["text-font"];
	if (fontControl && fontControl.input) fontControl.input.value = this.textFontFamily;
	var boldControl = controls["text-bold"];
	if (boldControl && typeof boldControl.setValue === "function") boldControl.setValue(this.textBold);
	var italicControl = controls["text-italic"];
	if (italicControl && typeof italicControl.setValue === "function") italicControl.setValue(this.textItalic);
	var heightControl = controls["text-line-height"];
	if (heightControl && heightControl.input) heightControl.input.value = Math.round(this.textLineHeight * 100);
	if (heightControl && heightControl.integerOutput) heightControl.integerOutput.textContent = Math.round(this.textLineHeight * 100) + "%";
	var alignControl = controls["text-align"];
	if (alignControl && alignControl.input) alignControl.input.value = this.textAlign;
	var valignControl = controls["text-valign"];
	if (valignControl && valignControl.input) valignControl.input.value = this.textValign;
	var effectControl = controls["text-effect"];
	if (effectControl && effectControl.input) effectControl.input.value = this.textEffect;
};

Paint.prototype.getTextRenderLayout = function getTextRenderLayout (measureContext, drawing, scale) {
	scale = scale || 1;
	var fontSize = Math.max(1, Number(drawing.size) * scale);
	var lineHeightFactor = this.normalizeTextLineHeight(drawing.lineHeight);
	var lineHeightPx = fontSize * lineHeightFactor;
	var font = this.buildTextFont(fontSize, drawing.fontFamily, drawing.bold, drawing.italic);
	measureContext.font = font;
	var text = this.normalizeTextContent(drawing.text);
	var lines = text.split("\n");
	if (!lines.length) lines = [""];
	var widths = [];
	var maxWidth = 0;
	for (var k = 0; k < lines.length; k++) {
		var width = measureContext.measureText(lines[k]).width;
		widths.push(width);
		if (width > maxWidth) maxWidth = width;
	}
	var align = this.normalizeTextAlign(drawing.align);
	var valign = this.normalizeTextValign(drawing.valign);
	var baselines = [];
	var localMinY, localMaxY, textBaseline;
	if (valign === "baseline") {
		textBaseline = "alphabetic";
		for (var b = 0; b < lines.length; b++) baselines.push(b * lineHeightPx);
		localMinY = -fontSize;
		localMaxY = (lines.length - 1) * lineHeightPx + fontSize * 0.4;
	} else {
		textBaseline = "middle";
		var totalHeight = lines.length * lineHeightPx;
		var top = valign === "top" ? 0 : (valign === "middle" ? -totalHeight / 2 : -totalHeight);
		for (var m = 0; m < lines.length; m++) baselines.push(top + lineHeightPx * (m + 0.5));
		localMinY = top;
		localMaxY = top + totalHeight;
	}
	var minX = align === "left" ? 0 : (align === "center" ? -maxWidth / 2 : -maxWidth);
	var maxX = align === "left" ? maxWidth : (align === "center" ? maxWidth / 2 : 0);
	return {
		font: font,
		fontSize: fontSize,
		lineHeightPx: lineHeightPx,
		textBaseline: textBaseline,
		lines: lines,
		widths: widths,
		baselines: baselines,
		textAlign: align,
		localMinX: minX,
		localMinY: localMinY,
		localMaxX: maxX,
		localMaxY: localMaxY
	};
};

Paint.prototype.getTextWorldBounds = function getTextWorldBounds (drawing) {
	var measureCanvas = document.createElement("canvas");
	var measureCtx = measureCanvas.getContext("2d");
	var layout = this.getTextRenderLayout(measureCtx, drawing, 1);
	var rotation = this.normalizeTextRotation(drawing.rotation);
	var corners = [
		[layout.localMinX, layout.localMinY],
		[layout.localMaxX, layout.localMinY],
		[layout.localMaxX, layout.localMaxY],
		[layout.localMinX, layout.localMaxY]
	];
	var angle = rotation * Math.PI / 180;
	var cos = Math.cos(angle), sin = Math.sin(angle);
	var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
	for (var k = 0; k < corners.length; k++) {
		var cx = drawing.x + corners[k][0] * cos - corners[k][1] * sin;
		var cy = drawing.y + corners[k][0] * sin + corners[k][1] * cos;
		minX = Math.min(minX, cx); minY = Math.min(minY, cy);
		maxX = Math.max(maxX, cx); maxY = Math.max(maxY, cy);
	}
	var pad = drawing.outlineColor ? Math.max(1, drawing.size * 0.15) : (drawing.backgroundColor ? 1 : 0);
	return { minX: minX - pad, minY: minY - pad, maxX: maxX + pad, maxY: maxY + pad };
};

Paint.prototype.drawTextOnContext = function drawTextOnContext (context, drawing, scale, offsetX, offsetY, layout) {
	scale = scale || 1;
	if (!layout) {
		var measureCanvas = document.createElement("canvas");
		layout = this.getTextRenderLayout(measureCanvas.getContext("2d"), drawing, scale);
	}
	var rotation = this.normalizeTextRotation(drawing.rotation);
	var color = drawing.color && typeof drawing.color.toRgbString === "function" ? drawing.color.toRgbString() : tinycolor(drawing.color || "#000000").toRgbString();
	context.save();
	context.translate(offsetX || 0, offsetY || 0);
	if (rotation) context.rotate(rotation * Math.PI / 180);
	context.font = layout.font;
	context.textAlign = layout.textAlign;
	context.textBaseline = layout.textBaseline;
	if (drawing.backgroundColor) {
		context.fillStyle = drawing.backgroundColor;
		var bgPad = layout.fontSize * 0.12;
		var boxHeight = layout.textBaseline === "middle" ? layout.lineHeightPx : layout.fontSize * 1.25;
		for (var b = 0; b < layout.lines.length; b++) {
			var lineWidth = layout.widths[b];
			var boxX = layout.textAlign === "left" ? 0 : (layout.textAlign === "center" ? -lineWidth / 2 : -lineWidth);
			var boxY = layout.textBaseline === "middle" ? layout.baselines[b] - boxHeight / 2 : layout.baselines[b] - layout.fontSize * 0.95;
			context.fillRect(boxX - bgPad, boxY, lineWidth + bgPad * 2, boxHeight);
		}
	}
	if (drawing.outlineColor) {
		context.strokeStyle = drawing.outlineColor;
		context.lineWidth = Math.max(1, layout.fontSize * 0.12);
		context.lineJoin = "round";
	}
	context.fillStyle = color;
	for (var k = 0; k < layout.lines.length; k++) {
		var line = layout.lines[k];
		if (drawing.outlineColor) context.strokeText(line, 0, layout.baselines[k]);
		context.fillText(line, 0, layout.baselines[k]);
	}
	context.restore();
};

Paint.prototype.normalizeShapeKind = function normalizeShapeKind (value) {
	if (value === "rectangle" || value === "ellipse" || value === "polygon") return value;
	return "rectangle";
};

Paint.prototype.normalizeShapeMode = function normalizeShapeMode (value) {
	if (value === "fill" || value === "stroke" || value === "both") return value;
	return "both";
};

Paint.prototype.syncShapeControls = function syncShapeControls () {
	var controls = this.controls && this.controls.byName;
	if (!controls) return;
	var kindControl = controls["shape-kind"];
	if (kindControl && kindControl.input) kindControl.input.value = this.shapeKind;
	var modeControl = controls["shape-mode"];
	if (modeControl && modeControl.input) modeControl.input.value = this.shapeMode;
};

Paint.prototype.setShapeKind = function setShapeKind (value) {
	this.shapeKind = this.normalizeShapeKind(value);
	this.settings.shapeKind = this.shapeKind;
	this.cancelShapeTool();
	this.syncShapeControls();
	this.dispatchEvent({
		type: "shapechange",
		shapeKind: this.shapeKind,
		shapeMode: this.shapeMode
	});
	return this.shapeKind;
};

Paint.prototype.setShapeMode = function setShapeMode (value) {
	this.shapeMode = this.normalizeShapeMode(value);
	this.settings.shapeMode = this.shapeMode;
	this.syncShapeControls();
	if (this.current_tool === "shape") this.drawShapePreview(this.shapePreviewCursor || null);
	this.dispatchEvent({
		type: "shapechange",
		shapeKind: this.shapeKind,
		shapeMode: this.shapeMode
	});
	return this.shapeMode;
};

Paint.prototype.normalizeGradientKind = function normalizeGradientKind (value) {
	return value === "radial" ? "radial" : "linear";
};

Paint.prototype.normalizeGradientStyle = function normalizeGradientStyle (value) {
	if (value === "fade-in" || value === "fade-in-out") return value;
	return "fade-out";
};

Paint.prototype.normalizeFillTolerance = function normalizeFillTolerance (value) {
	var tolerance = Number(value);
	if (!isFinite(tolerance)) return 0;
	if (tolerance < 0) tolerance = 0;
	if (tolerance > this.FILL_TOLERANCE_MAX) tolerance = this.FILL_TOLERANCE_MAX;
	return Math.round(tolerance);
};

Paint.prototype.syncGradientFillControls = function syncGradientFillControls () {
	var controls = this.controls && this.controls.byName;
	if (!controls) return;
	var gradientKindControl = controls["gradient-kind"];
	if (gradientKindControl && gradientKindControl.input) gradientKindControl.input.value = this.gradientKind;
	var gradientStyleControl = controls["gradient-style"];
	if (gradientStyleControl && gradientStyleControl.input) gradientStyleControl.input.value = this.gradientStyle;
	var toleranceControl = controls["fill-tolerance"];
	if (toleranceControl && toleranceControl.input) toleranceControl.input.value = this.fillTolerance;
	var contiguousControl = controls["fill-contiguous"];
	if (contiguousControl && contiguousControl.input) contiguousControl.input.value = this.fillContiguous ? "contiguous" : "all";
};

Paint.prototype.setGradientKind = function setGradientKind (value) {
	this.gradientKind = this.normalizeGradientKind(value);
	this.settings.gradientKind = this.gradientKind;
	this.cancelGradientTool();
	this.syncGradientFillControls();
	this.dispatchEvent({ type: "gradientchange", gradientKind: this.gradientKind });
	return this.gradientKind;
};

Paint.prototype.setGradientStyle = function setGradientStyle (value) {
	this.gradientStyle = this.normalizeGradientStyle(value);
	this.settings.gradientStyle = this.gradientStyle;
	this.cancelGradientTool();
	this.syncGradientFillControls();
	this.dispatchEvent({ type: "gradientchange", gradientStyle: this.gradientStyle });
	return this.gradientStyle;
};

Paint.prototype.setFillTolerance = function setFillTolerance (value) {
	this.fillTolerance = this.normalizeFillTolerance(value);
	this.settings.fillTolerance = this.fillTolerance;
	this.syncGradientFillControls();
	this.dispatchEvent({ type: "fillchange", tolerance: this.fillTolerance, contiguous: this.fillContiguous });
	return this.fillTolerance;
};

Paint.prototype.setFillContiguous = function setFillContiguous (value) {
	var contiguous = value === true || value === "contiguous" || value === "true" || value === 1 || value === "1";
	this.fillContiguous = contiguous;
	this.settings.fillContiguous = contiguous;
	this.syncGradientFillControls();
	this.dispatchEvent({ type: "fillchange", tolerance: this.fillTolerance, contiguous: this.fillContiguous });
	return this.fillContiguous;
};

Paint.prototype.normalizeSymmetryMode = function normalizeSymmetryMode (value) {
	if (value === "vertical" || value === "horizontal" || value === "quad" || value === "radial") return value;
	return "off";
};

Paint.prototype.normalizeSymmetryFolds = function normalizeSymmetryFolds (value) {
	var folds = parseInt(value, 10);
	if (!isFinite(folds)) folds = 6;
	if (folds < 2) folds = 2;
	if (folds > 12) folds = 12;
	return folds;
};

Paint.prototype.normalizeSymmetryCenter = function normalizeSymmetryCenter (value) {
	if (!Array.isArray(value) || value.length < 2) return null;
	var x = Number(value[0]), y = Number(value[1]);
	if (!isFinite(x) || !isFinite(y) || Math.abs(x) > 1000000000 || Math.abs(y) > 1000000000) return null;
	return [x, y];
};

Paint.prototype.syncSymmetryControls = function syncSymmetryControls () {
	var controls = this.controls && this.controls.byName;
	if (!controls) return;
	var modeControl = controls["symmetry-mode"];
	if (modeControl && modeControl.input) modeControl.input.value = this.symmetryMode;
	var foldsControl = controls["symmetry-folds"];
	if (foldsControl && foldsControl.input) foldsControl.input.value = this.symmetryFolds;
	if (foldsControl && foldsControl.integerOutput) {
		foldsControl.integerOutput.textContent = String(this.symmetryMode === "radial" ? this.symmetryFolds : 0);
	}
};

Paint.prototype.getSymmetryCenter = function getSymmetryCenter () {
	if (this.symmetryCenter) return [this.symmetryCenter[0], this.symmetryCenter[1]];
	var view = this.local;
	var canvas = this.effectsCanvas;
	var width = canvas && canvas.width ? canvas.width : 800;
	var height = canvas && canvas.height ? canvas.height : 600;
	return [
		view.leftTopX + (width / 2) / view.zoom,
		view.leftTopY + (height / 2) / view.zoom
	];
};

Paint.prototype.setSymmetryMode = function setSymmetryMode (mode) {
	this.symmetryMode = this.normalizeSymmetryMode(mode);
	this.settings.symmetryMode = this.symmetryMode;
	if (this.symmetryMode !== "off" && !this.symmetryCenter) this.symmetryCenter = this.getSymmetryCenter();
	this.syncSymmetryControls();
	this.redrawSymmetryGuides();
	this.dispatchEvent({ type: "symmetrychange", mode: this.symmetryMode, folds: this.symmetryFolds, center: this.getSymmetryCenter() });
	return this.symmetryMode;
};

Paint.prototype.setSymmetryFolds = function setSymmetryFolds (folds) {
	this.symmetryFolds = this.normalizeSymmetryFolds(folds);
	this.settings.symmetryFolds = this.symmetryFolds;
	this.syncSymmetryControls();
	this.redrawSymmetryGuides();
	this.dispatchEvent({ type: "symmetrychange", mode: this.symmetryMode, folds: this.symmetryFolds, center: this.getSymmetryCenter() });
	return this.symmetryFolds;
};

Paint.prototype.setSymmetryCenter = function setSymmetryCenter (x, y) {
	var center = this.normalizeSymmetryCenter([x, y]);
	if (!center) return false;
	this.symmetryCenter = center;
	this.settings.symmetryCenter = [center[0], center[1]];
	this.redrawSymmetryGuides();
	this.dispatchEvent({ type: "symmetrychange", mode: this.symmetryMode, folds: this.symmetryFolds, center: this.getSymmetryCenter() });
	return true;
};

Paint.prototype.recenterSymmetry = function recenterSymmetry () {
	var view = this.local;
	var canvas = this.effectsCanvas;
	var width = canvas && canvas.width ? canvas.width : 800;
	var height = canvas && canvas.height ? canvas.height : 600;
	return this.setSymmetryCenter(
		view.leftTopX + (width / 2) / view.zoom,
		view.leftTopY + (height / 2) / view.zoom
	);
};

Paint.prototype.getActiveSymmetry = function getActiveSymmetry () {
	if (this.symmetryMode === "off") return null;
	var center = this.getSymmetryCenter();
	return {
		mode: this.symmetryMode,
		folds: this.symmetryFolds,
		x: center[0],
		y: center[1]
	};
};

Paint.prototype.getSymmetryMatrices = function getSymmetryMatrices (symmetry) {
	if (!symmetry || typeof symmetry !== "object") return [[1, 0, 0, 1, 0, 0]];
	var mode = symmetry.mode;
	var cx = Number(symmetry.x);
	var cy = Number(symmetry.y);
	if (!isFinite(cx) || !isFinite(cy) || mode === "off") return [[1, 0, 0, 1, 0, 0]];
	if (mode === "vertical") return [[1, 0, 0, 1, 0, 0], [-1, 0, 0, 1, 2 * cx, 0]];
	if (mode === "horizontal") return [[1, 0, 0, 1, 0, 0], [1, 0, 0, -1, 0, 2 * cy]];
	if (mode === "quad") {
		return [
			[1, 0, 0, 1, 0, 0],
			[-1, 0, 0, 1, 2 * cx, 0],
			[1, 0, 0, -1, 0, 2 * cy],
			[-1, 0, 0, -1, 2 * cx, 2 * cy]
		];
	}
	if (mode === "radial") {
		var folds = this.normalizeSymmetryFolds(symmetry.folds);
		var matrices = [];
		for (var k = 0; k < folds; k++) {
			if (k === 0) { matrices.push([1, 0, 0, 1, 0, 0]); continue; }
			var angle = (Math.PI * 2 * k) / folds;
			var cos = Math.cos(angle), sin = Math.sin(angle);
			matrices.push([
				cos, sin, -sin, cos,
				cx - cos * cx + sin * cy,
				cy - sin * cx - cos * cy
			]);
		}
		return matrices;
	}
	return [[1, 0, 0, 1, 0, 0]];
};

Paint.prototype.transformSymmetryPoint = function transformSymmetryPoint (matrix, x, y) {
	return [
		matrix[0] * x + matrix[2] * y + matrix[4],
		matrix[1] * x + matrix[3] * y + matrix[5]
	];
};

Paint.prototype.getSymmetryDrawingCopies = function getSymmetryDrawingCopies (drawing) {
	if (!drawing || !drawing.symmetry) return [drawing];
	var matrices = this.getSymmetryMatrices(drawing.symmetry);
	if (!matrices || matrices.length <= 1) return [drawing];
	var copies = [];
	for (var k = 0; k < matrices.length; k++) {
		var m = matrices[k];
		var copy = {};
		for (var key in drawing) {
			if (Object.prototype.hasOwnProperty.call(drawing, key)) copy[key] = drawing[key];
		}
		copy.symmetry = null;
		if (k === 0) {
			copies.push(copy);
			continue;
		}
		if (drawing.type === "line") {
			var p1 = this.transformSymmetryPoint(m, drawing.x, drawing.y);
			var p2 = this.transformSymmetryPoint(m, drawing.x1, drawing.y1);
			copy.x = p1[0]; copy.y = p1[1]; copy.x1 = p2[0]; copy.y1 = p2[1];
		} else if (drawing.type === "shape" && Array.isArray(drawing.points)) {
			copy.points = drawing.points.map(function (point) {
				return this.transformSymmetryPoint(m, point[0], point[1]);
			}.bind(this));
		} else if (drawing.type === "gradient" && drawing.bounds) {
			var g1 = this.transformSymmetryPoint(m, drawing.x1, drawing.y1);
			var g2 = this.transformSymmetryPoint(m, drawing.x2, drawing.y2);
			copy.x1 = g1[0]; copy.y1 = g1[1]; copy.x2 = g2[0]; copy.y2 = g2[1];
			var c1 = this.transformSymmetryPoint(m, drawing.bounds.x, drawing.bounds.y);
			var c2 = this.transformSymmetryPoint(m, drawing.bounds.x + drawing.bounds.width, drawing.bounds.y + drawing.bounds.height);
			copy.bounds = {
				x: Math.min(c1[0], c2[0]),
				y: Math.min(c1[1], c2[1]),
				width: Math.abs(c2[0] - c1[0]),
				height: Math.abs(c2[1] - c1[1])
			};
		} else if (drawing.type === "text") {
			var tp = this.transformSymmetryPoint(m, drawing.x, drawing.y);
			copy.x = tp[0]; copy.y = tp[1];
		} else if (drawing.type === "path" && Array.isArray(drawing.points)) {
			copy.points = drawing.points.map(function (point) {
				var transformed = this.transformSymmetryPoint(m, point[0], point[1]);
				if (point.length > 2) transformed.push(point[2]);
				return transformed;
			}.bind(this));
		} else {
			continue;
		}
		copies.push(copy);
	}
	return copies;
};

Paint.prototype.redrawSymmetryGuides = function redrawSymmetryGuides () {
	if (!this.symmetryCanvas || !this.symmetryContext) return;
	var ctx = this.symmetryContext;
	ctx.clearRect(0, 0, this.symmetryCanvas.width, this.symmetryCanvas.height);
	if (this.symmetryMode === "off") return;
	var symmetry = this.getActiveSymmetry();
	if (!symmetry) return;
	var view = this.local;
	var sx = (symmetry.x - view.leftTopX) * view.zoom;
	var sy = (symmetry.y - view.leftTopY) * view.zoom;
	var width = this.symmetryCanvas.width;
	var height = this.symmetryCanvas.height;
	ctx.save();
	ctx.strokeStyle = "rgba(64, 156, 255, 0.75)";
	ctx.lineWidth = 1;
	ctx.setLineDash([6, 5]);
	if (this.symmetryMode === "vertical" || this.symmetryMode === "quad") {
		ctx.beginPath(); ctx.moveTo(sx, 0); ctx.lineTo(sx, height); ctx.stroke();
	}
	if (this.symmetryMode === "horizontal" || this.symmetryMode === "quad") {
		ctx.beginPath(); ctx.moveTo(0, sy); ctx.lineTo(width, sy); ctx.stroke();
	}
	if (this.symmetryMode === "radial") {
		var folds = this.normalizeSymmetryFolds(this.symmetryFolds);
		var length = Math.sqrt(width * width + height * height);
		for (var k = 0; k < folds; k++) {
			var angle = Math.PI * k / folds;
			var dx = Math.cos(angle) * length;
			var dy = Math.sin(angle) * length;
			ctx.beginPath(); ctx.moveTo(sx - dx, sy - dy); ctx.lineTo(sx + dx, sy + dy); ctx.stroke();
		}
	}
	ctx.beginPath();
	ctx.arc(sx, sy, 4, 0, Math.PI * 2);
	ctx.fillStyle = "rgba(64, 156, 255, 0.9)";
	ctx.fill();
	ctx.restore();
};

Paint.prototype.getGradientBounds = function getGradientBounds () {
	var clip = this.getSelectionClip();
	if (clip) return { x: clip.x, y: clip.y, width: clip.width, height: clip.height };
	var view = this.local;
	var canvas = this.effectsCanvas;
	var canvasWidth = canvas && canvas.width ? canvas.width : 800;
	var canvasHeight = canvas && canvas.height ? canvas.height : 600;
	var zoom = view.zoom || 1;
	var worldWidth = Math.max(1, Math.ceil(canvasWidth / zoom));
	var worldHeight = Math.max(1, Math.ceil(canvasHeight / zoom));
	var x = Math.floor(view.leftTopX);
	var y = Math.floor(view.leftTopY);
	var maxPixels = this.MAX_GRADIENT_PIXELS || 4000000;
	if (worldWidth * worldHeight > maxPixels) {
		var scale = Math.sqrt(maxPixels / (worldWidth * worldHeight));
		var cappedWidth = Math.max(1, Math.floor(worldWidth * scale));
		var cappedHeight = Math.max(1, Math.floor(worldHeight * scale));
		while (cappedWidth * cappedHeight > maxPixels) {
			if (cappedWidth >= cappedHeight) cappedWidth--;
			else cappedHeight--;
		}
		x = Math.floor(view.leftTopX + (canvasWidth / zoom - cappedWidth) / 2);
		y = Math.floor(view.leftTopY + (canvasHeight / zoom - cappedHeight) / 2);
		worldWidth = cappedWidth;
		worldHeight = cappedHeight;
	}
	return { x: x, y: y, width: worldWidth, height: worldHeight };
};

Paint.prototype.getGradientStops = function getGradientStops () {
	var color = this.current_color;
	if (color && color.type === "gradient" && Array.isArray(color)) {
		var stops = [];
		for (var k = 0; k < color.length && stops.length < (this.MAX_GRADIENT_STOPS || 8); k++) {
			var stop = color[k];
			if (!stop) continue;
			var offset = Number(stop.pos);
			if (!isFinite(offset)) offset = 0;
			offset = Math.max(0, Math.min(1, offset));
			var stopColor = stop.color;
			var stopColorString = stopColor && typeof stopColor.toRgbString === "function"
				? stopColor.toRgbString()
				: tinycolor(stopColor || "#000000").toRgbString();
			stops.push([offset, stopColorString]);
		}
		if (stops.length >= 2) {
			stops.sort(function (a, b) { return a[0] - b[0]; });
			return stops;
		}
	}
	var base = color && typeof color.toRgbString === "function" ? color : tinycolor(color || "#000000");
	var opaque = base.toRgbString();
	var transparent = base.setAlpha ? base.setAlpha(0).toRgbString() : "rgba(0,0,0,0)";
	if (this.gradientStyle === "fade-in") return [[0, transparent], [1, opaque]];
	if (this.gradientStyle === "fade-in-out") return [[0, transparent], [0.5, opaque], [1, transparent]];
	return [[0, opaque], [1, transparent]];
};

Paint.prototype.drawGradientOnContext = function drawGradientOnContext (context, drawing, view) {
	if (!context || !drawing || !drawing.bounds || !Array.isArray(drawing.stops) || drawing.stops.length < 2) return false;
	var left = view ? view.leftTopX : 0;
	var top = view ? view.leftTopY : 0;
	var zoom = view ? view.zoom : 1;
	function sx(x) { return (x - left) * zoom; }
	function sy(y) { return (y - top) * zoom; }
	var x1 = sx(drawing.x1), y1 = sy(drawing.y1), x2 = sx(drawing.x2), y2 = sy(drawing.y2);
	var gradient;
	if (drawing.gradient === "radial") {
		var radius = Math.sqrt((x2 - x1) * (x2 - x1) + (y2 - y1) * (y2 - y1));
		if (!(radius > 0)) return false;
		gradient = context.createRadialGradient(x1, y1, 0, x1, y1, radius);
	} else {
		if (x1 === x2 && y1 === y2) return false;
		gradient = context.createLinearGradient(x1, y1, x2, y2);
	}
	for (var k = 0; k < drawing.stops.length; k++) {
		var stop = drawing.stops[k];
		if (!Array.isArray(stop) || stop.length < 2) continue;
		var offset = Number(stop[0]);
		if (!isFinite(offset)) offset = 0;
		offset = Math.max(0, Math.min(1, offset));
		var color = stop[1];
		var colorString = color && typeof color.toRgbString === "function"
			? color.toRgbString()
			: tinycolor(color || "#000000").toRgbString();
		gradient.addColorStop(offset, colorString);
	}
	var bounds = drawing.bounds;
	context.fillStyle = gradient;
	context.fillRect(sx(bounds.x), sy(bounds.y), bounds.width * zoom, bounds.height * zoom);
	return true;
};

Paint.prototype.cancelGradientTool = function cancelGradientTool () {
	delete this.gradientState;
	if (this.effectsCanvasCtx && this.effectsCanvas) {
		this.effectsCanvasCtx.clearRect(0, 0, this.effectsCanvas.width, this.effectsCanvas.height);
	}
};

Paint.prototype.finishGradientTool = function finishGradientTool () {
	if (!this.gradientState) return false;
	var start = this.gradientState.startWorld;
	var end = this.gradientState.currentWorld;
	var dx = end[0] - start[0], dy = end[1] - start[1];
	if (!(dx * dx + dy * dy > 0)) {
		this.cancelGradientTool();
		return false;
	}
	var bounds = this.getGradientBounds();
	var drawing = {
		type: "gradient",
		gradient: this.gradientKind,
		x1: start[0],
		y1: start[1],
		x2: end[0],
		y2: end[1],
		bounds: { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height },
		stops: this.getGradientStops(),
		size: 0
	};
	var selectionClip = this.getSelectionClip();
	if (selectionClip) drawing.clip = selectionClip;
	this.cancelGradientTool();
	if (!this.isActiveLayerVisible()) return false;
	if (drawing.bounds.width <= 0 || drawing.bounds.height <= 0 ||
	    drawing.bounds.width * drawing.bounds.height > (this.MAX_GRADIENT_PIXELS || 4000000)) {
		this.dispatchEvent({ type: "gradienterror", message: "This gradient is too large." });
		return false;
	}
	this.addUserDrawing(drawing);
	return true;
};

Paint.prototype.getFillToleranceValue = function getFillToleranceValue (tolerance) {
	var value = tolerance === undefined || tolerance === null ? this.fillTolerance : tolerance;
	value = this.normalizeFillTolerance(value);
	return Math.round(value * 255 / this.FILL_TOLERANCE_MAX);
};

Paint.prototype.pixelsMatchFill = function pixelsMatchFill (a, b, toleranceValue) {
	if (a === b) return true;
	if (!toleranceValue) return false;
	var dr = Math.abs(((a >>> 24) & 255) - ((b >>> 24) & 255));
	var dg = Math.abs(((a >>> 16) & 255) - ((b >>> 16) & 255));
	var db = Math.abs(((a >>> 8) & 255) - ((b >>> 8) & 255));
	var da = Math.abs((a & 255) - (b & 255));
	return Math.max(dr, dg, db, da) <= toleranceValue;
};

Paint.prototype.getShapeWorldPoint = function getShapeWorldPoint (scaledCoords) {
	return [
		Math.round((this.local.leftTopX + (scaledCoords[0] / this.local.zoom)) * this.PATH_PRECISION) / this.PATH_PRECISION,
		Math.round((this.local.leftTopY + (scaledCoords[1] / this.local.zoom)) * this.PATH_PRECISION) / this.PATH_PRECISION
	];
};

Paint.prototype.constrainShapePoint = function constrainShapePoint (startPoint, endPoint) {
	if (!startPoint || !endPoint) return endPoint;
	var dx = endPoint[0] - startPoint[0];
	var dy = endPoint[1] - startPoint[1];
	var side = Math.max(Math.abs(dx), Math.abs(dy));
	return [
		startPoint[0] + (dx < 0 ? -side : side),
		startPoint[1] + (dy < 0 ? -side : side)
	];
};

Paint.prototype.getShapeBounds = function getShapeBounds (shape, points, size, mode) {
	if (!Array.isArray(points) || !points.length) return null;
	var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
	for (var k = 0; k < points.length; k++) {
		var point = points[k];
		if (!Array.isArray(point) || point.length < 2) return null;
		if (typeof point[0] !== "number" || typeof point[1] !== "number" ||
		    !isFinite(point[0]) || !isFinite(point[1])) return null;
		minX = Math.min(minX, point[0]);
		minY = Math.min(minY, point[1]);
		maxX = Math.max(maxX, point[0]);
		maxY = Math.max(maxY, point[1]);
	}
	if (!isFinite(minX)) return null;
	var width = maxX - minX;
	var height = maxY - minY;
	var pad = (mode === "stroke" || mode === "both") ? (Math.max(0, Number(size) || 0) / 2) : 0;
	return {
		minX: minX - pad,
		minY: minY - pad,
		maxX: maxX + pad,
		maxY: maxY + pad,
		width: width,
		height: height,
		rawMinX: minX,
		rawMinY: minY,
		rawMaxX: maxX,
		rawMaxY: maxY
	};
};

Paint.prototype.addShapePath = function addShapePath (context, shape, points) {
	if (!context || !Array.isArray(points) || points.length < 2) return false;
	if (shape === "rectangle") {
		var minX = Math.min(points[0][0], points[1][0]);
		var minY = Math.min(points[0][1], points[1][1]);
		var width = Math.abs(points[1][0] - points[0][0]);
		var height = Math.abs(points[1][1] - points[0][1]);
		if (!(width > 0) || !(height > 0)) return false;
		context.beginPath();
		context.rect(minX, minY, width, height);
		return true;
	}
	if (shape === "ellipse") {
		var minX2 = Math.min(points[0][0], points[1][0]);
		var minY2 = Math.min(points[0][1], points[1][1]);
		var width2 = Math.abs(points[1][0] - points[0][0]);
		var height2 = Math.abs(points[1][1] - points[0][1]);
		if (!(width2 > 0) || !(height2 > 0)) return false;
		var cx = minX2 + width2 / 2;
		var cy = minY2 + height2 / 2;
		var rx = width2 / 2;
		var ry = height2 / 2;
		context.beginPath();
		if (typeof context.ellipse === "function") {
			context.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
		} else {
			context.save();
			context.translate(cx, cy);
			context.scale(rx, ry);
			context.arc(0, 0, 1, 0, Math.PI * 2);
			context.restore();
		}
		return true;
	}
	if (shape === "polygon") {
		if (points.length < 3) return false;
		var hasArea = false;
		var firstX = points[0][0], firstY = points[0][1];
		for (var k = 1; k < points.length; k++) {
			if (points[k][0] !== firstX || points[k][1] !== firstY) {
				hasArea = true;
				break;
			}
		}
		if (!hasArea) return false;
		context.beginPath();
		context.moveTo(points[0][0], points[0][1]);
		for (var p = 1; p < points.length; p++) context.lineTo(points[p][0], points[p][1]);
		context.closePath();
		return true;
	}
	return false;
};

Paint.prototype.drawShapeOnContext = function drawShapeOnContext (context, shape, points, mode, color, size, captype) {
	if (!this.addShapePath(context, shape, points)) return false;
	mode = this.normalizeShapeMode(mode);
	var fillColor = color && typeof color.toRgbString === "function" ? color.toRgbString() : tinycolor(color || "#000000").toRgbString();
	if (mode === "fill" || mode === "both") {
		context.fillStyle = fillColor;
		context.fill();
	}
	if (mode === "stroke" || mode === "both") {
		var strokeSize = Number(size);
		if (!isFinite(strokeSize) || strokeSize <= 0) strokeSize = 1;
		context.strokeStyle = fillColor;
		context.lineWidth = strokeSize;
		context.lineJoin = "round";
		if (captype === "square") context.lineCap = "square";
		else if (captype === "butt") context.lineCap = "butt";
		else context.lineCap = "round";
		context.stroke();
	}
	return true;
};

Paint.prototype.drawShapePreview = function drawShapePreview (cursorWorld) {
	var ctx = this.effectsCanvasCtx;
	if (!ctx || !this.effectsCanvas) return;
	ctx.clearRect(0, 0, this.effectsCanvas.width, this.effectsCanvas.height);
	this.shapePreviewCursor = cursorWorld || null;

	var shape = this.shapeKind;
	var points = [];
	if (shape === "polygon") {
		points = (this.shapePoints || []).slice();
		if (cursorWorld && points.length) {
			var last = points[points.length - 1];
			if (last[0] !== cursorWorld[0] || last[1] !== cursorWorld[1]) points.push(cursorWorld);
		}
	} else if (this.shapeState && this.shapeState.kind === shape) {
		points = [this.shapeState.startWorld, this.shapeState.currentWorld];
	}
	if (points.length >= 2) {
		ctx.save();
		var clip = this.getSelectionClip();
		if (clip) this.applyScreenClip(ctx, clip);
		ctx.scale(this.local.zoom, this.local.zoom);
		ctx.translate(-this.local.leftTopX, -this.local.leftTopY);
		if (shape === "polygon" && points.length === 2) {
			ctx.beginPath();
			ctx.moveTo(points[0][0], points[0][1]);
			ctx.lineTo(points[1][0], points[1][1]);
			ctx.strokeStyle = this.getCurvePreviewColor();
			ctx.lineWidth = this.current_size;
			ctx.lineCap = "round";
			ctx.stroke();
		} else {
			this.drawShapeOnContext(ctx, shape, points, this.shapeMode, this.getCurvePreviewColor(), this.current_size, this.captype);
		}
		ctx.restore();
	}

	if (shape === "polygon" && this.shapePoints && this.shapePoints.length) {
		var markerRadius = Math.max(3, Math.min(6, (this.current_size * this.local.zoom) / 2 + 2));
		ctx.save();
		for (var k = 0; k < this.shapePoints.length; k++) {
			var markerX = (this.shapePoints[k][0] - this.local.leftTopX) * this.local.zoom;
			var markerY = (this.shapePoints[k][1] - this.local.leftTopY) * this.local.zoom;
			ctx.beginPath();
			ctx.arc(markerX, markerY, markerRadius, 0, 2 * Math.PI, false);
			ctx.fillStyle = "#ffffff";
			ctx.fill();
			ctx.lineWidth = 2;
			ctx.strokeStyle = "rgba(0, 0, 0, 0.65)";
			ctx.stroke();
		}
		ctx.restore();
	}
};

Paint.prototype.cancelShapeTool = function cancelShapeTool () {
	delete this.shapeState;
	delete this.shapePoints;
	delete this.shapeTouchTime;
	delete this.shapeTouchScreen;
	this.shapePreviewCursor = null;
	if (this.effectsCanvasCtx && this.effectsCanvas) {
		this.effectsCanvasCtx.clearRect(0, 0, this.effectsCanvas.width, this.effectsCanvas.height);
	}
};

Paint.prototype.removeLastShapePoint = function removeLastShapePoint () {
	if (!this.shapePoints || !this.shapePoints.length) return;
	this.shapePoints.pop();
	if (!this.shapePoints.length) this.cancelShapeTool();
	else this.drawShapePreview(null);
};

Paint.prototype.finishShapeTool = function finishShapeTool () {
	var drawing = null;
	if (this.shapeKind === "polygon") {
		if (!this.shapePoints || this.shapePoints.length < 3) {
			this.cancelShapeTool();
			return false;
		}
		var polygonPoints = [];
		for (var p = 0; p < this.shapePoints.length; p++) {
			polygonPoints.push([this.shapePoints[p][0], this.shapePoints[p][1]]);
		}
		drawing = {
			type: "shape",
			shape: "polygon",
			mode: this.shapeMode,
			points: polygonPoints,
			size: this.current_size,
			color: this.current_color,
			captype: this.captype
		};
	} else if (this.shapeState) {
		var points = [this.shapeState.startWorld, this.shapeState.currentWorld];
		var bounds = this.getShapeBounds(this.shapeState.kind, points, this.current_size, this.shapeMode);
		if (!bounds || !(bounds.width > 0) || !(bounds.height > 0)) {
			this.cancelShapeTool();
			return false;
		}
		drawing = {
			type: "shape",
			shape: this.shapeState.kind,
			mode: this.shapeMode,
			points: [[points[0][0], points[0][1]], [points[1][0], points[1][1]]],
			size: this.current_size,
			color: this.current_color,
			captype: this.captype
		};
	} else {
		this.cancelShapeTool();
		return false;
	}

	var bounds = drawing ? this.getShapeBounds(drawing.shape, drawing.points, drawing.size, drawing.mode) : null;
	if (!drawing || !bounds || !(bounds.width > 0) || !(bounds.height > 0) ||
	    bounds.width > this.MAX_SHAPE_PIXELS || bounds.height > this.MAX_SHAPE_PIXELS ||
	    bounds.width * bounds.height > this.MAX_SHAPE_PIXELS ||
	    drawing.points.length > this.MAX_SHAPE_POINTS) {
		this.cancelShapeTool();
		if (drawing) this.dispatchEvent({ type: "shapeerror", message: "This shape is too large or has too many points." });
		return false;
	}
	this.cancelShapeTool();
	if (!this.isActiveLayerVisible()) return false;
	this.addUserDrawing(drawing);
	return true;
};

Paint.prototype.redrawTextPreview = function redrawTextPreview () {
	if (this.textToolInput && this.lastMovePoint) {
		this.drawTextPreview(this.textToolInput.value, this.lastMovePoint[0], this.lastMovePoint[1]);
	}
};

Paint.prototype.dispatchTextFormatChange = function dispatchTextFormatChange () {
	this.dispatchEvent({
		type: "textformatchange",
		fontFamily: this.textFontFamily,
		bold: this.textBold,
		italic: this.textItalic
	});
};

Paint.prototype.setTextRotation = function setTextRotation (value) {
	this.textRotation = this.normalizeTextRotation(value);
	this.settings.textRotation = this.textRotation;
	this.syncTextRotationControl();
	this.redrawTextPreview();
	this.dispatchEvent({
		type: "textrotationchange",
		rotation: this.textRotation
	});
	return this.textRotation;
};

Paint.prototype.setTextFontFamily = function setTextFontFamily (value) {
	this.textFontFamily = this.normalizeTextFontFamily(value);
	this.settings.textFontFamily = this.textFontFamily;
	this.syncTextFormatControls();
	this.redrawTextPreview();
	this.dispatchTextFormatChange();
	return this.textFontFamily;
};

Paint.prototype.setTextBold = function setTextBold (value) {
	this.textBold = !!value;
	this.settings.textBold = this.textBold;
	this.syncTextFormatControls();
	this.redrawTextPreview();
	this.dispatchTextFormatChange();
	return this.textBold;
};

Paint.prototype.setTextItalic = function setTextItalic (value) {
	this.textItalic = !!value;
	this.settings.textItalic = this.textItalic;
	this.syncTextFormatControls();
	this.redrawTextPreview();
	this.dispatchTextFormatChange();
	return this.textItalic;
};

Paint.prototype.setTextLineHeight = function setTextLineHeight (value) {
	this.textLineHeight = this.normalizeTextLineHeight(value);
	this.settings.textLineHeight = this.textLineHeight;
	this.syncTextFormatControls();
	this.redrawTextPreview();
	this.dispatchTextFormatChange();
	return this.textLineHeight;
};

Paint.prototype.setTextAlign = function setTextAlign (value) {
	this.textAlign = this.normalizeTextAlign(value);
	this.settings.textAlign = this.textAlign;
	this.syncTextFormatControls();
	this.redrawTextPreview();
	this.dispatchTextFormatChange();
	return this.textAlign;
};

Paint.prototype.setTextValign = function setTextValign (value) {
	this.textValign = this.normalizeTextValign(value);
	this.settings.textValign = this.textValign;
	this.syncTextFormatControls();
	this.redrawTextPreview();
	this.dispatchTextFormatChange();
	return this.textValign;
};

Paint.prototype.setTextEffect = function setTextEffect (value) {
	this.textEffect = this.normalizeTextEffect(value);
	this.settings.textEffect = this.textEffect;
	this.syncTextFormatControls();
	this.redrawTextPreview();
	this.dispatchTextFormatChange();
	return this.textEffect;
};

Paint.prototype.toggleTextBold = function toggleTextBold () {
	return this.setTextBold(!this.textBold);
};

Paint.prototype.toggleTextItalic = function toggleTextItalic () {
	return this.setTextItalic(!this.textItalic);
};

Paint.prototype.getTextEffectColors = function getTextEffectColors () {
	var color = this.current_color && typeof this.current_color.toRgbString === "function" ? this.current_color.toRgbString() : "#000000";
	var rgb = tinycolor(color).toRgb ? tinycolor(color).toRgb() : { r: 0, g: 0, b: 0 };
	var luminance = (rgb.r * 299 + rgb.g * 587 + rgb.b * 114) / 1000;
	var contrast = luminance < 128 ? "#ffffff" : "#000000";
	return { outlineColor: contrast, backgroundColor: contrast };
};

Paint.prototype.drawTextPreview = function drawTextPreview (text, x, y) {
	var context = this.effectsCanvasCtx;
	context.clearRect(0, 0, this.effectsCanvas.width, this.effectsCanvas.height);
	if (!text) return;
	var previewColor = this.current_color && typeof this.current_color.toRgbString === "function" ? this.current_color : tinycolor("#000000");
	var effect = this.getTextEffectColors();
	var drawing = {
		text: this.normalizeTextContent(text),
		x: 0, y: 0, size: this.current_size,
		color: previewColor,
		rotation: this.textRotation || 0,
		fontFamily: this.textFontFamily,
		bold: !!this.textBold,
		italic: !!this.textItalic,
		lineHeight: this.textLineHeight,
		align: this.textAlign,
		valign: this.textValign
	};
	if (this.textEffect === "outline") drawing.outlineColor = effect.outlineColor;
	if (this.textEffect === "background") drawing.backgroundColor = effect.backgroundColor;
	context.save();
	var textClip = this.getSelectionClip();
	if (textClip) this.applyScreenClip(context, textClip);
	this.drawTextOnContext(context, drawing, this.local.zoom, x, y);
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

	state.public.beforeUnloadChunk = function beforeUnloadChunk (cx, cy, ignoreAge) {
		if ((state.public.canBeUnloaded(cx, cy, ignoreAge) || (state.public.chunks[cx] && state.public.chunks[cx][cy] == "empty")) &&
		   (state.background.canBeUnloaded(cx, cy, ignoreAge) || (state.background.chunks[cx] && state.background.chunks[cx][cy] == "empty"))) {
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

	effectC.addEventListener("touchstart", this.exectool.bind(this), { passive: false });
	effectC.addEventListener("touchmove", this.exectool.bind(this), { passive: false });
	effectC.addEventListener("touchend", this.exectool.bind(this), { passive: false });
	effectC.addEventListener("touchcancel", this.exectool.bind(this), { passive: false });
	effectC.addEventListener("dblclick", function (event) {
		if (this.current_tool === "curve" && this.curvePoints && this.curvePoints.length) {
			event.preventDefault();
			if (this.curvePoints.length >= 2) this.finishCurveTool();
			else this.cancelCurveTool();
		} else if (this.current_tool === "shape" && this.shapeKind === "polygon") {
			event.preventDefault();
			if (this.shapePoints && this.shapePoints.length >= 3) this.finishShapeTool();
			else this.cancelShapeTool();
		}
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
	if (this.activeLayerId !== id) {
		this.clearSelection();
		if (this.movePlacement) this.cancelMovePlacement();
		if (this.imagePlacement) this.cancelImagePlacement();
	}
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
	if (!visible && id === this.activeLayerId) {
		if (this.selectionTransform) this.cancelSelectionTransform();
		if (this.selectionCreate) this.cancelSelectionCreate();
		if (this.movePlacement) this.cancelMovePlacement();
		if (this.imagePlacement) this.cancelImagePlacement();
	}
	this.redrawPaths();
	if (this.current_tool === "select") this.refreshSelectionOverlay();
	if (this.selection) this.dispatchSelectionChange();
	this.dispatchEvent({ type: "layerchange" });
};

Paint.prototype.showAllLayers = function showAllLayers () {
	this.hiddenLayers = {};
	for (var k = 0; k < this.layerOrder.length; k++) {
		var state = this.layerStates[this.layerOrder[k]];
		if (!state) continue;
		this.setLayerCanvasVisibility(state, true);
	}
	this.redrawPaths();
	if (this.current_tool === "select") this.refreshSelectionOverlay();
	if (this.selection) this.dispatchSelectionChange();
	this.dispatchEvent({ type: "layerchange" });
};

Paint.prototype.setLayers = function setLayers (layers) {
	if (!layers || !layers.length) return;

	var previousActiveLayerId = this.activeLayerId;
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
			for (var previewIndex = this.eraserPreviews.length - 1; previewIndex >= 0; previewIndex--) {
				if (this.eraserPreviews[previewIndex].layerState === stale) {
					this.eraserPreviews.splice(previewIndex, 1);
				}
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

	if (this.selection && (this.selection.layerId !== this.activeLayerId || !this.layerStates[this.selection.layerId])) {
		this.clearSelection();
	} else if (this.activeLayerId !== previousActiveLayerId) {
		this.clearSelection();
	}
	if (this.movePlacement && (this.movePlacement.layerId !== this.activeLayerId || !this.layerStates[this.movePlacement.layerId])) {
		this.cancelMovePlacement();
	}
	if (this.imagePlacement && (this.imagePlacement.layerId !== this.activeLayerId || !this.layerStates[this.imagePlacement.layerId])) {
		this.cancelImagePlacement();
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

	this.rebuildPublicDrawingIndexes();
	this.resize();
	this.dispatchEvent({ type: "layerchange" });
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
	return tool === "brush" || tool === "pressure" || tool === "eraser" || tool === "blend" || tool === "spray" || tool === "fill" || tool === "gradient" || tool === "line" || tool === "shape" || tool === "curve" || tool === "block" || tool === "text" ||
		tool === "stamp_ok" || tool === "stamp_up" || tool === "stamp_down" || tool === "stamp_smile";
};

Paint.prototype.stampGlyphs = {
	ok: "\u2705",
	up: "\uD83D\uDC4D",
	down: "\uD83D\uDC4E",
	smile: "\uD83D\uDE42"
};

// Bundled Twemoji PNGs keep stamp rendering identical across client and image server.
Paint.prototype.stampImageData = {
	ok: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEgAAABICAMAAABiM0N1AAAARVBMVEVHcEx3slV3slV3slV3slV3slX///93slWAt2D3+vSRwHXM4r+72aqz1J/u9eqIvGrm8d+qz5WZxYDd7NXV58rE3bWiyor8Z4cFAAAABnRSTlMAYO8gz79WeQLOAAABcUlEQVR4Xu3YWY6DQAwEUEjA7pV1uf9RR1lGcjqtFGr3SPOROsCD+imEm1vanhXp2+aRa8fKdNe7c2F1Ljep4wrpmqblKmmbvg7UN1wpfwZ9IbO4GtDoicgGNTRausdroZWemXVQpN9MCMLFnlFBG9WBDuFsCshYAR0KaEteCEO4mDXlkBkEFLkc2oWzcjm0yGJjAimKFUMhKVYKORJxCmgSTuBySBabGECniymgVTg7l0NROIMph+Sa0cIAUhQDECiGILxmGHLekvUGrBmGjseTrcNrlofSBtaBYgCKRLlvqE/WDEMrCQmsGYaklF8zDO0k4z/MNIBGSqR8MQxxeJeGzJphiOOrtJr8mmGI51dpkqwD0EfpQzEA8WLzzsAISuPy0gIhLOXXDEM8Tu/FTAnEZsoVwxCWPBdCbDzhNcNQukIHKyAhbayCOIhiKohne3MGx1qITQxh/n+/ol+o2pGl2tmn1iGq2mms3rGu2vnwB/HSjdEb7tSVAAAAAElFTkSuQmCC",
	up: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEgAAABICAMAAABiM0N1AAAAk1BMVEVHcEz/217/217/217/217/217/217/217/217/217/217/217ulUf/217/217ulUfulUf/217ulUf/217ulUf3uFP4v1X7zFnwnEnzqU78zVnulUfvm0nwn0rulUfulUf/217ulUf7ylj3uFP0r1Dzq07+1138zlr5wVXwnkrvmUjxokvyp036xVf1tFH4vFT90lstgPVGAAAAIHRSTlMAcGDfIBCfQL+Az6/v7zAQMFDfj4CAUN+fcO9Qv99gcEnxpdkAAAIGSURBVHherZbZkpswEEUFFiC8zTj7nsu6eJ3//7oA5VQUpLbVJZ1HHk5JfbtbCIokzlUaSeFLssNM7iuKcCf1FCn8JQ8lggwl2oQSQYYSRaFEKpQIwUSJh2gNjcxDBJ29x6ghUI0yaOz8Z9Y//hQa7z1EK4TpbIlA6cehQttAYxWqi1Sg8LEJlBnWXm2to/I7cTYj+SuERqk8etYWBzijIvnwjeWQSsqzBo9dbC/0ChRlPRQ6V9yxmGQKkrpYUhLDmMRrcDxFpw2RcRiKyyw461TW/RDjMadR07RkdEYzk4yeY0snZzxjFOUoqkFj7A2KbroZVb6qhPPNMKdEHvYzISLSP/alSXUcRR/dRW/Hgmb74i5C/8DzKoKITt8kQ9TOV2sqkwugGKLbqBneQCDdRc0ouoAidhedRxFIcp7IfrOuqdvIXVRNpaZSaPaMhpzXkdnatynNn5w+uhY03zkinEjPb0GIeMM2fBWUiF7+dbXk1kGxRO3k6WFFEiL2rj1wRRXd1/4n6s9Nd+DXyP4oSP/U5o8/RJg+2r7yROjspu0vwRS1VlH9Sejs4Vika/k/7fJ3Hs+ZDlRa+1pnA/7rb/4b8VubFonIZUUO5gI+dguRyNIVHjKYQ9JP102ESZY+Wf/FcNaYd+YXYWW/Zu7a7Yuwk9D5tRbTO30+3IvVnxaaD//O8wc9hoFwgKeolwAAAABJRU5ErkJggg==",
	down: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEgAAABICAMAAABiM0N1AAAAk1BMVEVHcEz/217/217/217/217/217/217/217/217/217/217/217/217ulUf/217ulUfulUf/217ulUfulUf/2178zVn3uFP7zFnwnEnwn0r0r1Dvm0nulUfulUf4v1XulUf/217ulUf7ylj3uFP0r1Dzq07+1138zlr5wVX90lvyp03wnkrvmUj6xVf1tFH4vFTxoktMaP/BAAAAIHRSTlMAcN9gIBCfQL+Az6/v7zAQMFDfgI/vgN+f34C/YFBQcOXmsP8AAAIOSURBVHherdcJctsgGIZhJCGBZMeN031H++Yl9z9dIZMpoeKrYOA9wDMYmN+IbGJFKkDTc2309P4dQeUHgRo0o6lH4JwqAZPOtgfrmlghcK0C1uVNL/IXsDW4VTqdaU8S6nPTScROs1rPdpWXkRkOE3s1EmqFJRM67EKjhPp9SOx3kVJjgahx6g5QV8tujdkgONgi3HCpLXW/vKHRCtUPPzyhWTp26RFCeIu61qxT0ncvaFDOZL8U1Pc+dmLbtPTjOexi68qwFenOYXuko6GnprqPgke6R+s3AOFJi/rtBd1q3E8PaFbAMjX/dle/+CuA0Ojv0VDoT+7QIqFZ2Br7bkj8IAEr3aFeQlcIZe7QXULrjCAKIDho+3abXCf3uUdTjXr+SAMgMGyZ38jGTxLmNLIvU7OtVZv3yR2qZSMceZ/Ja7n/P7/u2jaCqFSV06TFue+22qIBOkfyt8xhrPVQKoiOFv+FrrVqeVuL3kh5Vu2cv5k+xZTo8LKw1OgFbWMplJpuNZybHiK28kr4dZSOXTp6OQUlqLO7whPJ4LgLwcuEAQBec16+lrGXKHHNPLmKeIU/TA7+gH2qcD8Af5qk3gCaBQEQxd8/Ov9zSwIgYwp8CICSWMfGwEQOvEkkIAM6BUBVwPnjUZLHgkgkiMeCklgQjQQdSCSIRoJKElSiXyxh5aleT6CUlbxIqDPwB3JugUWb8lrzAAAAAElFTkSuQmCC",
	smile: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEgAAABICAMAAABiM0N1AAAAVFBMVEVHcEz/zE3/zE3/zE3/zE3/zE3/zE3/zE3/zE3/zE3/zE3/zE3/zE3/zE2ziSdwTQVmRQDPojX1xEifeB2MZxPsu0ODXg55VgrZqjrGmTCWbxjisz+dUJF3AAAADXRSTlMA36/PgFCPIJ/vQL9g4e8akwAAAbpJREFUeF7tmNluwyAQRcGJWWxfvGfr//9nrTQuSsCYTEftS4+Ul4l0NQx4NpFAN6qWeCBr1WhBoDQSAdKU4i20stjAqny/qgJJiirPG4NdTIZXR4sM7HHPnQMyOSSdKi2ysWXiWHiLzeMZvIlJ6DAoGRAwe/Ghx6kEkZe70xZE7PN7OoDMIQgQlWPiYNTDGQSQ3kCFH7LmpzCP9eeuO/fItRePCIU63Z0+146vKCm8MLTdnXbIswPqLhRcmeseuDw7YOMfx2kVOu3YPWX07rtvEvbwBciE0Jy2e2RwZ0SPoEXDI9QIBY5gQ4kaoF+/p/axpj1IH20AhE8kxAsRP1ovROCvhf6FJFiQogYLtVBgQYkGLDRCgwUteKItNwp/2/bYoG/bjfJfIppsbzMizLflr62+zSJg7Bam62tiu07dwogAGy/ZwLwm59FdFj6WnxtPvhbFS7ZGIm2HOIRo39aEh9tgREiRarTGfB1Uydavb0OZ+KswO83o4M7PMmc37HXaR8S5uGmtZZO7IM6Rq2FnHSH4hxr6mMU4+NGV+Idawzyu8y8Q6CsN/iULfe3DtYjiX43xL+vY1oefIwTWrJDpq5sAAAAASUVORK5CYII="
};

Paint.prototype.createStampImages = function createStampImages () {
	var images = {};
	if (typeof Image !== "function") return images;
	for (var stamp in this.stampImageData) {
		if (!Object.prototype.hasOwnProperty.call(this.stampImageData, stamp)) continue;
		var image = new Image();
		image.src = this.stampImageData[stamp];
		images[stamp] = image;
	}
	return images;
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
	this.clearSelection();
	if (this.movePlacement) this.cancelMovePlacement();
	if (this.imagePlacement) this.cancelImagePlacement();
	if (this.curvePoints) this.cancelCurveTool();
	if (this.shapeState || this.shapePoints) this.cancelShapeTool();
	if (this.gradientState) this.cancelGradientTool();
	if (this.sprayState) {
		clearInterval(this.sprayState.timer);
		delete this.sprayState;
	}
	if (this.blendState) this.blendState.colorSnapshot = null;
	delete this.blendState;
	this.pickingSnapshot = null;
	this.rightPickSnapshot = null;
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
	this.eraserPreviews = [];
	this.localDrawings = [];
	this.publicdrawings = [];
	this.publicDrawingsByLayer = {};
	this.publicBackgroundOpsByLayer = {};

	this.redrawPaths();
	this.goto(0, 0);
};

Paint.prototype.goto = function goto (worldX, worldY) {
	if (typeof worldX !== "number") console.warn("worldX in goto was not a number!");
	if (typeof worldY !== "number") console.warn("worldY in goto was not a number!");

	if (worldX !== worldX) console.warn("worldX was NaN");
	if (worldY !== worldY) console.warn("worldY was NaN");

	// Move all layers to the same position. Hidden layers only need their
	// coordinates updated; they redraw once when shown again.
	for (var layerIndex = 0; layerIndex < this.layerOrder.length; layerIndex++) {
		var state = this.layerStates[this.layerOrder[layerIndex]];
		if (!state) continue;
		var skipRedraw = !!this.hiddenLayers[state.id];
		state.background.goto(worldX, worldY, skipRedraw);
		state.local.goto(worldX, worldY, skipRedraw);
		state.public.goto(worldX, worldY, skipRedraw);
	}

	for (var k = 0; k < this.canvasArray.length; k++) {
		this.canvasArray[k].leftTopX = worldX;
		this.canvasArray[k].leftTopY = worldY;
	}

	this.redrawPaths();
	this.redrawFrames();
	if (this.current_tool === "select") this.refreshSelectionOverlay();
	this.redrawGrid();
	this.redrawSymmetryGuides();
	this.dispatchEvent({
		type: "move",
		leftTopX: worldX,
		leftTopY: worldY
	});
};

Paint.prototype.matchesLayerFilter = function matchesLayerFilter (layerFilter, layerId) {
	if (layerFilter === undefined || layerFilter === null) return true;
	if (typeof layerFilter === "object") return !!layerFilter[layerId];
	return layerId === layerFilter;
};

Paint.prototype.resetPublicDrawingIndexes = function resetPublicDrawingIndexes () {
	this.publicDrawingsByLayer = {};
	this.publicBackgroundOpsByLayer = {};
};

Paint.prototype.indexPublicDrawing = function indexPublicDrawing (drawing) {
	var layerState = this.getDrawingLayerState(drawing);
	if (!layerState) return;
	var layerId = layerState.id;
	if (!this.publicDrawingsByLayer[layerId]) this.publicDrawingsByLayer[layerId] = [];
	this.publicDrawingsByLayer[layerId].push(drawing);
	if (this.isBackgroundOperation(drawing)) {
		if (!this.publicBackgroundOpsByLayer[layerId]) this.publicBackgroundOpsByLayer[layerId] = [];
		this.publicBackgroundOpsByLayer[layerId].push(drawing);
	}
};

Paint.prototype.rebuildPublicDrawingIndexes = function rebuildPublicDrawingIndexes () {
	this.resetPublicDrawingIndexes();
	for (var k = 0; k < this.publicdrawings.length; k++) {
		this.indexPublicDrawing(this.publicdrawings[k]);
	}
};

Paint.prototype.drawIndexedPublicDrawings = function drawIndexedPublicDrawings (layerFilter) {
	for (var layerIndex = 0; layerIndex < this.layerOrder.length; layerIndex++) {
		var state = this.layerStates[this.layerOrder[layerIndex]];
		if (!state || !this.matchesLayerFilter(layerFilter, state.id)) continue;
		var target = state.public;
		var drawings = this.publicDrawingsByLayer[state.id] || [];
		for (var k = 0; k < drawings.length; k++) {
			var drawing = drawings[k];
			if (this.isBackgroundFill(drawing)) continue;
			if (typeof this.drawFunctions[drawing.type] == "function")
				this.drawFunctions[drawing.type].call(this, target.context, drawing, target);
			else if (drawing.points)
				this.drawFunctions.path.call(this, target.context, drawing, target);
			else
				console.error("Unkown drawing", drawing);
		}
		if (target && typeof target.redrawOnce === "function") target.redrawOnce();
	}
};

Paint.prototype.reapplyIndexedBackgroundDrawings = function reapplyIndexedBackgroundDrawings (layerFilter) {
	for (var layerIndex = 0; layerIndex < this.layerOrder.length; layerIndex++) {
		var state = this.layerStates[this.layerOrder[layerIndex]];
		if (!state || !this.matchesLayerFilter(layerFilter, state.id)) continue;
		var operations = this.publicBackgroundOpsByLayer[state.id] || [];
		for (var k = 0; k < operations.length; k++) {
			this.applyBackgroundOperation(operations[k], state);
		}
	}
};

Paint.prototype.finalizeAll = function finalizeAll (amountToKeep) {
	this.clearSelection();
	var keep = amountToKeep || 0;
	var finalizeCount = this.publicdrawings.length - keep;
	if (finalizeCount < 0) finalizeCount = 0;
	var finalized = this.publicdrawings.slice(0, finalizeCount);
	var touchedLayers = {};
	var touchedLayerCount = 0;
	for (var f = 0; f < finalized.length; f++) {
		var finalizedState = this.getDrawingLayerState(finalized[f]);
		if (finalizedState && !touchedLayers[finalizedState.id]) {
			touchedLayers[finalizedState.id] = true;
			touchedLayerCount++;
		}
	}
	if (!touchedLayerCount) {
		this.publicdrawings.splice(0, finalizeCount);
		this.rebuildPublicDrawingIndexes();
		return;
	}

	// Undo temporary public eraser effects before merging finalized drawings into the base.
	for (var k = 0; k < this.layerOrder.length; k++) {
		var state = this.layerStates[this.layerOrder[k]];
		if (state && touchedLayers[state.id]) this.restoreBaseSnapshots(state);
	}

	this.drawDrawings("background", finalized);
	this.publicdrawings.splice(0, finalizeCount);
	this.rebuildPublicDrawingIndexes();

	for (var k = 0; k < this.layerOrder.length; k++) {
		var state = this.layerStates[this.layerOrder[k]];
		if (!state || !touchedLayers[state.id]) continue;
		this.refreshBaseSnapshots(state);
		state.public.clearAll();
	}

	this.drawIndexedPublicDrawings(touchedLayers);
	this.reapplyIndexedBackgroundDrawings(touchedLayers);
	this.reapplyActiveEraserPreviews(touchedLayers);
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
	if (this.symmetryCanvas && this.effectsCanvas) {
		this.symmetryCanvas.width = this.effectsCanvas.width;
		this.symmetryCanvas.height = this.effectsCanvas.height;
	}
	this.redrawSymmetryGuides();
	this.forEachTiledCanvas(function (tiledCanvas) {
		tiledCanvas.reinitializeImageSmoothing();
	});
	this.redrawAll();

	for (var k = 0; k < this.boundingBoxList.length; k++) {
		this.boundingBoxList[k].boundingBoxCache = this.boundingBoxList[k].getBoundingClientRect();
	}
	if (this.effectsCanvas && this.effectsCanvasCtx) {
		if (this.current_tool === "select") this.refreshSelectionOverlay();
		if (this.selection) this.dispatchSelectionChange();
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

	if (this.movePlacement && key == 13 && event.target == document.body) {
		this.finishMovePlacement();
		event.preventDefault();
		return;
	}

	if (this.current_tool === "select" && key == 27 &&
	    (this.selectionTransform || this.selectionCreate || this.selection)) {
		if (this.handleSelectionCancel()) {
			event.preventDefault();
			return;
		}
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

		if (this.current_tool === "shape" && (this.shapeState || (this.shapePoints && this.shapePoints.length))) {
			if (key == 27) {
				this.cancelShapeTool();
				event.preventDefault();
				return;
			}
			if (this.shapeKind === "polygon" && this.shapePoints && this.shapePoints.length) {
				if (key == 13) {
					if (this.shapePoints.length >= 3) this.finishShapeTool();
					else this.cancelShapeTool();
					event.preventDefault();
					return;
				}
				if (key == 8) {
					this.removeLastShapePoint();
					event.preventDefault();
					return;
				}
			}
		}

		if (this.current_tool === "gradient" && this.gradientState && key == 27) {
			this.cancelGradientTool();
			event.preventDefault();
			return;
		}

		if (this.selection && !this.selectionCreate && !this.selectionTransform &&
		    !this.movePlacement && !this.imagePlacement) {
			if ((key == 46 || key == 8) && !event.ctrlKey && !event.altKey && !event.metaKey) {
				this.deleteSelection();
				event.preventDefault();
				return;
			}
			if (this.current_tool === "select" && key >= 37 && key <= 40 &&
			    !event.ctrlKey && !event.altKey && !event.metaKey) {
				var nudgeStep = event.shiftKey ? 10 : 1;
				var nudgeX = key == 37 ? -nudgeStep : (key == 39 ? nudgeStep : 0);
				var nudgeY = key == 38 ? -nudgeStep : (key == 40 ? nudgeStep : 0);
				this.nudgeSelection(nudgeX, nudgeY);
				event.preventDefault();
				return;
			}
		}

		if (this.current_tool === "select" && this.selection && key == 18) {
			this.altPressed = true;
			event.preventDefault();
			return;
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

Paint.prototype.wheel = function wheel (event) {
	// Only zoom when scrolling over this paint instance's canvas, not over
	// scrollable panels or controls layered on top of it.
	if (!this.container || !event.target || !this.container.contains(event.target)) return;
	if (!event.target.classList || !event.target.classList.contains("paint-canvas")) return;
	if (!event.deltaY) return;

	event.preventDefault();

	var targetCoords = this.getCoords(event);
	var scaledCoords = this.scaledCoords(targetCoords, event);

	var x = scaledCoords[0];
	var y = scaledCoords[1];
	var zoomFactor = event.deltaY < 0 ? 1.1 : 1 / 1.1;

	this.zoomToPoint(this.public.zoom * zoomFactor, x, y);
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
	if ((!this.frames || !this.frames.length) && !this._framesHaveBeenDrawn) return;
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

Paint.prototype.getPathRenderViewKey = function getPathRenderViewKey () {
	var view = this.public;
	if (!view || !this.pathCanvas) return "";
	var hiddenKey = "";
	for (var k = 0; k < this.layerOrder.length; k++) {
		hiddenKey += this.hiddenLayers[this.layerOrder[k]] ? "1" : "0";
	}
	return [
		view.leftTopX, view.leftTopY, view.zoom,
		this.rotation, this.scale[0], this.scale[1],
		this.pathCanvas.width, this.pathCanvas.height,
		hiddenKey, this.layerOrder.join(",")
	].join("|");
};

Paint.prototype.getPathRenderStyleKey = function getPathRenderStyleKey (path) {
	var color = path.color;
	var colorKey;
	if (color && color.type === "gradient") {
		colorKey = "gradient";
	} else {
		try {
			colorKey = tinycolor(color).toRgbString();
		} catch (e) {
			colorKey = String(color);
		}
	}
	var clipKey = path.clip ? JSON.stringify(path.clip) : "";
	return [
		this.resolveLayerId(path.layer),
		path.size,
		path.captype || "",
		path.erase ? "1" : "0",
		colorKey,
		clipKey
	].join("|");
};

Paint.prototype.collectRenderedPaths = function collectRenderedPaths () {
	var entries = [];
	var path;
	for (var pathId in this.paths) {
		path = this.paths[pathId];
		if (!path || path.erase || !path.points || !path.points.length) continue;
		if (!this.isLayerVisible(path.layer)) continue;
		entries.push({
			path: path,
			styleKey: this.getPathRenderStyleKey(path),
			pointsRef: path.points,
			count: path.points.length
		});
	}
	for (var k = 0; k < this.localUserPaths.length; k++) {
		path = this.localUserPaths[k];
		if (!path || path.erase || !path.points || !path.points.length) continue;
		if (!this.isLayerVisible(path.layer)) continue;
		entries.push({
			path: path,
			styleKey: this.getPathRenderStyleKey(path),
			pointsRef: path.points,
			count: path.points.length
		});
	}
	return entries;
};

Paint.prototype.canAppendPathIncrementally = function canAppendPathIncrementally (path) {
	if (!path || path.erase || !path.points || !path.points.length) return false;
	if (path.color && path.color.type === "gradient") return false;
	if (path.captype && path.captype !== "round") return false;
	if (path.points[0].length > 2) return false;
	try {
		if (tinycolor(path.color).getAlpha() < 0.999) return false;
	} catch (e) {
		return false;
	}
	return true;
};

Paint.prototype._redrawPaths = function _redrawPaths () {
	delete this.redrawPathsTimeout;
	var viewKey = this.getPathRenderViewKey();
	var entries = this.collectRenderedPaths();
	var previousState = this._pathRenderState;
	var incrementalIndex = -1;

	if (previousState && previousState.viewKey === viewKey && previousState.entries.length === entries.length) {
		var mismatch = false;
		for (var i = 0; i < entries.length; i++) {
			var entry = entries[i];
			var previous = previousState.entries[i];
			if (previous.path !== entry.path || previous.styleKey !== entry.styleKey) {
				mismatch = true;
				break;
			}
			if (entry.count < previous.count) {
				mismatch = true;
				break;
			}
			if (entry.count !== previous.count) {
				if (entry.pointsRef !== previous.pointsRef || incrementalIndex !== -1) {
					mismatch = true;
					break;
				}
				incrementalIndex = i;
			}
		}

		if (!mismatch && incrementalIndex === -1) return;

		if (!mismatch && incrementalIndex === entries.length - 1) {
			var changedEntry = entries[incrementalIndex];
			var previousEntry = previousState.entries[incrementalIndex];
			if (this.canAppendPathIncrementally(changedEntry.path)) {
				var hasNewPressure = false;
				for (var p = previousEntry.count; p < changedEntry.count; p++) {
					if (changedEntry.path.points[p] && changedEntry.path.points[p].length > 2) {
						hasNewPressure = true;
						break;
					}
				}
				if (!hasNewPressure) {
					var startIndex = Math.max(0, previousEntry.count - 1);
					var tempPath = {};
					for (var key in changedEntry.path) tempPath[key] = changedEntry.path[key];
					tempPath.points = changedEntry.path.points.slice(startIndex);
					this.drawPath(tempPath);
					this._pathRenderState = { viewKey: viewKey, entries: entries };
					return;
				}
			}
		}
	}

	this.pathContext.clearRect(0, 0, this.pathContext.canvas.width, this.pathContext.canvas.height);
	for (var entryIndex = 0; entryIndex < entries.length; entryIndex++) {
		this.drawPath(entries[entryIndex].path);
	}
	this._pathRenderState = { viewKey: viewKey, entries: entries };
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
	if (path.clip) this.applyWorldClip(ctx, path.clip);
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

Paint.prototype.getEraserPreviewState = function getEraserPreviewState (path) {
	for (var k = 0; k < this.eraserPreviews.length; k++) {
		if (this.eraserPreviews[k].path === path) return this.eraserPreviews[k];
	}
	return null;
};

Paint.prototype.discardEraserPreview = function discardEraserPreview (path) {
	for (var k = this.eraserPreviews.length - 1; k >= 0; k--) {
		if (this.eraserPreviews[k].path === path) {
			this.eraserPreviews.splice(k, 1);
			return true;
		}
	}
	return false;
};

Paint.prototype.isEraserPreviewActive = function isEraserPreviewActive (state) {
	if (!state || !state.path || !state.path.erase) return false;
	if (this.layerStates[state.layerState.id] !== state.layerState) return false;
	for (var k = 0; k < this.eraserPreviews.length; k++) {
		if (this.eraserPreviews[k] === state) return true;
	}
	return false;
};

Paint.prototype.getOrCreateEraserPreviewState = function getOrCreateEraserPreviewState (path) {
	if (!path || !path.erase) return null;
	var state = this.getEraserPreviewState(path);
	if (state) return this.isEraserPreviewActive(state) ? state : null;
	var layerState = this.getDrawingLayerState(path);
	if (!layerState) return null;
	state = {
		path: path,
		layerState: layerState,
		appliedPointCount: 0,
		backgroundProgress: {},
		pendingBackgroundChunks: {}
	};
	this.eraserPreviews.push(state);
	return state;
};

Paint.prototype.resetEraserPreviewState = function resetEraserPreviewState (state) {
	state.appliedPointCount = 0;
	state.backgroundProgress = {};
};

Paint.prototype.eraseEraserPreviewBackgroundChunk = function eraseEraserPreviewBackgroundChunk (state, chunkX, chunkY, path, appliedPointCount) {
	var background = state.layerState.background;
	var chunk = background.chunks[chunkX] && background.chunks[chunkX][chunkY];
	if (!chunk || chunk === "empty") return false;

	this.captureBaseSnapshot(state.layerState, chunkX, chunkY);
	this.drawEraserPathOnContext(chunk, path);
	chunk.hasBeenDrawnOn = true;
	state.backgroundProgress[chunkX + ":" + chunkY] = appliedPointCount;
	background.redrawOnce();
	return true;
};

Paint.prototype.requestEraserPreviewBackgroundChunk = function requestEraserPreviewBackgroundChunk (state, chunkX, chunkY) {
	var key = chunkX + ":" + chunkY;
	if (state.pendingBackgroundChunks[key]) return;

	var background = state.layerState.background;
	if (typeof background.requestUserChunk !== "function") return;

	state.pendingBackgroundChunks[key] = true;
	background.requestChunk(chunkX, chunkY, function () {
		delete state.pendingBackgroundChunks[key];
		if (!this.isEraserPreviewActive(state)) return;
		if (!state.path.points || !state.path.points.length) return;
		this.eraseEraserPreviewBackgroundChunk(state, chunkX, chunkY, state.path, state.path.points.length);
	}.bind(this));
};

Paint.prototype.applyEraserPreviewFull = function applyEraserPreviewFull (state) {
	var path = state.path;
	var layerState = state.layerState;
	if (!this.isEraserPreviewActive(state)) return;
	if (!path.points || !path.points.length) return;

	this.drawPath(path, layerState.public.context, layerState.public);

	var bounds = this.getPathBounds(path);
	if (bounds) {
		var background = layerState.background;
		var chunkSize = background.settings.chunkSize;
		var border = path.size || 0;
		var startChunkX = Math.floor((bounds.minX - border) / chunkSize),
		    endChunkX = Math.ceil((bounds.maxX + border) / chunkSize),
		    startChunkY = Math.floor((bounds.minY - border) / chunkSize),
		    endChunkY = Math.ceil((bounds.maxY + border) / chunkSize);

		for (var chunkX = startChunkX; chunkX < endChunkX; chunkX++) {
			for (var chunkY = startChunkY; chunkY < endChunkY; chunkY++) {
				var chunk = background.chunks[chunkX] && background.chunks[chunkX][chunkY];
				if (chunk === "empty") continue;
				if (!chunk) {
					this.requestEraserPreviewBackgroundChunk(state, chunkX, chunkY);
					continue;
				}
				this.eraseEraserPreviewBackgroundChunk(state, chunkX, chunkY, path, path.points.length);
			}
		}
	}

	state.appliedPointCount = path.points.length;
};

Paint.prototype.applyEraserPreviewSliceToBackground = function applyEraserPreviewSliceToBackground (state, slice, pointCount) {
	var bounds = this.getPathBounds(slice);
	if (!bounds) return;

	var background = state.layerState.background;
	var chunkSize = background.settings.chunkSize;
	var border = slice.size || 0;
	var startChunkX = Math.floor((bounds.minX - border) / chunkSize),
	    endChunkX = Math.ceil((bounds.maxX + border) / chunkSize),
	    startChunkY = Math.floor((bounds.minY - border) / chunkSize),
	    endChunkY = Math.ceil((bounds.maxY + border) / chunkSize);

	for (var chunkX = startChunkX; chunkX < endChunkX; chunkX++) {
		for (var chunkY = startChunkY; chunkY < endChunkY; chunkY++) {
			var key = chunkX + ":" + chunkY;
			var chunk = background.chunks[chunkX] && background.chunks[chunkX][chunkY];
			if (chunk === "empty") continue;
			if (!chunk) {
				this.requestEraserPreviewBackgroundChunk(state, chunkX, chunkY);
				continue;
			}

			var progress = state.backgroundProgress[key];
			if (progress !== undefined && progress >= pointCount) continue;
			var pathToApply = progress === undefined ? state.path : slice;
			var appliedPointCount = progress === undefined ? state.path.points.length : pointCount;
			this.eraseEraserPreviewBackgroundChunk(state, chunkX, chunkY, pathToApply, appliedPointCount);
		}
	}
};

Paint.prototype.updateEraserPreview = function updateEraserPreview (path) {
	if (!path || !path.erase || !path.points || !path.points.length) return;
	var state = this.getOrCreateEraserPreviewState(path);
	if (!state) return;

	if (state.appliedPointCount > path.points.length) {
		this.restartEraserPreview(path);
		return;
	}
	if (state.appliedPointCount === 0) {
		this.applyEraserPreviewFull(state);
		return;
	}
	if (path.points.length <= state.appliedPointCount) return;

	for (var pointIndex = state.appliedPointCount; pointIndex < path.points.length; pointIndex++) {
		var previous = path.points[pointIndex - 1];
		var current = path.points[pointIndex];
		if (!previous || !current) {
			state.appliedPointCount = pointIndex + 1;
			continue;
		}
		var slice = {
			type: "path",
			points: [previous, current],
			size: path.size,
			captype: path.captype,
			layer: path.layer,
			erase: true,
			clip: path.clip
		};
		this.drawPath(slice, state.layerState.public.context, state.layerState.public);
		this.applyEraserPreviewSliceToBackground(state, slice, pointIndex + 1);
		state.appliedPointCount = pointIndex + 1;
	}
};

Paint.prototype.reapplyActiveEraserPreviews = function reapplyActiveEraserPreviews (layerFilter) {
	for (var k = 0; k < this.eraserPreviews.length; k++) {
		var state = this.eraserPreviews[k];
		if (!this.isEraserPreviewActive(state)) continue;
		if (!this.matchesLayerFilter(layerFilter, state.layerState && state.layerState.id)) continue;
		this.resetEraserPreviewState(state);
		if (state.path.points && state.path.points.length) this.applyEraserPreviewFull(state);
	}
};

Paint.prototype.restartEraserPreview = function restartEraserPreview (path) {
	var state = this.getEraserPreviewState(path);
	if (state) this.resetEraserPreviewState(state);
	this.redrawPublicDrawings();
};

Paint.prototype.discardEraserPreviewAndRebuild = function discardEraserPreviewAndRebuild (path) {
	var state = this.getEraserPreviewState(path);
	if (!state) return false;
	var applied = state.appliedPointCount > 0;
	this.discardEraserPreview(path);
	if (applied) this.redrawPublicDrawings();
	return true;
};

Paint.prototype.commitEraserPreview = function commitEraserPreview (path, layerState) {
	var state = this.getEraserPreviewState(path);
	if (!state) {
		this.applyEraserPath(path, layerState);
		return;
	}

	this.updateEraserPreview(path);

	var pending = [];
	for (var key in state.pendingBackgroundChunks) {
		if (state.pendingBackgroundChunks[key]) pending.push(key);
	}
	this.discardEraserPreview(path);

	if (pending.length) {
		var background = layerState.background;
		var applyCommittedChunk = function (chunkX, chunkY) {
			if (this.layerStates[layerState.id] !== layerState) return;
			if (this.applyEraserToBackgroundChunk(layerState, path, chunkX, chunkY)) background.redrawOnce();
		}.bind(this);
		for (var k = 0; k < pending.length; k++) {
			var parts = pending[k].split(":");
			var chunkX = parseInt(parts[0], 10);
			var chunkY = parseInt(parts[1], 10);
			background.requestChunk(chunkX, chunkY, applyCommittedChunk.bind(null, chunkX, chunkY));
		}
	}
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
	if (drawing.clip) this.applyWorldClip(chunk, drawing.clip);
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
		if (drawing.clip) paint.applyWorldClip(chunk, drawing.clip);
		chunk.globalCompositeOperation = "destination-over";
		chunk.fillStyle = colorString;
		if (typeof Path2D === "function") {
			var bucketPath = new Path2D();
			for (var i = 0; i < bucket.rects.length; i++) {
				var r = bucket.rects[i];
				bucketPath.rect(r[0], r[1], r[2], r[3]);
			}
			chunk.fill(bucketPath);
		} else {
			for (var i = 0; i < bucket.rects.length; i++) {
				var r = bucket.rects[i];
				chunk.fillRect(r[0], r[1], r[2], r[3]);
			}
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
	var operations = this.publicBackgroundOpsByLayer && this.publicBackgroundOpsByLayer[state.id];
	if (operations) {
		for (var k = 0; k < operations.length; k++) {
			this.applyBackgroundOperation(operations[k], state);
		}
		return;
	}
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

Paint.prototype.createLayerFillReader = function createLayerFillReader (layerState, bounds) {
	var chunkSize = layerState.background.settings.chunkSize;

	function packPixel(bgData, pubData, offset) {
		var br = bgData ? bgData[offset] : 0,
		    bg = bgData ? bgData[offset + 1] : 0,
		    bb = bgData ? bgData[offset + 2] : 0,
		    ba = bgData ? bgData[offset + 3] : 0;
		var sr = pubData ? pubData[offset] : 0,
		    sg = pubData ? pubData[offset + 1] : 0,
		    sb = pubData ? pubData[offset + 2] : 0,
		    sa = pubData ? pubData[offset + 3] : 0;

		if (sa === 0) {
			return (((br & 255) << 24) | ((bg & 255) << 16) | ((bb & 255) << 8) | (ba & 255)) >>> 0;
		}
		if (sa === 255) {
			return (((sr & 255) << 24) | ((sg & 255) << 16) | ((sb & 255) << 8) | 255) >>> 0;
		}
		if (ba === 0) {
			return (((sr & 255) << 24) | ((sg & 255) << 16) | ((sb & 255) << 8) | (sa & 255)) >>> 0;
		}
		var srcA = sa / 255;
		var dstA = ba / 255;
		var outA = srcA + dstA * (1 - srcA);
		if (outA <= 0) return 0;
		var dstFactor = dstA * (1 - srcA);
		var outR = Math.round((sr * srcA + br * dstFactor) / outA);
		var outG = Math.round((sg * srcA + bg * dstFactor) / outA);
		var outB = Math.round((sb * srcA + bb * dstFactor) / outA);
		return (((outR & 255) << 24) | ((outG & 255) << 16) | ((outB & 255) << 8) | (Math.round(outA * 255) & 255)) >>> 0;
	}

	if (bounds && typeof bounds.minX === "number" && typeof bounds.minY === "number" &&
	    typeof bounds.maxX === "number" && typeof bounds.maxY === "number") {
		var rectMinX = Math.floor(bounds.minX);
		var rectMinY = Math.floor(bounds.minY);
		var rectMaxX = Math.floor(bounds.maxX);
		var rectMaxY = Math.floor(bounds.maxY);
		var rectWidth = Math.max(0, rectMaxX - rectMinX + 1);
		var rectHeight = Math.max(0, rectMaxY - rectMinY + 1);
		var rectPixels = new Uint32Array(rectWidth * rectHeight);

		if (rectWidth > 0 && rectHeight > 0) {
			var startCX = Math.floor(rectMinX / chunkSize);
			var endCX = Math.floor(rectMaxX / chunkSize);
			var startCY = Math.floor(rectMinY / chunkSize);
			var endCY = Math.floor(rectMaxY / chunkSize);
			for (var cx = startCX; cx <= endCX; cx++) {
				for (var cy = startCY; cy <= endCY; cy++) {
					var chunk = layerState.background.chunks[cx] && layerState.background.chunks[cx][cy];
					var pubChunk = layerState.public.chunks[cx] && layerState.public.chunks[cx][cy];
					var hasBg = chunk && chunk !== "empty";
					var hasPub = pubChunk && pubChunk !== "empty";
					if (!hasBg && !hasPub) continue;

					var worldX0 = Math.max(rectMinX, cx * chunkSize);
					var worldX1 = Math.min(rectMaxX, cx * chunkSize + chunkSize - 1);
					var worldY0 = Math.max(rectMinY, cy * chunkSize);
					var worldY1 = Math.min(rectMaxY, cy * chunkSize + chunkSize - 1);
					var localX = worldX0 - cx * chunkSize;
					var localY = worldY0 - cy * chunkSize;
					var partWidth = worldX1 - worldX0 + 1;
					var partHeight = worldY1 - worldY0 + 1;

					var bgData = hasBg ? chunk.getImageData(localX, localY, partWidth, partHeight).data : null;
					var pubData = hasPub ? pubChunk.getImageData(localX, localY, partWidth, partHeight).data : null;
					for (var row = 0; row < partHeight; row++) {
						var srcOffset = row * partWidth * 4;
						var dstOffset = (worldY0 + row - rectMinY) * rectWidth + (worldX0 - rectMinX);
						for (var col = 0; col < partWidth; col++) {
							rectPixels[dstOffset + col] = packPixel(bgData, pubData, srcOffset + col * 4);
						}
					}
				}
			}
		}

		return function getPixelInRect(x, y) {
			if (x < rectMinX || x > rectMaxX || y < rectMinY || y > rectMaxY) return 0;
			return rectPixels[(y - rectMinY) * rectWidth + (x - rectMinX)];
		};
	}

	var BAND_ROWS = Math.max(1, Math.min(32, chunkSize));
	var MAX_CACHED_BANDS = 64;
	var bandCache = {};
	var bandCacheOrder = [];

	function getBand(cx, cy, bandStart) {
		var cached = bandCache[cx] && bandCache[cx][cy] && bandCache[cx][cy][bandStart];
		if (cached) return cached;

		var bgChunk = layerState.background.chunks[cx] && layerState.background.chunks[cx][cy];
		var pubChunk = layerState.public.chunks[cx] && layerState.public.chunks[cx][cy];
		var hasBg = bgChunk && bgChunk !== "empty";
		var hasPub = pubChunk && pubChunk !== "empty";
		if (!hasBg && !hasPub) return null;

		var rows = Math.min(BAND_ROWS, chunkSize - bandStart);
		var bgData = hasBg ? bgChunk.getImageData(0, bandStart, chunkSize, rows).data : null;
		var pubData = hasPub ? pubChunk.getImageData(0, bandStart, chunkSize, rows).data : null;
		var pixels = new Uint32Array(rows * chunkSize);

		for (var p = 0; p < pixels.length; p++) {
			pixels[p] = packPixel(bgData, pubData, p * 4);
		}

		var band = { pixels: pixels, rows: rows };
		if (bandCacheOrder.length >= MAX_CACHED_BANDS) {
			var oldest = bandCacheOrder.shift();
			if (bandCache[oldest.cx] && bandCache[oldest.cx][oldest.cy]) {
				delete bandCache[oldest.cx][oldest.cy][oldest.start];
			}
		}
		if (!bandCache[cx]) bandCache[cx] = {};
		if (!bandCache[cx][cy]) bandCache[cx][cy] = {};
		bandCache[cx][cy][bandStart] = band;
		bandCacheOrder.push({ cx: cx, cy: cy, start: bandStart });
		return band;
	}

	return function getPixel(x, y) {
		var cx = Math.floor(x / chunkSize);
		var cy = Math.floor(y / chunkSize);
		var ly = y - cy * chunkSize;
		var bandStart = Math.floor(ly / BAND_ROWS) * BAND_ROWS;
		var band = getBand(cx, cy, bandStart);
		if (!band) return 0;
		return band.pixels[(ly - bandStart) * chunkSize + (x - cx * chunkSize)];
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

Paint.prototype.computeLimitedFill = function computeLimitedFill (layerState, startX, startY, clip, toleranceValue) {
	var maxPixels = this.FILL_MAX_PIXELS;
	var maxRects = this.FILL_MAX_RECTS;
	var paint = this;
	toleranceValue = toleranceValue || 0;

	var side = Math.ceil(Math.sqrt(maxPixels));
	if (side * side < maxPixels) side++;
	var minX = startX - Math.floor(side / 2);
	var minY = startY - Math.floor(side / 2);
	var maxX = minX + side - 1;
	var maxY = minY + side - 1;
	if (clip) {
		minX = Math.max(minX, clip.x);
		minY = Math.max(minY, clip.y);
		maxX = Math.min(maxX, clip.x + clip.width - 1);
		maxY = Math.min(maxY, clip.y + clip.height - 1);
	}
	var width = maxX - minX + 1;
	var height = maxY - minY + 1;
	if (width <= 0 || height <= 0) return { error: "The fill point is outside the selection." };

	var getPixel = this.createLayerFillReader(layerState, {
		minX: minX,
		minY: minY,
		maxX: maxX,
		maxY: maxY
	});
	var targetColor = getPixel(startX, startY);

	var visited = new Uint8Array(width * height);
	var queue = new Int32Array(maxPixels);
	var tail = 0;

	function enqueue(lx, ly) {
		if (tail >= maxPixels) return;
		if (lx < 0 || ly < 0 || lx >= width || ly >= height) return;
		var idx = ly * width + lx;
		if (visited[idx]) return;
		if (!paint.pixelsMatchFill(getPixel(minX + lx, minY + ly), targetColor, toleranceValue)) {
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

Paint.prototype.computeNonContiguousFill = function computeNonContiguousFill (layerState, startX, startY, clip, toleranceValue) {
	var paint = this;
	var maxPixels = this.FILL_MAX_PIXELS;
	var maxRects = this.FILL_MAX_RECTS;
	var minX, minY, maxX, maxY;
	var boundedByViewport = !clip;
	if (clip) {
		minX = clip.x;
		minY = clip.y;
		maxX = clip.x + clip.width - 1;
		maxY = clip.y + clip.height - 1;
	} else {
		var side = Math.ceil(Math.sqrt(maxPixels));
		if (side * side < maxPixels) side++;
		minX = startX - Math.floor(side / 2);
		minY = startY - Math.floor(side / 2);
		maxX = minX + side - 1;
		maxY = minY + side - 1;
	}
	var getPixel = this.createLayerFillReader(layerState, { minX: minX, minY: minY, maxX: maxX, maxY: maxY });
	var targetColor = getPixel(startX, startY);
	var targetAlpha = targetColor & 255;
	var runsByRow = {};
	var pixelCount = 0;
	var hitLimit = false;

	for (var y = minY; y <= maxY && !hitLimit; y++) {
		var runStart = null;
		for (var x = minX; x <= maxX; x++) {
			var matches = paint.pixelsMatchFill(getPixel(x, y), targetColor, toleranceValue);
			if (matches) {
				if (runStart === null) runStart = x;
				pixelCount++;
				if (pixelCount >= maxPixels) {
					hitLimit = true;
					(runsByRow[y] = runsByRow[y] || []).push([runStart, x]);
					runStart = null;
					break;
				}
			} else if (runStart !== null) {
				(runsByRow[y] = runsByRow[y] || []).push([runStart, x - 1]);
				runStart = null;
			}
		}
		if (runStart !== null) (runsByRow[y] = runsByRow[y] || []).push([runStart, maxX]);
	}

	var built = this.buildFillRects(runsByRow, maxRects);
	if (built.error) return built;
	built.pixelCount = pixelCount;
	built.targetColor = targetColor;
	built.behind = targetAlpha === 0;
	built.truncated = boundedByViewport || hitLimit;
	return built;
};

Paint.prototype.computeFill = function computeFill (layerState, startX, startY, clip, options) {
	if (!layerState) return { error: "Fill is not available." };
	clip = this.normalizeClipRect(clip);
	options = options || {};
	var toleranceValue = this.getFillToleranceValue(options.tolerance);
	var contiguous = typeof options.contiguous === "boolean" ? options.contiguous : this.fillContiguous;
	var clipMinX = clip ? clip.x : -Infinity;
	var clipMinY = clip ? clip.y : -Infinity;
	var clipMaxX = clip ? clip.x + clip.width - 1 : Infinity;
	var clipMaxY = clip ? clip.y + clip.height - 1 : Infinity;
	if (clip && (startX < clipMinX || startX > clipMaxX || startY < clipMinY || startY > clipMaxY)) {
		return { error: "The fill point is outside the selection." };
	}
	if (!contiguous) return this.computeNonContiguousFill(layerState, startX, startY, clip, toleranceValue);

	var paint = this;
	var maxPixels = this.FILL_MAX_PIXELS;
	var maxRects = this.FILL_MAX_RECTS;
	var getPixel = this.createLayerFillReader(layerState);
	var targetColor = getPixel(startX, startY);
	var targetAlpha = targetColor & 255;
	var visitedRows = {};
	var runsByRow = {};
	var pixelCount = 0;
	var matchesTarget = function matchesTarget(pixel) {
		return paint.pixelsMatchFill(pixel, targetColor, toleranceValue);
	};

	function limitedFill() {
		var result = paint.computeLimitedFill(layerState, startX, startY, clip, toleranceValue);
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
		if (ny < clipMinY || ny > clipMaxY) return;
		x1 = Math.max(x1, clipMinX);
		x2 = Math.min(x2, clipMaxX);
		var x = x1;
		while (x <= x2) {
			if (!matchesTarget(getPixel(x, ny))) {
				x++;
				continue;
			}
			if (isVisited(ny, x)) {
				x++;
				continue;
			}
			stack.push([x, ny]);
			while (x <= x2 && matchesTarget(getPixel(x, ny))) x++;
		}
	}

	while (stack.length) {
		var seed = stack.pop();
		var sx = seed[0], sy = seed[1];
		if (isVisited(sy, sx) || !matchesTarget(getPixel(sx, sy))) continue;

		var x1 = sx, x2 = sx;
		while (true) {
			if (x2 - x1 + 1 > maxPixels) return limitedFill();
			var nx = x1 - 1;
			if (nx < clipMinX) break;
			if (matchesTarget(getPixel(nx, sy)) && !isVisited(sy, nx)) x1 = nx;
			else break;
		}
		while (true) {
			if (x2 - x1 + 1 > maxPixels) return limitedFill();
			var nx = x2 + 1;
			if (nx > clipMaxX) break;
			if (matchesTarget(getPixel(nx, sy)) && !isVisited(sy, nx)) x2 = nx;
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

	if (targetAlpha === 0 && toleranceValue === 0) {
		var fringeRows = {};
		var fringeSeen = {};
		var fringeQueue = [];
		var fringeCount = 0;
		var fringeLeaked = false;
		var maxFringe = maxPixels - pixelCount;

		function addFringe(x, y) {
			if (fringeLeaked) return;
			if (x < clipMinX || x > clipMaxX || y < clipMinY || y > clipMaxY) return;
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

Paint.prototype.scheduleRedrawPublicDrawings = function scheduleRedrawPublicDrawings (layerFilter) {
	this._pendingPublicRedrawFilters = this._pendingPublicRedrawFilters || {};
	var key = (layerFilter === undefined || layerFilter === null) ? "*" : String(layerFilter);
	this._pendingPublicRedrawFilters[key] = layerFilter;
	if (this._publicRedrawFrame) return;
	this._publicRedrawFrame = requestAnimationFrame(function () {
		this._publicRedrawFrame = null;
		var filters = this._pendingPublicRedrawFilters || {};
		this._pendingPublicRedrawFilters = {};
		for (var filterKey in filters) {
			this.redrawPublicDrawings(filters[filterKey]);
		}
	}.bind(this));
};

Paint.prototype.redrawPublicDrawings = function redrawPublicDrawings (layerFilter) {
	if (typeof layerFilter !== "object" && layerFilter !== undefined && layerFilter !== null &&
	    !this.layerStates[layerFilter]) {
		layerFilter = undefined;
	}
	for (var layerIndex = 0; layerIndex < this.layerOrder.length; layerIndex++) {
		var state = this.layerStates[this.layerOrder[layerIndex]];
		if (!state || !this.matchesLayerFilter(layerFilter, state.id)) continue;
		this.restoreBaseSnapshots(state);
		state.public.clearAll();
	}
	this.drawIndexedPublicDrawings(layerFilter);
	this.reapplyIndexedBackgroundDrawings(layerFilter);
	this.reapplyActiveEraserPreviews(layerFilter);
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
	drawTiledCanvas(state.local);
	return canvas;
};

Paint.prototype.cloneSelectionRect = function cloneSelectionRect (rect) {
	if (!rect) return null;
	return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
};

Paint.prototype.normalizeSelectionRect = function normalizeSelectionRect (rect) {
	if (!rect) return null;
	return {
		x: Math.round(rect.x),
		y: Math.round(rect.y),
		width: Math.round(rect.width),
		height: Math.round(rect.height)
	};
};

Paint.prototype.validateSelectionRectSize = function validateSelectionRectSize (rect) {
	if (!rect || !isFinite(rect.x) || !isFinite(rect.y) || !isFinite(rect.width) || !isFinite(rect.height)) return "invalid";
	if (rect.width <= 0 || rect.height <= 0) return "invalid";
	if (Math.abs(rect.x) > 1000000000 || Math.abs(rect.y) > 1000000000) return "invalid";
	if (rect.width > this.MOVE_MAX_PIXELS || rect.height > this.MOVE_MAX_PIXELS || rect.width * rect.height > this.MOVE_MAX_PIXELS) return "too_large";
	return null;
};

Paint.prototype.selectionRectHasPixels = function selectionRectHasPixels (state, rect) {
	if (!state || !rect) return false;
	var canvas = this.renderLayerRectToCanvas(state, rect.x, rect.y, rect.width, rect.height);
	var data = canvas.getContext("2d").getImageData(0, 0, rect.width, rect.height).data;
	for (var k = 3; k < data.length; k += 4) {
		if (data[k] !== 0) return true;
	}
	return false;
};

Paint.prototype.captureSelectionPatch = function captureSelectionPatch (state, rect) {
	var sizeError = this.validateSelectionRectSize(rect);
	if (sizeError === "too_large") {
		return { error: "too_large", message: "This selection is too large to move or copy (maximum 500,000 pixels)." };
	}
	if (sizeError) return { error: "invalid", message: "The selected area is invalid." };

	var patchCanvas = this.renderLayerRectToCanvas(state, rect.x, rect.y, rect.width, rect.height);
	var patchData = patchCanvas.getContext("2d").getImageData(0, 0, rect.width, rect.height).data;
	var hasPixels = false;
	for (var k = 3; k < patchData.length; k += 4) {
		if (patchData[k] !== 0) {
			hasPixels = true;
			break;
		}
	}
	if (!hasPixels) return { error: "empty", message: "The selected area is empty." };

	var dataUrl;
	try {
		dataUrl = patchCanvas.toDataURL("image/png");
	} catch (e) {
		console.error("Could not capture move selection", e);
		return { error: "capture", message: "Could not capture the selected area." };
	}
	if (dataUrl.length > this.MOVE_MAX_IMAGE_CHARS) {
		return { error: "complex", message: "This selection is too complex to move or copy." };
	}

	this.registerPatchCanvas(dataUrl, patchCanvas);
	return { error: null, patchCanvas: patchCanvas, dataUrl: dataUrl };
};

Paint.prototype.dispatchSelectionChange = function dispatchSelectionChange () {
	this.dispatchEvent({ type: "selectionchange", state: this.getSelectionState() });
};

Paint.prototype.getSelectionState = function getSelectionState () {
	var rect = null;
	if (this.selectionTransform) rect = this.selectionTransform.preview;
	else if (this.selectionCreate && this.selectionCreate.previewRect) rect = this.selectionCreate.previewRect;
	else if (this.selection) rect = this.selection;
	if (!rect) {
		return {
			active: false,
			ready: false,
			creating: !!this.selectionCreate,
			transforming: !!this.selectionTransform,
			interacting: false,
			placing: !!this.movePlacement || !!this.imagePlacement,
			hidden: false
		};
	}

	var layerId = this.selection ? this.selection.layerId : this.activeLayerId;
	var hidden = !this.isLayerVisible(layerId);
	var creating = !!this.selectionCreate;
	var interacting = !!(this.selectionCreate && (this.selectionCreate.pointerDown || this.selectionCreate.moved));
	if (this.selectionTransform) interacting = true;
	return {
		active: true,
		ready: !creating && !this.selectionTransform && !!this.selection && this.selection.layerId === this.activeLayerId,
		creating: creating,
		transforming: !!this.selectionTransform,
		interacting: interacting,
		placing: !!this.movePlacement || !!this.imagePlacement,
		hidden: hidden,
		layerId: layerId,
		x: Math.round(rect.x),
		y: Math.round(rect.y),
		width: Math.round(rect.width),
		height: Math.round(rect.height),
		from: [Math.round(rect.x), Math.round(rect.y)],
		to: [Math.round(rect.x + rect.width), Math.round(rect.y + rect.height)]
	};
};

Paint.prototype.getSelectionClip = function getSelectionClip () {
	if (!this.selection) return null;
	if (this.selection.layerId !== this.activeLayerId) return null;
	if (!this.layerStates[this.selection.layerId]) return null;
	var rect = this.normalizeSelectionRect(this.selection);
	if (rect.width <= 0 || rect.height <= 0) return null;
	return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
};

Paint.prototype.normalizeClipRect = function normalizeClipRect (clip) {
	if (!clip || typeof clip !== "object") return null;
	if (typeof clip.x !== "number" || typeof clip.y !== "number" ||
	    typeof clip.width !== "number" || typeof clip.height !== "number") return null;
	if (!isFinite(clip.x) || !isFinite(clip.y) || !isFinite(clip.width) || !isFinite(clip.height)) return null;
	if (clip.width <= 0 || clip.height <= 0) return null;
	return { x: clip.x, y: clip.y, width: clip.width, height: clip.height };
};

Paint.prototype.applyWorldClip = function applyWorldClip (context, clip) {
	clip = this.normalizeClipRect(clip);
	if (!clip || !context) return false;
	context.beginPath();
	context.rect(clip.x, clip.y, clip.width, clip.height);
	context.clip();
	return true;
};

Paint.prototype.applyScreenClip = function applyScreenClip (context, clip) {
	clip = this.normalizeClipRect(clip);
	if (!clip || !context) return false;
	var view = this.public;
	context.beginPath();
	context.rect(
		(clip.x - view.leftTopX) * view.zoom,
		(clip.y - view.leftTopY) * view.zoom,
		clip.width * view.zoom,
		clip.height * view.zoom
	);
	context.clip();
	return true;
};

Paint.prototype.getSelectionScreenRect = function getSelectionScreenRect (rect) {
	var layerState = this.getActiveLayerState();
	if (!layerState || !rect) return null;
	var view = layerState.public;
	return {
		left: (rect.x - view.leftTopX) * view.zoom,
		top: (rect.y - view.leftTopY) * view.zoom,
		width: rect.width * view.zoom,
		height: rect.height * view.zoom
	};
};

Paint.prototype.getSelectionHandlePoints = function getSelectionHandlePoints (screenRect) {
	var left = screenRect.left, top = screenRect.top;
	var right = left + screenRect.width, bottom = top + screenRect.height;
	var cx = left + screenRect.width / 2, cy = top + screenRect.height / 2;
	return {
		nw: [left, top],
		n: [cx, top],
		ne: [right, top],
		e: [right, cy],
		se: [right, bottom],
		s: [cx, bottom],
		sw: [left, bottom],
		w: [left, cy]
	};
};

Paint.prototype.getSelectionHandleAtPoint = function getSelectionHandleAtPoint (screenPoint, screenRect, touch) {
	if (!screenPoint || !screenRect) return null;
	var handles = this.getSelectionHandlePoints(screenRect);
	var names = ["nw", "ne", "se", "sw", "n", "e", "s", "w"];
	var threshold = touch ? 18 : 10;
	var best = null, bestDistance = threshold * threshold;
	for (var k = 0; k < names.length; k++) {
		var point = handles[names[k]];
		var dx = screenPoint[0] - point[0];
		var dy = screenPoint[1] - point[1];
		var distance = dx * dx + dy * dy;
		if (distance <= bestDistance) {
			bestDistance = distance;
			best = names[k];
		}
	}
	return best;
};

Paint.prototype.getSelectionHandleCursor = function getSelectionHandleCursor (handle) {
	if (handle === "nw" || handle === "se") return "nwse-resize";
	if (handle === "ne" || handle === "sw") return "nesw-resize";
	if (handle === "n" || handle === "s") return "ns-resize";
	if (handle === "e" || handle === "w") return "ew-resize";
	return "cell";
};

Paint.prototype.getSelectionEventPoint = function getSelectionEventPoint (event) {
	if (!event || typeof event !== "object") return null;
	var clientX = typeof event.clientX === "number" ? event.clientX : (event.changedTouches && event.changedTouches[0] ? event.changedTouches[0].clientX : null);
	var clientY = typeof event.clientY === "number" ? event.clientY : (event.changedTouches && event.changedTouches[0] ? event.changedTouches[0].clientY : null);
	if (clientX === null || clientY === null || typeof clientX !== "number" || typeof clientY !== "number") return null;

	var canvas = this.effectsCanvas;
	var bounds = canvas.getBoundingClientRect();
	var point = [clientX - bounds.left, clientY - bounds.top];

	if (this.rotation !== 0 || this.scale[0] !== 1 || this.scale[1] !== 1) {
		var width = canvas.offsetWidth || canvas.width;
		var height = canvas.offsetHeight || canvas.height;
		point[0] -= width / 2;
		point[1] -= height / 2;
		point[0] *= this.scale[0];
		point[1] *= this.scale[1];
		var oldX = point[0];
		var cos = Math.cos(-this.rotation * Math.PI / 180);
		var sin = Math.sin(-this.rotation * Math.PI / 180);
		point[0] = point[0] * cos - point[1] * sin;
		point[1] = oldX * sin + point[1] * cos;
		point[0] += width / 2;
		point[1] += height / 2;
	}

	var layerState = this.getActiveLayerState();
	if (!layerState) return null;
	var view = layerState.local;
	return {
		screen: point,
		world: [
			view.leftTopX + point[0] / view.zoom,
			view.leftTopY + point[1] / view.zoom
		],
		zoom: view.zoom
	};
};

Paint.prototype.getSelectionRectFromPoints = function getSelectionRectFromPoints (start, end, square) {
	var x1 = Math.round(start[0]), y1 = Math.round(start[1]);
	var x2 = Math.round(end[0]), y2 = Math.round(end[1]);
	if (square) {
		var dx = x2 - x1, dy = y2 - y1;
		var size = Math.max(Math.abs(dx), Math.abs(dy));
		x2 = x1 + (dx < 0 ? -size : size);
		y2 = y1 + (dy < 0 ? -size : size);
	}
	return {
		x: Math.min(x1, x2),
		y: Math.min(y1, y2),
		width: Math.abs(x2 - x1),
		height: Math.abs(y2 - y1)
	};
};

Paint.prototype.drawSelectionOverlay = function drawSelectionOverlay (context, rect, options) {
	options = options || {};
	var layerState = this.getActiveLayerState();
	if (!layerState || !rect) return;
	var screenRect = this.getSelectionScreenRect(rect);
	if (!screenRect) return;
	var hidden = !!options.hidden;
	var accent = hidden ? "#b42318" : "#456789";
	var accentDark = hidden ? "#7a1a12" : "#233445";

	context.save();
	if (typeof context.setLineDash === "function") context.setLineDash([5, 4]);
	context.lineWidth = 4;
	context.strokeStyle = "rgba(255, 255, 255, 0.9)";
	context.strokeRect(screenRect.left + 0.5, screenRect.top + 0.5, screenRect.width, screenRect.height);
	context.lineWidth = 2;
	context.strokeStyle = accent;
	context.strokeRect(screenRect.left + 0.5, screenRect.top + 0.5, screenRect.width, screenRect.height);

	if (typeof context.setLineDash === "function") context.setLineDash([]);
	if (options.handles !== false && !options.creating) {
		var handles = this.getSelectionHandlePoints(screenRect);
		var size = 8;
		for (var name in handles) {
			if (!handles.hasOwnProperty(name)) continue;
			var point = handles[name];
			context.fillStyle = hidden ? "#fbe9e7" : "#ffffff";
			context.strokeStyle = accentDark;
			context.lineWidth = 1.5;
			context.fillRect(point[0] - size / 2, point[1] - size / 2, size, size);
			context.strokeRect(point[0] - size / 2 + 0.5, point[1] - size / 2 + 0.5, size - 1, size - 1);
		}
	}

	var badgeText = Math.round(rect.width) + " x " + Math.round(rect.height) +
		" @ " + Math.round(rect.x) + ", " + Math.round(rect.y);
	if (hidden) badgeText += " - Hidden layer";
	context.font = "600 12px 'Noto Sans', sans-serif";
	var textWidth = context.measureText(badgeText).width;
	var padX = 6, padY = 4, badgeHeight = 20;
	var badgeWidth = Math.ceil(textWidth) + padX * 2;
	var canvasWidth = this.effectsCanvas.width;
	var canvasHeight = this.effectsCanvas.height;
	var badgeX = screenRect.left;
	var badgeY = screenRect.top - badgeHeight - 5;
	if (badgeY < 3) badgeY = screenRect.top + 5;
	if (badgeY + badgeHeight > canvasHeight - 3) badgeY = Math.max(3, canvasHeight - badgeHeight - 3);
	if (badgeX + badgeWidth > canvasWidth - 3) badgeX = canvasWidth - badgeWidth - 3;
	if (badgeX < 3) badgeX = 3;
	context.fillStyle = hidden ? "rgba(122, 26, 18, 0.92)" : "rgba(27, 39, 51, 0.9)";
	context.fillRect(badgeX, badgeY, badgeWidth, badgeHeight);
	context.fillStyle = "#ffffff";
	context.textBaseline = "middle";
	context.fillText(badgeText, badgeX + padX, badgeY + badgeHeight / 2 + 0.5);
	context.restore();
};

Paint.prototype.renderSelectionScene = function renderSelectionScene () {
	if (this.current_tool !== "select") return;
	if (this.imagePlacement || this.movePlacement) return;
	var context = this.effectsCanvasCtx;
	if (!context) return;
	context.clearRect(0, 0, this.effectsCanvas.width, this.effectsCanvas.height);
	var layerState = this.getActiveLayerState();
	if (!layerState) return;

	if (this.selectionTransform) {
		var transform = this.selectionTransform;
		var sourceScreen = this.getSelectionScreenRect(transform.source);
		var previewScreen = this.getSelectionScreenRect(transform.preview);
		if (transform.mode === "move" && sourceScreen) {
			context.save();
			if (typeof context.setLineDash === "function") context.setLineDash([5, 4]);
			context.lineWidth = 2;
			context.strokeStyle = "rgba(69, 103, 137, 0.9)";
			context.strokeRect(sourceScreen.left + 0.5, sourceScreen.top + 0.5, sourceScreen.width, sourceScreen.height);
			context.restore();
		}
		if (previewScreen) {
			context.save();
			context.globalAlpha = 0.78;
			context.imageSmoothingEnabled = false;
			context.drawImage(transform.patchCanvas, previewScreen.left, previewScreen.top, previewScreen.width, previewScreen.height);
			context.restore();
		}
		this.drawSelectionOverlay(context, transform.preview, {
			hidden: !this.isLayerVisible(transform.layerId)
		});
		return;
	}

	if (this.selectionCreate) {
		if (this.selectionCreate.previewRect) {
			this.drawSelectionOverlay(context, this.selectionCreate.previewRect, {
				creating: true,
				handles: false,
				hidden: !this.isActiveLayerVisible()
			});
		}
		return;
	}

	if (this.selection) {
		this.drawSelectionOverlay(context, this.selection, {
			hidden: !this.isLayerVisible(this.selection.layerId)
		});
	}
};

Paint.prototype.refreshSelectionOverlay = function refreshSelectionOverlay () {
	if (this.current_tool !== "select") return;
	if (this.imagePlacement) {
		this.drawImagePlacementPreview();
	} else if (this.movePlacement) {
		this.drawMovePlacementPreview();
	} else {
		this.renderSelectionScene();
	}
};

Paint.prototype.startSelectionWindowTracking = function startSelectionWindowTracking () {
	if (this.selectionWindowHandlers) return;
	var paint = this;
	var onMove = function (event) {
		if (event === paint._lastSelectionEventHandled) return;
		if (!paint.selectionCreate && !paint.selectionTransform) return;
		if (event.type === "touchmove" && event.cancelable) event.preventDefault();
		paint.handleSelectToolEvent(event);
	};
	var onUp = function (event) {
		if (event === paint._lastSelectionEventHandled) return;
		if (!paint.selectionCreate && !paint.selectionTransform) return;
		paint.handleSelectToolEvent(event);
	};
	this.selectionWindowHandlers = { onMove: onMove, onUp: onUp };
	window.addEventListener("mousemove", onMove);
	window.addEventListener("touchmove", onMove, { passive: false });
	window.addEventListener("mouseup", onUp);
	window.addEventListener("touchend", onUp);
	window.addEventListener("touchcancel", onUp);
};

Paint.prototype.stopSelectionWindowTracking = function stopSelectionWindowTracking () {
	if (!this.selectionWindowHandlers) return;
	window.removeEventListener("mousemove", this.selectionWindowHandlers.onMove);
	window.removeEventListener("touchmove", this.selectionWindowHandlers.onMove);
	window.removeEventListener("mouseup", this.selectionWindowHandlers.onUp);
	window.removeEventListener("touchend", this.selectionWindowHandlers.onUp);
	window.removeEventListener("touchcancel", this.selectionWindowHandlers.onUp);
	this.selectionWindowHandlers = null;
};

Paint.prototype.cancelSelectionCreate = function cancelSelectionCreate () {
	this.selectionCreate = null;
	this.stopSelectionWindowTracking();
	if (this.current_tool === "select") {
		this.effectsCanvas.style.cursor = "cell";
		this.renderSelectionScene();
		this.dispatchSelectionChange();
	}
};

Paint.prototype.cancelSelectionTransform = function cancelSelectionTransform () {
	this.selectionTransform = null;
	this.stopSelectionWindowTracking();
	if (this.current_tool === "select") {
		this.effectsCanvas.style.cursor = "cell";
		this.renderSelectionScene();
		this.dispatchSelectionChange();
	}
};

Paint.prototype.clearSelection = function clearSelection () {
	if (this.movePlacement) this.cancelMovePlacement();
	if (this.imagePlacement) this.cancelImagePlacement();
	this.selectionCreate = null;
	this.selectionTransform = null;
	this.selection = null;
	this.stopSelectionWindowTracking();
	if (this.current_tool === "select") {
		this.effectsCanvas.style.cursor = "cell";
		this.renderSelectionScene();
		this.dispatchSelectionChange();
	} else {
		this.dispatchSelectionChange();
	}
};

Paint.prototype.handleSelectionCancel = function handleSelectionCancel () {
	if (this.selectionTransform) {
		this.cancelSelectionTransform();
		return true;
	}
	if (this.selectionCreate) {
		this.cancelSelectionCreate();
		return true;
	}
	if (this.selection) {
		this.clearSelection();
		return true;
	}
	return false;
};

Paint.prototype.startSelectionMoveDrag = function startSelectionMoveDrag (event, point) {
	var layerState = this.getActiveLayerState();
	var selection = this.selection;
	if (!layerState || !selection || selection.layerId !== this.activeLayerId) return false;
	if (!this.isActiveLayerVisible()) {
		this.dispatchEvent({ type: "moveerror", message: "This layer is hidden. Show it or choose another layer to move from." });
		return false;
	}
	var captured = this.captureSelectionPatch(layerState, selection);
	if (captured.error) {
		this.dispatchEvent({ type: "moveerror", message: captured.message });
		return false;
	}
	var mode = event && event.altKey ? "copy" : "move";
	var source = this.cloneSelectionRect(selection);
	this.selectionTransform = {
		type: "move",
		mode: mode,
		layerId: this.activeLayerId,
		state: layerState,
		source: source,
		preview: this.cloneSelectionRect(source),
		originalSelection: this.cloneSelectionRect(source),
		patchCanvas: captured.patchCanvas,
		dataUrl: captured.dataUrl,
		pointerDown: true,
		pointerMoved: false,
		startWorld: [point.world[0], point.world[1]],
		startScreen: [point.screen[0], point.screen[1]],
		handle: null
	};
	this.startSelectionWindowTracking();
	this.effectsCanvas.style.cursor = mode === "copy" ? "copy" : "move";
	this.renderSelectionScene();
	this.dispatchSelectionChange();
	return true;
};

Paint.prototype.startSelectionResize = function startSelectionResize (event, point, handle) {
	var layerState = this.getActiveLayerState();
	var selection = this.selection;
	if (!layerState || !selection || selection.layerId !== this.activeLayerId) return false;
	if (!this.isActiveLayerVisible()) {
		this.dispatchEvent({ type: "moveerror", message: "This layer is hidden. Show it or choose another layer to move from." });
		return false;
	}
	var captured = this.captureSelectionPatch(layerState, selection);
	if (captured.error) {
		this.dispatchEvent({ type: "moveerror", message: captured.message });
		return false;
	}
	var mode = event && event.altKey ? "copy" : "move";
	var source = this.cloneSelectionRect(selection);
	this.selectionTransform = {
		type: "resize",
		mode: mode,
		layerId: this.activeLayerId,
		state: layerState,
		source: source,
		preview: this.cloneSelectionRect(source),
		originalSelection: this.cloneSelectionRect(source),
		patchCanvas: captured.patchCanvas,
		dataUrl: captured.dataUrl,
		pointerDown: true,
		pointerMoved: false,
		startWorld: [point.world[0], point.world[1]],
		startScreen: [point.screen[0], point.screen[1]],
		handle: handle
	};
	this.startSelectionWindowTracking();
	this.effectsCanvas.style.cursor = this.getSelectionHandleCursor(handle);
	this.renderSelectionScene();
	this.dispatchSelectionChange();
	return true;
};

Paint.prototype.updateSelectionTransformPreview = function updateSelectionTransformPreview (event) {
	var transform = this.selectionTransform;
	if (!transform) return;
	var point = this.getSelectionEventPoint(event);
	if (!point) return;

	if (!transform.pointerMoved && transform.startScreen) {
		var screenDx = point.screen[0] - transform.startScreen[0];
		var screenDy = point.screen[1] - transform.startScreen[1];
		if (screenDx * screenDx + screenDy * screenDy > 9) transform.pointerMoved = true;
	}

	var dx = Math.round(point.world[0] - transform.startWorld[0]);
	var dy = Math.round(point.world[1] - transform.startWorld[1]);

	if (transform.type === "move") {
		transform.preview = {
			x: transform.source.x + dx,
			y: transform.source.y + dy,
			width: transform.source.width,
			height: transform.source.height
		};
	} else {
		var source = transform.originalSelection;
		var left = source.x, top = source.y;
		var right = source.x + source.width, bottom = source.y + source.height;
		var handle = transform.handle;
		if (handle.indexOf("w") !== -1) left = source.x + dx;
		if (handle.indexOf("e") !== -1) right = source.x + source.width + dx;
		if (handle.indexOf("n") !== -1) top = source.y + dy;
		if (handle.indexOf("s") !== -1) bottom = source.y + source.height + dy;

		if (right <= left) {
			if (handle.indexOf("w") !== -1) left = right - 1;
			else right = left + 1;
		}
		if (bottom <= top) {
			if (handle.indexOf("n") !== -1) top = bottom - 1;
			else bottom = top + 1;
		}
		var width = right - left, height = bottom - top;
		var bothAxes = handle.length === 2;
		var shift = !!(event && event.shiftKey) || !!this.keyMap[16];

		if (shift && bothAxes) {
			var anchorX = handle.indexOf("e") !== -1 ? source.x : source.x + source.width;
			var anchorY = handle.indexOf("s") !== -1 ? source.y : source.y + source.height;
			var rawW = Math.abs((handle.indexOf("e") !== -1 ? right : left) - anchorX);
			var rawH = Math.abs((handle.indexOf("s") !== -1 ? bottom : top) - anchorY);
			rawW = Math.max(1, rawW);
			rawH = Math.max(1, rawH);
			var ratioW = rawW / source.width;
			var ratioH = rawH / source.height;
			var scale = Math.abs(ratioW - 1) >= Math.abs(ratioH - 1) ? ratioW : ratioH;
			if (!isFinite(scale) || scale <= 0) scale = 0.01;
			var maxScale = Math.sqrt(this.MOVE_MAX_PIXELS / (source.width * source.height));
			if (scale > maxScale) scale = maxScale;
			width = Math.max(1, Math.round(source.width * scale));
			height = Math.max(1, Math.round(source.height * scale));
			while (width * height > this.MOVE_MAX_PIXELS) {
				if (width >= height) width--;
				else height--;
			}
			if (handle.indexOf("e") !== -1) {
				left = anchorX;
				right = left + width;
			} else {
				right = anchorX;
				left = right - width;
			}
			if (handle.indexOf("s") !== -1) {
				top = anchorY;
				bottom = top + height;
			} else {
				bottom = anchorY;
				top = bottom - height;
			}
		} else if (width * height > this.MOVE_MAX_PIXELS) {
			if (bothAxes) {
				var areaScale = Math.sqrt(this.MOVE_MAX_PIXELS / (width * height));
				var maxW = Math.max(1, Math.floor(width * areaScale));
				var maxH = Math.max(1, Math.floor(height * areaScale));
				while (maxW * maxH > this.MOVE_MAX_PIXELS) {
					if (maxW >= maxH) maxW--;
					else maxH--;
				}
				var fixedX = handle.indexOf("e") !== -1 ? left : right;
				var fixedY = handle.indexOf("s") !== -1 ? top : bottom;
				if (handle.indexOf("e") !== -1) {
					left = fixedX;
					right = left + maxW;
				} else {
					right = fixedX;
					left = right - maxW;
				}
				if (handle.indexOf("s") !== -1) {
					top = fixedY;
					bottom = top + maxH;
				} else {
					bottom = fixedY;
					top = bottom - maxH;
				}
			} else if (handle === "e" || handle === "w") {
				width = Math.max(1, Math.floor(this.MOVE_MAX_PIXELS / height));
				if (handle === "e") right = left + width;
				else left = right - width;
			} else {
				height = Math.max(1, Math.floor(this.MOVE_MAX_PIXELS / width));
				if (handle === "s") bottom = top + height;
				else top = bottom - height;
			}
		}
		transform.preview = { x: left, y: top, width: right - left, height: bottom - top };
	}

	this.effectsCanvas.style.cursor = transform.type === "move"
		? (transform.mode === "copy" ? "copy" : "move")
		: this.getSelectionHandleCursor(transform.handle);
	this.renderSelectionScene();
};

Paint.prototype.finishSelectionTransform = function finishSelectionTransform () {
	var transform = this.selectionTransform;
	if (!transform) return;
	this.stopSelectionWindowTracking();
	var rect = this.normalizeSelectionRect(transform.preview);
	var source = transform.source;
	var changed = rect.x !== source.x || rect.y !== source.y || rect.width !== source.width || rect.height !== source.height;
	transform.pointerDown = false;
	if (!transform.pointerMoved || !changed || rect.width <= 0 || rect.height <= 0) {
		this.selectionTransform = null;
		this.effectsCanvas.style.cursor = "cell";
		this.renderSelectionScene();
		this.dispatchSelectionChange();
		return;
	}

	var drawing = {
		type: "move",
		mode: transform.mode,
		x: rect.x,
		y: rect.y,
		width: rect.width,
		height: rect.height,
		image: transform.dataUrl,
		layer: transform.layerId,
		size: 0
	};
	if (transform.mode === "move") {
		drawing.cutX = source.x;
		drawing.cutY = source.y;
		drawing.cutWidth = source.width;
		drawing.cutHeight = source.height;
	}

	this.selectionTransform = null;
	this.selection = {
		layerId: transform.layerId,
		x: rect.x,
		y: rect.y,
		width: rect.width,
		height: rect.height
	};
	this.effectsCanvas.style.cursor = "cell";
	this.addUserDrawing(drawing);
	this.renderSelectionScene();
	this.dispatchSelectionChange();
};

Paint.prototype.finishSelectionCreate = function finishSelectionCreate (rect) {
	this.selectionCreate = null;
	this.selectionTransform = null;
	this.stopSelectionWindowTracking();
	if (rect && rect.width > 0 && rect.height > 0) {
		this.selection = {
			layerId: this.activeLayerId,
			x: rect.x,
			y: rect.y,
			width: rect.width,
			height: rect.height
		};
	} else {
		this.selection = null;
	}
	this.effectsCanvas.style.cursor = "cell";
	this.renderSelectionScene();
	this.dispatchSelectionChange();
};

Paint.prototype.deleteSelection = function deleteSelection () {
	var selection = this.selection;
	if (!selection) return false;
	if (this.selectionTransform || this.selectionCreate || this.movePlacement || this.imagePlacement) return false;
	var layerState = this.layerStates[selection.layerId];
	if (!layerState || selection.layerId !== this.activeLayerId) {
		this.clearSelection();
		return false;
	}
	if (!this.isActiveLayerVisible()) {
		this.dispatchEvent({ type: "moveerror", message: "This layer is hidden. Show it or choose another layer to move from." });
		return false;
	}
	var sizeError = this.validateSelectionRectSize(selection);
	if (sizeError === "too_large") {
		this.dispatchEvent({ type: "moveerror", message: "This selection is too large to delete (maximum 500,000 pixels)." });
		return false;
	}
	if (sizeError) return false;
	if (!this.selectionRectHasPixels(layerState, selection)) {
		this.dispatchEvent({ type: "moveerror", message: "The selected area is empty." });
		return false;
	}

	var tinyCanvas = document.createElement("canvas");
	tinyCanvas.width = 1;
	tinyCanvas.height = 1;
	var transparentImage = tinyCanvas.toDataURL("image/png");
	var rect = this.normalizeSelectionRect(selection);
	var drawing = {
		type: "move",
		mode: "move",
		x: rect.x,
		y: rect.y,
		width: rect.width,
		height: rect.height,
		image: transparentImage,
		layer: selection.layerId,
		size: 0,
		cutX: rect.x,
		cutY: rect.y,
		cutWidth: rect.width,
		cutHeight: rect.height
	};
	this.addUserDrawing(drawing);
	this.renderSelectionScene();
	this.dispatchSelectionChange();
	return true;
};

Paint.prototype.fillSelection = function fillSelection () {
	var selection = this.selection;
	if (!selection) return false;
	if (this.selectionTransform || this.selectionCreate || this.movePlacement || this.imagePlacement) return false;
	var layerState = this.layerStates[selection.layerId];
	if (!layerState || selection.layerId !== this.activeLayerId) {
		this.clearSelection();
		return false;
	}
	if (!this.isActiveLayerVisible()) {
		this.dispatchEvent({ type: "fillerror", message: "This layer is hidden. Show it or choose another layer to fill." });
		return false;
	}
	var rect = this.normalizeSelectionRect(selection);
	var area = rect.width * rect.height;
	if (rect.width > this.FILL_MAX_PIXELS || rect.height > this.FILL_MAX_PIXELS || area > this.FILL_MAX_PIXELS) {
		this.dispatchEvent({ type: "fillerror", message: "This selection is too large to fill (maximum 500,000 pixels)." });
		return false;
	}
	if (area <= 0) return false;

	var drawing = {
		type: "fill",
		color: this.getFillColor(),
		rects: [[rect.x, rect.y, rect.width, rect.height]],
		pixelCount: area,
		behind: false,
		x: rect.x,
		y: rect.y,
		x1: rect.x + rect.width - 1,
		y1: rect.y + rect.height - 1,
		size: 0,
		layer: selection.layerId,
		clip: this.getSelectionClip()
	};
	if (area >= this.FILL_WARNING_THRESHOLD) {
		this.dispatchEvent({
			type: "fillwarning",
			drawing: drawing,
			pixelCount: area,
			inkUsage: area,
			truncated: false,
			limit: this.FILL_MAX_PIXELS,
			confirm: this.applyFillDrawing.bind(this, drawing, layerState)
		});
	} else {
		this.applyFillDrawing(drawing, layerState);
	}
	return true;
};

Paint.prototype.nudgeSelection = function nudgeSelection (dx, dy) {
	var selection = this.selection;
	if (!selection || this.current_tool !== "select") return false;
	if (this.selectionTransform || this.selectionCreate || this.movePlacement || this.imagePlacement) return false;
	var layerState = this.layerStates[selection.layerId];
	if (!layerState || selection.layerId !== this.activeLayerId) {
		this.clearSelection();
		return false;
	}
	if (!this.isActiveLayerVisible()) {
		this.dispatchEvent({ type: "moveerror", message: "This layer is hidden. Show it or choose another layer to move from." });
		return false;
	}
	var captured = this.captureSelectionPatch(layerState, selection);
	if (captured.error) {
		this.dispatchEvent({ type: "moveerror", message: captured.message });
		return false;
	}
	var source = this.normalizeSelectionRect(selection);
	var dest = { x: source.x + dx, y: source.y + dy, width: source.width, height: source.height };
	if (Math.abs(dest.x) > 1000000000 || Math.abs(dest.y) > 1000000000) return false;
	var drawing = {
		type: "move",
		mode: "move",
		x: dest.x,
		y: dest.y,
		width: dest.width,
		height: dest.height,
		image: captured.dataUrl,
		layer: selection.layerId,
		size: 0,
		cutX: source.x,
		cutY: source.y,
		cutWidth: source.width,
		cutHeight: source.height
	};
	this.addUserDrawing(drawing);
	this.selection = {
		layerId: selection.layerId,
		x: dest.x,
		y: dest.y,
		width: dest.width,
		height: dest.height
	};
	this.renderSelectionScene();
	this.dispatchSelectionChange();
	return true;
};

Paint.prototype.handleSelectToolEvent = function handleSelectToolEvent (event) {
	if (!event || typeof event !== "object") return;
	this._lastSelectionEventHandled = event;
	var type = event.type;
	if (!type || type === "mouseleave" || type === "contextmenu") return;
	var isTouch = type.indexOf("touch") === 0;
	var isStart = type === "mousedown" || type === "touchstart";
	var isMove = type === "mousemove" || type === "touchmove";
	var isEnd = type === "mouseup" || type === "touchend" || type === "touchcancel";

	if (isStart && type === "mousedown" && event.button === 2) {
		this.handleSelectionCancel();
		return;
	}
	if (isStart && type === "mousedown" && event.button !== 0) return;
	if (isEnd && type === "mouseup" && event.button === 2) return;

	var point = this.getSelectionEventPoint(event);
	if (!point) return;

	if (this.selectionTransform) {
		if (isMove) this.updateSelectionTransformPreview(event);
		else if (isEnd) this.finishSelectionTransform();
		return;
	}

	if (this.selectionCreate) {
		var create = this.selectionCreate;
		var square = !!(event.shiftKey || this.keyMap[16]);
		if (isMove) {
			create.previewRect = this.getSelectionRectFromPoints(create.startWorld, point.world, square);
			if (create.previewRect.width <= 0 || create.previewRect.height <= 0) create.previewRect = null;
			this.effectsCanvas.style.cursor = "crosshair";
			this.renderSelectionScene();
			return;
		}
		if (isStart) {
			if (!create.pointerDown) {
				create.pointerDown = true;
				this.startSelectionWindowTracking();
				create.previewRect = this.getSelectionRectFromPoints(create.startWorld, point.world, square);
				if (create.previewRect.width <= 0 || create.previewRect.height <= 0) create.previewRect = null;
				this.renderSelectionScene();
			}
			return;
		}
		if (isEnd) {
			if (!create.pointerDown) return;
			create.pointerDown = false;
			var previewRect = this.getSelectionRectFromPoints(create.startWorld, point.world, square);
			var screenDx = point.screen[0] - create.startScreen[0];
			var screenDy = point.screen[1] - create.startScreen[1];
			if (screenDx * screenDx + screenDy * screenDy <= 9) {
				create.previewRect = null;
				this.stopSelectionWindowTracking();
				this.renderSelectionScene();
				return;
			}
			if (previewRect.width > 0 && previewRect.height > 0) {
				this.finishSelectionCreate(previewRect);
			} else {
				create.previewRect = null;
				this.stopSelectionWindowTracking();
				this.renderSelectionScene();
			}
			return;
		}
		return;
	}

	if (isMove) {
		if (!this.selection) {
			this.effectsCanvas.style.cursor = "cell";
			return;
		}
		var selectionScreen = this.getSelectionScreenRect(this.selection);
		var hidden = !this.isActiveLayerVisible();
		var hoverHandle = this.getSelectionHandleAtPoint(point.screen, selectionScreen, isTouch);
		if (hoverHandle) {
			this.effectsCanvas.style.cursor = hidden ? "not-allowed" : this.getSelectionHandleCursor(hoverHandle);
		} else if (selectionScreen && point.screen[0] >= selectionScreen.left &&
		           point.screen[0] <= selectionScreen.left + selectionScreen.width &&
		           point.screen[1] >= selectionScreen.top &&
		           point.screen[1] <= selectionScreen.top + selectionScreen.height) {
			this.effectsCanvas.style.cursor = hidden ? "not-allowed" : "move";
		} else {
			this.effectsCanvas.style.cursor = "cell";
		}
		return;
	}

	if (isStart) {
		if (this.selection) {
			var currentScreen = this.getSelectionScreenRect(this.selection);
			var layerHidden = !this.isActiveLayerVisible();
			var handle = this.getSelectionHandleAtPoint(point.screen, currentScreen, isTouch);
			var inside = currentScreen && point.screen[0] >= currentScreen.left &&
				point.screen[0] <= currentScreen.left + currentScreen.width &&
				point.screen[1] >= currentScreen.top &&
				point.screen[1] <= currentScreen.top + currentScreen.height;
			if (handle) {
				if (layerHidden) {
					this.dispatchEvent({ type: "moveerror", message: "This layer is hidden. Show it or choose another layer to move from." });
					return;
				}
				this.startSelectionResize(event, point, handle);
				return;
			}
			if (inside) {
				if (layerHidden) {
					this.dispatchEvent({ type: "moveerror", message: "This layer is hidden. Show it or choose another layer to move from." });
					return;
				}
				this.startSelectionMoveDrag(event, point);
				return;
			}
		}
		this.selectionTransform = null;
		this.selection = null;
		this.selectionCreate = {
			startWorld: [point.world[0], point.world[1]],
			startScreen: [point.screen[0], point.screen[1]],
			pointerDown: true,
			previewRect: null,
			moved: false
		};
		this.startSelectionWindowTracking();
		this.effectsCanvas.style.cursor = "crosshair";
		this.renderSelectionScene();
		this.dispatchSelectionChange();
		return;
	}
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
	var rect = { x: x, y: y, width: width, height: height };
	var captured = this.captureSelectionPatch(state, rect);
	if (captured.error) {
		this.dispatchEvent({ type: "moveerror", message: captured.message });
		return false;
	}

	if (!this.selection || this.selection.layerId !== this.activeLayerId ||
	    this.selection.x !== x || this.selection.y !== y ||
	    this.selection.width !== width || this.selection.height !== height) {
		this.selection = {
			layerId: this.activeLayerId,
			x: x,
			y: y,
			width: width,
			height: height
		};
	}
	this.selectionCreate = null;
	this.selectionTransform = null;
	this.stopSelectionWindowTracking();
	this.movePlacement = {
		mode: mode,
		layerId: this.activeLayerId,
		state: state,
		from: rect,
		patchCanvas: captured.patchCanvas,
		dataUrl: captured.dataUrl,
		previewX: x,
		previewY: y
	};
	this.effectsCanvas.style.cursor = "move";
	this.drawMovePlacementPreview();
	this.dispatchSelectionChange();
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
	this.effectsCanvas.style.cursor = this.current_tool === "select" ? "cell" : "";
	this.selection = {
		layerId: placement.layerId,
		x: placement.previewX,
		y: placement.previewY,
		width: placement.from.width,
		height: placement.from.height
	};
	this.addUserDrawing(drawing);
	if (this.current_tool === "select") this.renderSelectionScene();
	this.dispatchSelectionChange();
	this.dispatchEvent({ type: "cursorstatechange" });
};

Paint.prototype.cancelMovePlacement = function cancelMovePlacement () {
	if (!this.movePlacement) return;
	this.movePlacement = null;
	this.effectsCanvasCtx.clearRect(0, 0, this.effectsCanvas.width, this.effectsCanvas.height);
	this.effectsCanvas.style.cursor = this.current_tool === "select" ? "cell" : "";
	if (this.current_tool === "select") this.renderSelectionScene();
	this.dispatchSelectionChange();
	this.dispatchEvent({ type: "cursorstatechange" });
};

Paint.prototype.drawMoveDrawing = function drawMoveDrawing (context, drawing, tiledCanvas) {
	if (!drawing) return;

	var cut = drawing.mode === "move" &&
		typeof drawing.cutX === "number" && typeof drawing.cutY === "number" &&
		typeof drawing.cutWidth === "number" && typeof drawing.cutHeight === "number" &&
		drawing.cutWidth > 0 && drawing.cutHeight > 0;
	var image = drawing.image ? this.getPatchImage(drawing.image, function () {
		this.scheduleRedrawPublicDrawings(drawing.layer);
	}.bind(this)) : null;

	if (!cut && !image) return;

	var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
	var drew = false;

	context.save();
	if (drawing.clip) this.applyWorldClip(context, drawing.clip);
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
	context.restore();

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

	this.selectionCreate = null;
	this.selectionTransform = null;
	this.stopSelectionWindowTracking();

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
	this.dispatchSelectionChange();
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
	var selectionClip = this.getSelectionClip();
	if (selectionClip) this.applyScreenClip(ctx, selectionClip);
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
	if (this.current_tool === "select") this.renderSelectionScene();
	this.dispatchSelectionChange();
	this.dispatchEvent({ type: "cursorstatechange" });
};

Paint.prototype.cancelImagePlacement = function cancelImagePlacement () {
	if (!this.imagePlacement) return;
	this.imagePlacement = null;
	this.effectsCanvasCtx.clearRect(0, 0, this.effectsCanvas.width, this.effectsCanvas.height);
	this.effectsCanvas.style.cursor = "";
	if (this.current_tool === "select") this.renderSelectionScene();
	this.dispatchSelectionChange();
	this.dispatchEvent({ type: "cursorstatechange" });
};

Paint.prototype.drawImageDrawing = function drawImageDrawing (context, drawing, tiledCanvas) {
	if (!drawing || !drawing.image) return;
	if (typeof drawing.x !== "number" || typeof drawing.y !== "number" ||
	    typeof drawing.width !== "number" || typeof drawing.height !== "number" ||
	    drawing.width <= 0 || drawing.height <= 0) return;

	var image = this.getPatchImage(drawing.image, function () {
		this.scheduleRedrawPublicDrawings(drawing.layer);
	}.bind(this));
	if (!image) return;

	context.save();
	if (drawing.clip) this.applyWorldClip(context, drawing.clip);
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
		ctx.save();
		if (path.clip) this.applyWorldClip(ctx, path.clip);
		this.drawPressurePath(ctx, path, function (point) {
			return [point[0], point[1] + this.FIX_CANVAS_PIXEL_SIZE];
		}.bind(this), 1);
		ctx.restore();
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
		if (path.clip) this.applyWorldClip(ctx, path.clip);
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
	if (path.clip) this.applyWorldClip(ctx, path.clip);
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
	if (path.symmetry) {
		var symmetricCopies = this.getSymmetryDrawingCopies(path);
		for (var sc = 0; sc < symmetricCopies.length; sc++) {
			symmetricCopies[sc].symmetry = null;
			this.drawPath(symmetricCopies[sc], ctx, tiledCanvas);
		}
		return;
	}

	if (tiledCanvas) {
		this.drawPathTiledCanvas(path, ctx, tiledCanvas);
		return;
	}

	if (this.hasPressurePoints(path)) {
		ctx.save();
		if (path.clip) this.applyScreenClip(ctx, path.clip);
		this.drawPressurePath(ctx, path, function (point) {
			return [
				(point[0] - this.public.leftTopX) * this.public.zoom,
				(point[1] - this.public.leftTopY) * this.public.zoom + this.FIX_CANVAS_PIXEL_SIZE
			];
		}.bind(this), this.public.zoom);
		ctx.restore();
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

		ctx.save();
		if (path.clip) this.applyScreenClip(ctx, path.clip);
		if (path.captype == "square") {
			ctx.fillRect(pointX - radius, pointY - radius, radius * 2, radius * 2);
		} else {
			ctx.beginPath();
			ctx.arc(pointX, pointY, radius, 0, 2 * Math.PI, false);
			ctx.fill();
		}
		ctx.restore();
		return;
	}

	// Start on the first point
	ctx.save();
	if (path.clip) this.applyScreenClip(ctx, path.clip);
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
	ctx.restore();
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
	if (index === -1) return;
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
	this.indexPublicDrawing(drawing);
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

	this.rebuildPublicDrawingIndexes();
	for (var layerIndex = 0; layerIndex < this.layerOrder.length; layerIndex++) {
		var state = this.layerStates[this.layerOrder[layerIndex]];
		if (!state) continue;
		this.restoreBaseSnapshots(state);
		state.public.clearAll();
	}
	this.drawIndexedPublicDrawings();
	this.reapplyIndexedBackgroundDrawings();
	this.reapplyActiveEraserPreviews();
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
	if (this.paths[id] && this.paths[id] !== props) {
		var oldPath = this.paths[id];
		if (oldPath.erase) this.discardEraserPreviewAndRebuild(oldPath);
	}
	props.layer = this.resolveLayerId(props.layer);
	this.paths[id] = props;
	this.paths[id].points = this.paths[id].points || [];
	if (this.paths[id].erase && this.paths[id].points.length) this.updateEraserPreview(this.paths[id]);
	this.redrawPaths();
	this.redrawFrames();
};

Paint.prototype.addPathPoint = function addPathPoint (id, point) {
	if (!this.paths[id]) {
		console.error("Path ", id, " not known. Can't add point.");
		return;
	}

	this.paths[id].points.push(point);
	if (this.paths[id].erase) this.updateEraserPreview(this.paths[id]);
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
		this.commitEraserPreview(this.paths[id], layerState);
	} else {
		this.drawPath(this.paths[id], layerState.public.context, layerState.public);
	}
	this.publicdrawings.push(this.paths[id]);
	this.indexPublicDrawing(this.paths[id]);
	this.removePath(id);
};

Paint.prototype.removePath = function removePath (id) {
	var path = this.paths[id];
	if (path && path.erase && this.getEraserPreviewState(path)) {
		this.discardEraserPreviewAndRebuild(path);
	}
	delete this.paths[id];
	this.redrawPaths();
};

// Remove the given point of the given path
// Returns true if removed, false if not
Paint.prototype.removePathPoint = function removePathPoint (id, point) {
	var path = this.paths[id];
	if (!path || !Array.isArray(path.points)) return false;

	for (var k = path.points.length - 1; k >= 0; k--) {
		if (path.points[k] == point) {
			path.points.splice(k, 1);
			if (path.erase) {
				var state = this.getEraserPreviewState(path);
				if (state && state.appliedPointCount > path.points.length) {
					this.restartEraserPreview(path);
				}
			}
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
	if (!drawing.symmetry && this.symmetryMode !== "off" &&
	    (drawing.type === "line" || drawing.type === "shape" || drawing.type === "gradient" || drawing.type === "text")) {
		drawing.symmetry = this.getActiveSymmetry();
	}
	if (drawing.type !== "move" && typeof drawing.clip === "undefined") {
		var selectionClip = this.getSelectionClip();
		if (selectionClip) drawing.clip = selectionClip;
	}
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
	var path = {
		type: "path",
        captype: captype,
		color: erase ? tinycolor("#000000") : this.current_color,
		size: this.current_size,
		layer: this.activeLayerId,
		erase: erase
	};
	if (this.symmetryMode !== "off") path.symmetry = this.getActiveSymmetry();
	var selectionClip = this.getSelectionClip();
	if (selectionClip) path.clip = selectionClip;
	this.localUserPaths.push(path);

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

	if (lastPath.erase) this.updateEraserPreview(lastPath);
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

Paint.prototype.cancelUserPath = function cancelUserPath () {
	var lastPath = this.localUserPaths && this.localUserPaths[this.localUserPaths.length - 1];
	if (!lastPath) return false;
	this.removeUserPath(lastPath, false);
	this.dispatchEvent({
		type: "canceluserpath",
		props: lastPath
	});
	return true;
};

Paint.prototype.removeUserPathPoint = function removeUserPathPoint (path, point) {
	var removed = false;
	for (var k = 0; k < path.points.length; k++) {
		if (path.points[k] == point) {
			path.points.splice(k, 1);
			removed = true;
			break;
		}
	}

	if (removed) {
		if (path.erase) {
			var state = this.getEraserPreviewState(path);
			if (state && state.appliedPointCount > path.points.length) {
				this.restartEraserPreview(path);
			}
		}
		this.redrawPaths();
	}
};

Paint.prototype.removeUserPath = function removeUserPath (path, finalize, id) {
	path.socketid = id;
	path.layer = this.resolveLayerId(path.layer);
	for (var k = 0; k < this.localUserPaths.length; k++) {
		if (this.localUserPaths[k] == path) {
			if (finalize) {
				var layerState = this.getDrawingLayerState(path);
				this.publicdrawings.push(path);
				this.indexPublicDrawing(path);
				if (path.erase) {
					this.commitEraserPreview(path, layerState);
				} else {
					this.drawPath(path, layerState.public.context, layerState.public);
				}
			} else if (path.erase) {
				this.discardEraserPreviewAndRebuild(path);
			}

			this.localUserPaths.splice(k, 1);
			this.redrawPaths();
			return true;
		}
	}

	if (path.erase) this.discardEraserPreviewAndRebuild(path);
	return false;
};

// Put the drawings on the given layer ('background', 'public', 'local', 'effects')
// This function forces a redraw after the drawings have been added
Paint.prototype.drawDrawings = function drawDrawings (layer, drawings, layerFilter) {
	for (var dKey = 0; dKey < drawings.length; dKey++) {
		var drawing = drawings[dKey];
		var layerState = this.getDrawingLayerState(drawing);
		if (!layerState || !this.matchesLayerFilter(layerFilter, layerState.id)) continue;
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

	var copies = drawing.symmetry ? this.getSymmetryDrawingCopies(drawing) : [drawing];
	for (var c = 0; c < copies.length; c++) {
		var drawingCopy = copies[c];
		if (typeof this.drawFunctions[drawingCopy.type] == "function")
			this.drawFunctions[drawingCopy.type].call(this, target.context, drawingCopy, target);
		else if (drawingCopy.points)
			this.drawFunctions.path.call(this, target.context, drawingCopy, target);
		else
			console.error("Unkown drawing", drawingCopy);
	}

	target.redrawOnce();
};

Paint.prototype.pickColorFromEvent = function pickColorFromEvent (event, snapshot, deferSpectrum) {
	var targetCoords = this.getCoords(event);
	var color = snapshot ? this.getColorFromSnapshot(snapshot, targetCoords) : null;
	if (!color) color = this.getColorAt(targetCoords);
	this.setColor(color.setAlpha(this.current_color.getAlpha()), deferSpectrum);
};

Paint.prototype.getActiveTouches = function getActiveTouches (event) {
	var result = [];
	if (!event) return result;
	var list = null;
	if (event.touches && typeof event.touches.length === "number") list = event.touches;
	else if (event.changedTouches && typeof event.changedTouches.length === "number") list = event.changedTouches;
	if (!list) return result;
	for (var k = 0; k < list.length; k++) result.push(list[k]);
	return result;
};

Paint.prototype.getTouchIdentifier = function getTouchIdentifier (touch, fallbackIndex) {
	if (touch && (typeof touch.identifier === "number" || typeof touch.identifier === "string")) {
		return touch.identifier;
	}
	return "index-" + fallbackIndex;
};

Paint.prototype.getTouchScreenPoint = function getTouchScreenPoint (touch) {
	var canvas = this.effectsCanvas || (this.canvasArray && this.canvasArray[this.canvasArray.length - 1]);
	var clientX = touch && typeof touch.clientX === "number" ? touch.clientX : 0;
	var clientY = touch && typeof touch.clientY === "number" ? touch.clientY : 0;
	var rect = canvas && typeof canvas.getBoundingClientRect === "function"
		? canvas.getBoundingClientRect()
		: { left: 0, top: 0 };
	var point = [clientX - (rect.left || 0), clientY - (rect.top || 0)];
	if (!canvas) return point;
	return this.scaledCoords(point, { target: canvas });
};

Paint.prototype.getTouchMetrics = function getTouchMetrics (pointA, pointB) {
	var dx = pointB[0] - pointA[0];
	var dy = pointB[1] - pointA[1];
	return {
		midX: (pointA[0] + pointB[0]) / 2,
		midY: (pointA[1] + pointB[1]) / 2,
		distance: Math.sqrt(dx * dx + dy * dy)
	};
};

Paint.prototype.beginTouchGesture = function beginTouchGesture (pointA, pointB) {
	if (!this.touchGesture) this.touchGesture = {};
	var gesture = this.touchGesture;
	var metrics = this.getTouchMetrics(pointA, pointB);
	var view = this.public;
	gesture.startZoom = view.zoom;
	gesture.startDistance = metrics.distance;
	gesture.anchorWorldX = view.leftTopX + (metrics.midX / view.zoom);
	gesture.anchorWorldY = view.leftTopY + (metrics.midY / view.zoom);
	gesture.lastZoom = view.zoom;
	gesture.lastLeftTopX = view.leftTopX;
	gesture.lastLeftTopY = view.leftTopY;
	return gesture;
};

Paint.prototype.updateTouchGesture = function updateTouchGesture (pointA, pointB) {
	var gesture = this.touchGesture;
	if (!gesture || !(gesture.startDistance > 0)) return false;
	var metrics = this.getTouchMetrics(pointA, pointB);
	var scale = metrics.distance / gesture.startDistance;
	if (!isFinite(scale) || scale <= 0) scale = 1;
	var zoom = this.clampZoom(gesture.startZoom * scale);
	var leftTopX = gesture.anchorWorldX - (metrics.midX / zoom);
	var leftTopY = gesture.anchorWorldY - (metrics.midY / zoom);
	if (!isFinite(leftTopX) || !isFinite(leftTopY)) return false;
	if (zoom === gesture.lastZoom &&
		leftTopX === gesture.lastLeftTopX &&
		leftTopY === gesture.lastLeftTopY) {
		return false;
	}
	var self = this;
	this.guardZoomOut(zoom, function (guardedZoom) {
		var nextLeftTopX = gesture.anchorWorldX - (metrics.midX / guardedZoom);
		var nextLeftTopY = gesture.anchorWorldY - (metrics.midY / guardedZoom);
		if (!isFinite(nextLeftTopX) || !isFinite(nextLeftTopY)) return;
		gesture.lastZoom = guardedZoom;
		gesture.lastLeftTopX = nextLeftTopX;
		gesture.lastLeftTopY = nextLeftTopY;
		self.applyViewTransform(guardedZoom, nextLeftTopX, nextLeftTopY);
	});
	return true;
};

Paint.prototype.endTouchGesture = function endTouchGesture () {
	this.touchGesture = null;
};

Paint.prototype.getGestureTouchPair = function getGestureTouchPair (touches, gesture) {
	if (!gesture || !gesture.touchIds) return null;
	var first = null;
	var second = null;
	for (var k = 0; k < touches.length; k++) {
		var id = this.getTouchIdentifier(touches[k], k);
		if (id === gesture.touchIds[0]) first = touches[k];
		else if (id === gesture.touchIds[1]) second = touches[k];
	}
	if (!first || !second) return null;
	return [this.getTouchScreenPoint(first), this.getTouchScreenPoint(second)];
};

Paint.prototype.handleTouchGestureEvent = function handleTouchGestureEvent (event) {
	if (!event || typeof event !== "object" || typeof event.type !== "string" || event.type.indexOf("touch") !== 0) {
		return false;
	}
	var touches = this.getActiveTouches(event);
	if (event.type === "touchstart") {
		if (touches.length >= 2) {
			this.suppressTouchUntilAllUp = false;
			if (!this.touchGesture) {
				this.cancelActiveTouchInteraction();
				var first = touches[0];
				var second = touches[1];
				this.touchGesture = {
					touchIds: [
						this.getTouchIdentifier(first, 0),
						this.getTouchIdentifier(second, 1)
					]
				};
				this.beginTouchGesture(this.getTouchScreenPoint(first), this.getTouchScreenPoint(second));
			}
			return true;
		}
		if (this.suppressTouchUntilAllUp) this.suppressTouchUntilAllUp = false;
		return false;
	}
	if (event.type === "touchmove") {
		if (this.touchGesture) {
			var touchPair = this.getGestureTouchPair(touches, this.touchGesture);
			if (touchPair) this.updateTouchGesture(touchPair[0], touchPair[1]);
			return true;
		}
		return this.suppressTouchUntilAllUp;
	}
	if (event.type === "touchend") {
		if (this.touchGesture) {
			if (touches.length < 2 || !this.getGestureTouchPair(touches, this.touchGesture)) {
				this.endTouchGesture();
				this.suppressTouchUntilAllUp = touches.length > 0;
			}
			return true;
		}
		if (this.suppressTouchUntilAllUp) {
			if (touches.length === 0) this.suppressTouchUntilAllUp = false;
			return true;
		}
		return false;
	}
	if (event.type === "touchcancel") {
		this.endTouchGesture();
		this.suppressTouchUntilAllUp = touches.length > 0;
		this.cancelActiveTouchInteraction();
		return true;
	}
	return false;
};

Paint.prototype.cancelActiveTouchInteraction = function cancelActiveTouchInteraction () {
	var hadDrawing = !!this._drawingActive;
	if (this.brushing) {
		this.cancelUserPath();
		this.brushing = false;
		delete this.lastMovePoint;
		delete this.lockcolor;
	}
	if (this.blendState) {
		this.blendState.colorSnapshot = null;
		delete this.blendState;
	}
	if (this.sprayState) {
		if (this.sprayState.timer && typeof clearInterval === "function") {
			clearInterval(this.sprayState.timer);
		}
		delete this.sprayState;
	}
	delete this.lastLinePoint;
	if (this.curvePoints && typeof this.cancelCurveTool === "function") this.cancelCurveTool();
	if ((this.shapeState || this.shapePoints) && typeof this.cancelShapeTool === "function") this.cancelShapeTool();
	if (this.gradientState && typeof this.cancelGradientTool === "function") this.cancelGradientTool();
	delete this.lastGrabCoords;
	delete this.lastZoomPoint;
	delete this.lastZoomPointDelta;
	delete this.lastZoomStart;
	delete this.lastZoomDragged;
	delete this.lastTargetZoomPoint;
	if (this.selectionCreate && typeof this.cancelSelectionCreate === "function") {
		this.cancelSelectionCreate();
	}
	if (this.selectionTransform && typeof this.cancelSelectionTransform === "function") {
		this.cancelSelectionTransform();
	}
	if (this.effectsCanvasCtx && this.effectsCanvas) {
		this.effectsCanvasCtx.clearRect(0, 0, this.effectsCanvas.width, this.effectsCanvas.height);
	}
	if (this.current_tool === "select" && typeof this.renderSelectionScene === "function") {
		this.renderSelectionScene();
	}
	if (hadDrawing || this._drawingActive) {
		delete this._drawingActive;
		this.dispatchEvent({ type: "stopdrawing" });
	}
};

// User interaction on the canvas
Paint.prototype.exectool = function exectool (event) {
	if (event && typeof event === "object" && typeof event.type === "string" && event.type.indexOf("touch") === 0) {
		if (this.handleTouchGestureEvent(event)) {
			if (typeof event.preventDefault === "function") event.preventDefault();
			return;
		}
	}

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
		var shapeInProgress = this.current_tool === "shape" && (this.shapeState || (this.shapePoints && this.shapePoints.length));
		var gradientInProgress = this.current_tool === "gradient" && this.gradientState;
		if (!curveInProgress && !shapeInProgress && !gradientInProgress && event.type === "mousedown" && event.button === 2 && !event.altKey) {
			this.rightPicking = true;
			this.rightPickSnapshot = null;
			this.pickColorFromEvent(event);
			return;
		}
		if (this.rightPicking && (event.type === "mousemove" || event.type === "mouseleave" || (event.type === "mouseup" && event.button === 2))) {
			if (event.type === "mousemove") {
				if (!this.rightPickSnapshot) this.rightPickSnapshot = this.captureColorSnapshot();
				this.pickColorFromEvent(event, this.rightPickSnapshot, true);
			}
			if (event.type === "mouseleave") {
				this.leftClick = false;
				this.rightClick = false;
			}
			if (event.type !== "mousemove") {
				delete this.rightPicking;
				this.rightPickSnapshot = null;
			}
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
		var blockedByDeepZoom = typeof event === "object" && this.isDrawingTool(this.current_tool) && this.isDeepZoomDrawingDisabled();
		if (blockedByHiddenLayer) {
			this.leftClick = false;
			this.rightClick = false;
			if (event.type === "mousedown" || event.type === "touchstart") {
				this.dispatchEvent({ type: "blockeddrawing" });
			}
		} else if (blockedByDeepZoom) {
			this.leftClick = false;
			this.rightClick = false;
			if (event.type === "mousedown" || event.type === "touchstart") {
				this.dispatchEvent({ type: "drawingdisabled", reason: "zoom" });
			}
		} else if (this.current_tool !== "select" && this.rightClick && event.altKey) { // right click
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
	var previousTool = this.current_tool;
	if (this.disableDrawing && this.isDrawingTool(tool)) tool = "grab";
	this.exectool("remove");
	delete this.rightPicking;
	this.rightPickSnapshot = null;
	this.pickingSnapshot = null;
	this.current_tool = tool;
	this.effectsCanvasCtx.clearRect(0, 0, this.effectsCanvas.width, this.effectsCanvas.height);

	for (var name in this.controls.byName)
		this.controls.byName[name].input.classList.remove("paint-selected-tool");

	var controlDefinitions = this.controls.controls || [];
	for (var controlIndex = 0; controlIndex < controlDefinitions.length; controlIndex++) {
		if (controlDefinitions[controlIndex].tool) this.updateControlVisibility(controlDefinitions[controlIndex].name);
	}

	this.controls.byName[tool].input.classList.add("paint-selected-tool");
	this.exectool("setup");
	if (tool === "select") this.renderSelectionScene();
	if (this.selection || previousTool === "select") this.dispatchSelectionChange();
	this.dispatchEvent({ type: "cursorstatechange" });
};

Paint.prototype.isControlVisible = function isControlVisible (name) {
	return !(this.hiddenControls && this.hiddenControls[name]);
};

Paint.prototype.updateControlVisibility = function updateControlVisibility (name) {
	var control = this.controls && this.controls.byName && this.controls.byName[name];
	if (!control || !control.containerAppend) return;

	var visible = this.isControlVisible(name);
	var definitions = this.controls.controls || [];
	for (var k = 0; k < definitions.length; k++) {
		if (definitions[k].name === name && definitions[k].tool) {
			visible = visible && this.current_tool === definitions[k].tool;
			break;
		}
	}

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

Paint.prototype.scheduleSpectrumColorUpdate = function scheduleSpectrumColorUpdate () {
	if (this._spectrumUpdateFrame) return;
	var self = this;
	this._spectrumUpdateFrame = requestAnimationFrame(function () {
		self._spectrumUpdateFrame = null;
		if (!self.controls || !self.controls.byName || !self.controls.byName["tool-color"]) return;
		$(self.controls.byName["tool-color"].input).spectrum("set", self.current_color);
	});
};

Paint.prototype.setColor = function setColor (color, deferSpectrum) {
	if (this.brushing) return;
	this._changeColor(color);
	if (deferSpectrum) {
		this.scheduleSpectrumColorUpdate();
		return;
	}
	if (this._spectrumUpdateFrame) {
		cancelAnimationFrame(this._spectrumUpdateFrame);
		this._spectrumUpdateFrame = null;
	}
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
		name: "shape",
		type: "button",
		image: "images/icons/block.png",
		title: "Change tool to shape (rectangle, ellipse, polygon)",
		value: "shape",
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
		name: "gradient",
		type: "button",
		image: "images/icons/blend.svg",
		title: "Change tool to gradient (drag to draw a linear or radial gradient)",
		value: "gradient",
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
		title: "Select a region (drag or two-click; drag inside to move, Alt-drag to copy, drag handles to resize)",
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
		tool: "text",
		title: "Rotation of new text in degrees",
		action: this.setTextRotation.bind(this)
	}, {
		name: "text-font",
		type: "select",
		classAppend: "text-font ",
		text: "Font",
		title: "Font family for new text",
		tool: "text",
		options: [
			{ value: "sans-serif", label: "Sans-serif" },
			{ value: "serif", label: "Serif" },
			{ value: "monospace", label: "Monospace" }
		],
		value: this.textFontFamily,
		action: this.setTextFontFamily.bind(this)
	}, {
		name: "text-bold",
		type: "toggle",
		classAppend: "text-format-button text-bold-button ",
		text: "B",
		title: "Bold",
		tool: "text",
		value: this.textBold,
		action: this.setTextBold.bind(this)
	}, {
		name: "text-italic",
		type: "toggle",
		classAppend: "text-format-button text-italic-button ",
		text: "I",
		title: "Italic",
		tool: "text",
		value: this.textItalic,
		action: this.setTextItalic.bind(this)
	}, {
		name: "text-line-height",
		type: "integer",
		classAppend: "text-line-height ",
		range: true,
		text: "Line height",
		title: "Text line height (%)",
		tool: "text",
		min: 80,
		max: 250,
		value: Math.round(this.textLineHeight * 100),
		action: function (value) { this.setTextLineHeight(parseInt(value, 10)); }.bind(this)
	}, {
		name: "text-align",
		type: "select",
		text: "Align",
		title: "Text horizontal alignment",
		tool: "text",
		options: [
			{ value: "left", label: "Left" },
			{ value: "center", label: "Center" },
			{ value: "right", label: "Right" }
		],
		value: this.textAlign,
		action: this.setTextAlign.bind(this)
	}, {
		name: "text-valign",
		type: "select",
		text: "Anchor",
		title: "Text vertical anchor",
		tool: "text",
		options: [
			{ value: "baseline", label: "Baseline" },
			{ value: "top", label: "Top" },
			{ value: "middle", label: "Middle" },
			{ value: "bottom", label: "Bottom" }
		],
		value: this.textValign,
		action: this.setTextValign.bind(this)
	}, {
		name: "text-effect",
		type: "select",
		text: "Effect",
		title: "Text outline or background",
		tool: "text",
		options: [
			{ value: "none", label: "None" },
			{ value: "outline", label: "Outline" },
			{ value: "background", label: "Background" }
		],
		value: this.textEffect,
		action: this.setTextEffect.bind(this)
	}, {
		name: "shape-kind",
		type: "select",
		text: "Shape",
		title: "Shape type",
		tool: "shape",
		options: [
			{ value: "rectangle", label: "Rectangle" },
			{ value: "ellipse", label: "Ellipse" },
			{ value: "polygon", label: "Polygon" }
		],
		value: this.shapeKind,
		action: this.setShapeKind.bind(this)
	}, {
		name: "shape-mode",
		type: "select",
		text: "Style",
		title: "Shape fill and stroke",
		tool: "shape",
		options: [
			{ value: "both", label: "Fill + stroke" },
			{ value: "fill", label: "Fill only" },
			{ value: "stroke", label: "Stroke only" }
		],
		value: this.shapeMode,
		action: this.setShapeMode.bind(this)
	}, {
		name: "gradient-kind",
		type: "select",
		text: "Gradient",
		title: "Gradient type",
		tool: "gradient",
		options: [
			{ value: "linear", label: "Linear" },
			{ value: "radial", label: "Radial" }
		],
		value: this.gradientKind,
		action: this.setGradientKind.bind(this)
	}, {
		name: "gradient-style",
		type: "select",
		text: "Fade",
		title: "Gradient fade style",
		tool: "gradient",
		options: [
			{ value: "fade-out", label: "Fade out" },
			{ value: "fade-in", label: "Fade in" },
			{ value: "fade-in-out", label: "Fade in + out" }
		],
		value: this.gradientStyle,
		action: this.setGradientStyle.bind(this)
	}, {
		name: "fill-tolerance",
		type: "integer",
		classAppend: "fill-tolerance ",
		range: true,
		text: "Tolerance",
		min: 0,
		max: this.FILL_TOLERANCE_MAX,
		value: this.fillTolerance,
		tool: "fill",
		title: "Fill color tolerance (%)",
		action: this.setFillTolerance.bind(this)
	}, {
		name: "fill-contiguous",
		type: "select",
		text: "Fill",
		title: "Fill contiguous area or all matching pixels",
		tool: "fill",
		options: [
			{ value: "contiguous", label: "Contiguous" },
			{ value: "all", label: "All matching" }
		],
		value: this.fillContiguous ? "contiguous" : "all",
		action: this.setFillContiguous.bind(this)
	}, {
		name: "symmetry-mode",
		type: "select",
		text: "Symmetry",
		title: "Live symmetry guides and mirrored drawing",
		options: [
			{ value: "off", label: "Off" },
			{ value: "vertical", label: "Vertical" },
			{ value: "horizontal", label: "Horizontal" },
			{ value: "quad", label: "Quad" },
			{ value: "radial", label: "Radial" }
		],
		value: this.symmetryMode,
		action: this.setSymmetryMode.bind(this)
	}, {
		name: "symmetry-folds",
		type: "integer",
		classAppend: "symmetry-folds ",
		range: true,
		text: "Folds",
		min: 2,
		max: 12,
		value: this.symmetryFolds,
		title: "Radial symmetry folds",
		action: this.setSymmetryFolds.bind(this)
	}, {
		name: "symmetry-center",
		type: "button",
		classAppend: "symmetry-center-button ",
		text: "Center",
		title: "Recenter symmetry guides at the current view",
		action: this.recenterSymmetry.bind(this)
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
		paletteStorageKey: this.getStorageKey("palette"),
		colorModelStorageKey: this.getStorageKey("colorModel"),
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

Paint.prototype.clampZoom = function clampZoom (zoomFactor) {
	zoomFactor = Number(zoomFactor);
	if (!isFinite(zoomFactor)) zoomFactor = 1;
	if ((zoomFactor > 0.98) && (zoomFactor < 1.02)) zoomFactor = 1;
	var minZoom = typeof this.MIN_ZOOM === "number" ? this.MIN_ZOOM : 0.001;
	var maxZoom = typeof this.MAX_ZOOM === "number" ? this.MAX_ZOOM : 10;
	if (zoomFactor < minZoom) zoomFactor = minZoom;
	if (zoomFactor > maxZoom) zoomFactor = maxZoom;
	return zoomFactor;
};

Paint.prototype.guardZoomOut = function guardZoomOut (zoomFactor, apply) {
	zoomFactor = this.clampZoom(zoomFactor);
	var threshold = typeof this.DEEP_ZOOM_THRESHOLD === "number" ? this.DEEP_ZOOM_THRESHOLD : 0.1;
	var currentZoom = this.public && typeof this.public.zoom === "number" ? this.public.zoom : 1;
	if (currentZoom >= threshold && zoomFactor < threshold && typeof this.onDeepZoomOut === "function") {
		var self = this;
		this.onDeepZoomOut({
			currentZoom: currentZoom,
			targetZoom: zoomFactor,
			threshold: threshold
		}, function (allowed) {
			if (!allowed) return;
			apply.call(self, self.clampZoom(zoomFactor));
		});
		return;
	}
	apply.call(this, zoomFactor);
};

Paint.prototype.getVisibleChunkCount = function getVisibleChunkCount (zoomFactor, leftTopX, leftTopY) {
	if (!this.canvasArray || !this.canvasArray[0]) return 0;
	var view = this.public || {};
	var zoom = typeof zoomFactor === "number" && isFinite(zoomFactor) && zoomFactor > 0 ? zoomFactor : (view.zoom || 1);
	if (!zoom || !isFinite(zoom)) zoom = 1;
	var left = typeof leftTopX === "number" ? leftTopX : (typeof view.leftTopX === "number" ? view.leftTopX : 0);
	var top = typeof leftTopY === "number" ? leftTopY : (typeof view.leftTopY === "number" ? view.leftTopY : 0);
	var width = this.canvasArray[0].width || 0;
	var height = this.canvasArray[0].height || 0;
	var total = 0;
	var layerOrder = this.layerOrder || [];
	for (var k = 0; k < layerOrder.length; k++) {
		var layerId = layerOrder[k];
		if (this.hiddenLayers && this.hiddenLayers[layerId]) continue;
		var state = this.layerStates && this.layerStates[layerId];
		var background = state && state.background;
		var chunkSize = background && background.settings && typeof background.settings.chunkSize === "number"
			? background.settings.chunkSize
			: 1024;
		if (!chunkSize || chunkSize <= 0) continue;
		var startChunkX = Math.floor(left / chunkSize);
		var endChunkX = Math.ceil((left + width / zoom) / chunkSize);
		var startChunkY = Math.floor(top / chunkSize);
		var endChunkY = Math.ceil((top + height / zoom) / chunkSize);
		total += Math.max(0, endChunkX - startChunkX) * Math.max(0, endChunkY - startChunkY);
	}
	return total;
};

Paint.prototype.isDeepZoomDrawingDisabled = function isDeepZoomDrawingDisabled () {
	var minZoom = typeof this.MIN_DRAW_ZOOM === "number" ? this.MIN_DRAW_ZOOM : 0.1;
	return !!(this.public && typeof this.public.zoom === "number" && this.public.zoom < minZoom - 1e-9);
};

Paint.prototype.getOverviewLevel = function getOverviewLevel (zoomFactor) {
	var zoom = typeof zoomFactor === "number" && isFinite(zoomFactor) && zoomFactor > 0
		? zoomFactor
		: (this.public && typeof this.public.zoom === "number" ? this.public.zoom : 1);
	var base = typeof this.OVERVIEW_BASE_ZOOM === "number" ? this.OVERVIEW_BASE_ZOOM : 0.25;
	var maxLevel = typeof this.MAX_OVERVIEW_LEVEL === "number" ? this.MAX_OVERVIEW_LEVEL : 8;
	if (!(zoom > 0) || !isFinite(zoom)) return 0;
	var level = Math.round(Math.log(base / zoom) / Math.LN2);
	if (!isFinite(level) || level <= 0) return 0;
	if (level > maxLevel) return maxLevel;
	return level;
};

Paint.prototype.isOverviewActive = function isOverviewActive () {
	return this.overviewLevel > 0;
};

Paint.prototype.updateChunkLoadingState = function updateChunkLoadingState (zoomFactor, leftTopX, leftTopY) {
	var level = this.getOverviewLevel(zoomFactor);
	this.overviewLevel = level;
	var count = this.getVisibleChunkCount(zoomFactor, leftTopX, leftTopY);
	var limit = typeof this.MAX_VISIBLE_CHUNKS_TO_LOAD === "number" ? this.MAX_VISIBLE_CHUNKS_TO_LOAD : 1200;
	var paused = level > 0 || count > limit;
	this.chunkLoadingPaused = paused;
	for (var k = 0; k < this.layerOrder.length; k++) {
		var state = this.layerStates[this.layerOrder[k]];
		if (!state) continue;
		if (state.background) state.background.chunkLoadingPaused = paused;
		if (state.public) state.public.chunkLoadingPaused = paused;
		if (state.local) state.local.chunkLoadingPaused = paused;
	}
	return paused;
};

Paint.prototype.applyViewTransform = function applyViewTransform (zoomFactor, leftTopX, leftTopY) {
	this.updateChunkLoadingState(zoomFactor, leftTopX, leftTopY);
	this.absoluteZoomLayers(zoomFactor);

	this.goto(leftTopX, leftTopY);

	if (this.current_tool === "select") this.refreshSelectionOverlay();
	else if (this.effectsCanvasCtx && this.effectsCanvas) {
		this.effectsCanvasCtx.clearRect(0, 0, this.effectsCanvas.width, this.effectsCanvas.height);
	}
	this.redrawPaths();
	this.redrawFrames();
	this.dispatchSelectionChange();
	this.dispatchEvent({
		type: "zoomchange",
		zoom: zoomFactor,
		leftTopX: leftTopX,
		leftTopY: leftTopY
	});
};

Paint.prototype.zoomToPoint = function zoomToPoint(zoomFactor, pointX, pointY){
	var self = this;
	zoomFactor = this.clampZoom(zoomFactor);
	this.guardZoomOut(zoomFactor, function (guardedZoom) {
		var worldPointX = self.public.leftTopX + (pointX / self.public.zoom);
		var worldPointY = self.public.leftTopY + (pointY / self.public.zoom);

		var ratioX = (worldPointX - self.public.leftTopX) / (self.canvasArray[0].width / self.public.zoom);
		var ratioY = (worldPointY - self.public.leftTopY) / (self.canvasArray[0].height / self.public.zoom);

		var newX = worldPointX - ((ratioX * self.canvasArray[0].width) / guardedZoom);
		var newY = worldPointY - ((ratioY * self.canvasArray[0].height) / guardedZoom);

		if (guardedZoom == 1) {
			newX = Math.round(newX);
			newY = Math.round(newY);
		}

		self.applyViewTransform(guardedZoom, newX, newY);
	});
};

Paint.prototype.zoomAbsolute = function zoomAbsolute (zoomFactor) {
	var self = this;
	zoomFactor = this.clampZoom(zoomFactor);
	this.guardZoomOut(zoomFactor, function (guardedZoom) {
		var currentMiddleX = self.public.leftTopX + self.canvasArray[0].width / self.public.zoom / 2;
		var currentMiddleY = self.public.leftTopY + self.canvasArray[0].height / self.public.zoom / 2;

		var newX = currentMiddleX - self.canvasArray[0].width / guardedZoom / 2;
		var newY = currentMiddleY - self.canvasArray[0].height / guardedZoom / 2;

		if (guardedZoom == 1) {
			newX = Math.round(newX);
			newY = Math.round(newY);
		}

		self.applyViewTransform(guardedZoom, newX, newY);
	});
};

Paint.prototype.absoluteZoomLayers = function absoluteZoomLayers (zoomFactor) {
	for (var k = 0; k < this.layerOrder.length; k++) {
		var state = this.layerStates[this.layerOrder[k]];
		if (!state) continue;
		var skipRedraw = !!this.hiddenLayers[state.id];
		state.public.absoluteZoom(zoomFactor, undefined, undefined, skipRedraw);
		state.background.absoluteZoom(zoomFactor, undefined, undefined, skipRedraw);
		state.local.absoluteZoom(zoomFactor, undefined, undefined, skipRedraw);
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

Paint.prototype.tempPixelCtx = document.createElement("canvas").getContext("2d", { willReadFrequently: true });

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
		var curveClip = this.getSelectionClip();
		if (curveClip) this.applyScreenClip(ctx, curveClip);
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

var BLEND_DAB_LAYERS = [
	[1, 0.12],
	[0.68, 0.22],
	[0.4, 0.36]
];

function parseBlendRgb (color) {
	if (typeof color === "string") {
		var value = color.trim();
		if (/^#[0-9a-f]{6}$/i.test(value)) {
			return {
				r: parseInt(value.slice(1, 3), 16),
				g: parseInt(value.slice(3, 5), 16),
				b: parseInt(value.slice(5, 7), 16)
			};
		}
		if (/^#[0-9a-f]{3}$/i.test(value)) {
			return {
				r: parseInt(value[1] + value[1], 16),
				g: parseInt(value[2] + value[2], 16),
				b: parseInt(value[3] + value[3], 16)
			};
		}
	}
	return tinycolor(color).toRgb();
}

// Soft, deterministic dab used by the blend (smudge) tool
Paint.prototype.drawBlendDab = function drawBlendDab (context, x, y, radius, color, alpha) {
	var rgb = parseBlendRgb(color);
	alpha = Number(alpha);
	if (!isFinite(alpha)) alpha = 1;
	alpha = Math.max(0, Math.min(1, alpha));

	for (var k = 0; k < BLEND_DAB_LAYERS.length; k++) {
		context.beginPath();
		context.arc(x, y, radius * BLEND_DAB_LAYERS[k][0], 0, 2 * Math.PI, false);
		context.fillStyle = "rgba(" + rgb.r + "," + rgb.g + "," + rgb.b + "," + (alpha * BLEND_DAB_LAYERS[k][1]) + ")";
		context.fill();
	}
};

// Snapshot the visible layers once per stroke/pick. Reading the composited
// pixels back from the GPU for every sample is prohibitively slow.
Paint.prototype.captureColorSnapshot = function captureColorSnapshot () {
	if (!this.effectsCanvas || !this.effectsCanvas.width || !this.effectsCanvas.height) return null;
	try {
		if (!this.blendSnapshotCanvas) {
			this.blendSnapshotCanvas = document.createElement("canvas");
			this.blendSnapshotCtx = this.blendSnapshotCanvas.getContext("2d", { willReadFrequently: true });
		}
		var canvas = this.blendSnapshotCanvas;
		var context = this.blendSnapshotCtx;
		if (!canvas || !context) return null;
		var width = this.effectsCanvas.width;
		var height = this.effectsCanvas.height;
		if (canvas.width !== width) canvas.width = width;
		if (canvas.height !== height) canvas.height = height;
		context.setTransform(1, 0, 0, 1, 0, 0);
		context.globalAlpha = 1;
		context.globalCompositeOperation = "source-over";
		context.clearRect(0, 0, width, height);
		for (var k = 0; k < this.layerOrder.length; k++) {
			var layerId = this.layerOrder[k];
			if (this.hiddenLayers[layerId]) continue;
			var state = this.layerStates[layerId];
			if (!state) continue;
			context.drawImage(state.background.canvas, 0, 0);
			context.drawImage(state.public.canvas, 0, 0);
			context.drawImage(state.local.canvas, 0, 0);
		}
		var data = context.getImageData(0, 0, width, height).data;
		// The ImageData owns its pixel copy; release the offscreen canvas backing
		// store so idle editors do not keep a full-viewport buffer allocated.
		canvas.width = 0;
		canvas.height = 0;
		return {
			width: width,
			height: height,
			data: data
		};
	} catch (e) {
		try {
			if (this.blendSnapshotCanvas) {
				this.blendSnapshotCanvas.width = 0;
				this.blendSnapshotCanvas.height = 0;
			}
		} catch (releaseError) { }
		return null;
	}
};

Paint.prototype.captureBlendSnapshot = function captureBlendSnapshot () {
	return this.captureColorSnapshot();
};

Paint.prototype.sampleBlendSnapshot = function sampleBlendSnapshot (snapshot, point) {
	if (!snapshot || !snapshot.data) return null;
	var x = Math.floor(point[0]);
	var y = Math.floor(point[1]);
	if (!isFinite(x) || !isFinite(y) || x < 0 || y < 0 || x >= snapshot.width || y >= snapshot.height) {
		return { hex: null, alpha: 0 };
	}
	var offset = (y * snapshot.width + x) * 4;
	var data = snapshot.data;
	var alpha = data[offset + 3] / 255;
	if (alpha <= 0) return { hex: null, alpha: alpha };
	var rgb = (data[offset] << 16) | (data[offset + 1] << 8) | data[offset + 2];
	return {
		hex: "#" + ("000000" + rgb.toString(16)).slice(-6),
		alpha: alpha
	};
};

Paint.prototype.getColorFromSnapshot = function getColorFromSnapshot (snapshot, point) {
	var sample = this.sampleBlendSnapshot(snapshot, point);
	if (!sample) return null;
	return tinycolor(sample.hex || "#000000").setAlpha(sample.alpha);
};

Paint.prototype.addBlendDab = function addBlendDab (state, targetPoint, scaledPoint, radius) {
	if (!state || state.dabs.length >= (this.BLEND_MAX_DABS || 500)) return;

	var sample;
	if (state.colorSnapshot) {
		sample = this.sampleBlendSnapshot(state.colorSnapshot, targetPoint);
	} else {
		var sampled = this.getColorAt(targetPoint);
		sample = {
			hex: sampled.toHexString(),
			alpha: sampled.getAlpha()
		};
	}
	var alpha = sample ? sample.alpha : 0;
	var hex = sample ? sample.hex : null;
	if (isFinite(alpha) && alpha >= 0.05 && hex) {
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
	this.effectsCanvasCtx.save();
	var previewClip = this.getSelectionClip();
	if (previewClip) this.applyScreenClip(this.effectsCanvasCtx, previewClip);
	this.drawBlendDab(this.effectsCanvasCtx, targetPoint[0], targetPoint[1], radius * this.local.zoom, hex, alpha);
	this.effectsCanvasCtx.restore();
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
	var previewClip = this.getSelectionClip();
	if (previewClip) this.applyScreenClip(context, previewClip);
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
			if (paint.blendState) paint.blendState.colorSnapshot = null;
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
				lastScaled: [scaledCoords[0], scaledCoords[1]],
				colorSnapshot: paint.captureBlendSnapshot()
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
			state.colorSnapshot = null;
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
			paint.stopSelectionWindowTracking();
			paint.selectionCreate = null;
			paint.selectionTransform = null;
			paint.effectsCanvas.style.cursor = "";

			if (typeof paint.effectsCanvasCtx.setLineDash == "function")
				paint.effectsCanvasCtx.setLineDash([]);

			return;
		}

		if (event == "setup") {
			paint.effectsCanvas.style.cursor = "cell";
			return;
		}

		paint.handleSelectToolEvent(event);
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
			context.save();
			var lineClip = paint.getSelectionClip();
			if (lineClip) paint.applyScreenClip(context, lineClip);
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
			context.restore();
		}
	},
	shape: function shape (paint, event) {
		if (event == "remove") {
			paint.cancelShapeTool();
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
		var worldPoint = paint.getShapeWorldPoint(scaledCoords);
		var kind = paint.shapeKind;
		var constrain = !!(event.shiftKey || paint.keyMap[16]);

		if (kind === "polygon") {
			if (event.type === "mousedown" && event.button === 2) {
				if (paint.shapePoints && paint.shapePoints.length >= 3) paint.finishShapeTool();
				else paint.cancelShapeTool();
				return;
			}
			if (event.type === "mousedown" && event.button !== 0) return;

			if (event.type === "mousedown" || event.type === "touchstart") {
				if (!paint.shapePoints) paint.shapePoints = [];
				if (event.type === "touchstart") {
					var now = Date.now();
					if (paint.shapePoints.length && paint.shapeTouchTime && now - paint.shapeTouchTime < 400 && paint.shapeTouchScreen) {
						var tdx = scaledCoords[0] - paint.shapeTouchScreen[0];
						var tdy = scaledCoords[1] - paint.shapeTouchScreen[1];
						if (tdx * tdx + tdy * tdy < 20 * 20) {
							if (paint.shapePoints.length >= 3) paint.finishShapeTool();
							else paint.cancelShapeTool();
							return;
						}
					}
					paint.shapeTouchTime = now;
					paint.shapeTouchScreen = [scaledCoords[0], scaledCoords[1]];
				}

				if (paint.shapePoints.length) {
					var first = paint.shapePoints[0];
					var closeThreshold = 8 / paint.local.zoom;
					if (paint.shapePoints.length >= 3 &&
					    Math.abs(worldPoint[0] - first[0]) <= closeThreshold &&
					    Math.abs(worldPoint[1] - first[1]) <= closeThreshold) {
						paint.finishShapeTool();
						return;
					}
					var last = paint.shapePoints[paint.shapePoints.length - 1];
					if (Math.abs(worldPoint[0] - last[0]) * paint.local.zoom < 3 &&
					    Math.abs(worldPoint[1] - last[1]) * paint.local.zoom < 3) {
						return;
					}
				}
				if (paint.shapePoints.length >= paint.MAX_SHAPE_POINTS) {
					paint.dispatchEvent({ type: "shapeerror", message: "This polygon has too many points." });
					return;
				}
				paint.shapePoints.push(worldPoint);
				paint.drawShapePreview(null);
				return;
			}
			if ((event.type === "mousemove" || event.type === "touchmove") && paint.shapePoints && paint.shapePoints.length) {
				paint.drawShapePreview(worldPoint);
			}
			return;
		}

		if (event.type === "mousedown" && event.button === 2) {
			paint.cancelShapeTool();
			return;
		}
		if (event.type === "mousedown" && event.button !== 0) return;

		if (event.type === "mousedown" || event.type === "touchstart") {
			if (!paint.shapeState) {
				paint.shapeState = {
					kind: kind,
					startWorld: worldPoint,
					currentWorld: worldPoint
				};
			} else {
				paint.shapeState.currentWorld = worldPoint;
			}
			if (constrain) {
				paint.shapeState.currentWorld = paint.constrainShapePoint(paint.shapeState.startWorld, paint.shapeState.currentWorld);
			}
			paint.drawShapePreview(null);
			return;
		}

		if ((event.type === "mousemove" || event.type === "touchmove") && paint.shapeState) {
			var current = worldPoint;
			if (constrain) current = paint.constrainShapePoint(paint.shapeState.startWorld, current);
			paint.shapeState.currentWorld = current;
			paint.drawShapePreview(null);
			return;
		}

		if ((event.type === "mouseup" || event.type === "touchend") && paint.shapeState) {
			var finalPoint = worldPoint;
			if (constrain) finalPoint = paint.constrainShapePoint(paint.shapeState.startWorld, finalPoint);
			paint.shapeState.currentWorld = finalPoint;
			paint.finishShapeTool();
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
		var selectionClip = paint.getSelectionClip();
		var fill = paint.computeFill(layerState, worldX, worldY, selectionClip, {
			tolerance: paint.fillTolerance,
			contiguous: paint.fillContiguous
		});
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
		if (selectionClip) drawing.clip = selectionClip;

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
	gradient: function gradient (paint, event) {
		if (event === "remove") {
			paint.cancelGradientTool();
			paint.effectsCanvas.style.cursor = "";
			return;
		}
		if (event === "setup") {
			paint.effectsCanvas.style.cursor = "crosshair";
			return;
		}
		if (!event || typeof event !== "object") return;

		var targetCoords = paint.getCoords(event);
		var scaledCoords = paint.scaledCoords(targetCoords, event);
		var worldPoint = paint.getShapeWorldPoint(scaledCoords);

		if (event.type === "mousedown" && event.button === 2) {
			paint.cancelGradientTool();
			return;
		}
		if (event.type === "mousedown" && event.button !== 0) return;

		function drawPreview() {
			if (!paint.gradientState) return;
			var ctx = paint.effectsCanvasCtx;
			ctx.clearRect(0, 0, paint.effectsCanvas.width, paint.effectsCanvas.height);
			var start = paint.gradientState.startWorld;
			var end = paint.gradientState.currentWorld;
			var dx = end[0] - start[0], dy = end[1] - start[1];
			if (!(dx * dx + dy * dy > 0)) return;
			var previewDrawing = {
				type: "gradient",
				gradient: paint.gradientKind,
				x1: start[0],
				y1: start[1],
				x2: end[0],
				y2: end[1],
				bounds: paint.getGradientBounds(),
				stops: paint.getGradientStops()
			};
			ctx.save();
			var clip = paint.getSelectionClip();
			if (clip) paint.applyScreenClip(ctx, clip);
			paint.drawGradientOnContext(ctx, previewDrawing, {
				leftTopX: paint.local.leftTopX,
				leftTopY: paint.local.leftTopY,
				zoom: paint.local.zoom
			});
			ctx.restore();
		}

		if (event.type === "mousedown" || event.type === "touchstart") {
			paint.gradientState = {
				startWorld: worldPoint,
				currentWorld: worldPoint
			};
			drawPreview();
			return;
		}
		if ((event.type === "mousemove" || event.type === "touchmove") && paint.gradientState) {
			paint.gradientState.currentWorld = worldPoint;
			drawPreview();
			return;
		}
		if ((event.type === "mouseup" || event.type === "touchend") && paint.gradientState) {
			paint.gradientState.currentWorld = worldPoint;
			paint.finishGradientTool();
		}
	},
	picker: function picker (paint, event) {
		if (event == "remove") {
			delete paint.picking;
			paint.pickingSnapshot = null;
			paint.effectsCanvas.style.cursor = "";
			return;
		}
		// Get the coordinates relative to the canvas
		var targetCoords = paint.getCoords(event);

		if ((event.type == "mousedown" || event.type == "touchstart") && !paint.picking && !paint.rightClick) {
			paint.picking = true;
			paint.pickingSnapshot = null;
			paint.setColor(paint.getColorAt(targetCoords).setAlpha(paint.current_color.getAlpha()));
			paint.effectsCanvas.style.cursor = "crosshair";
		}

		if (event.type == "mouseup" || event.type == "touchend" || event.type == "mouseleave" || event.type == "touchcancel") {
			delete paint.picking;
			paint.pickingSnapshot = null;
			paint.effectsCanvas.style.cursor = "";
			this.change_size(paint,"remove");
		}

		if (event.type == "mousemove" || event.type == "touchmove") {
			if (paint.picking) {
				if (!paint.pickingSnapshot) paint.pickingSnapshot = paint.captureColorSnapshot();
				var color = paint.pickingSnapshot && paint.getColorFromSnapshot(paint.pickingSnapshot, targetCoords);
				if (!color) color = paint.getColorAt(targetCoords);
				paint.setColor(color.setAlpha(paint.current_color.getAlpha()), true);
			}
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

		// Create a multiline textarea for the text if one doesn't exist
		if (!paint.textToolInput) {
			paint.textToolInput = document.createElement("textarea");

			paint.textToolInput.className = "paint-texttool";
			paint.textToolInput.placeholder = "Type some text (Enter for a new line)";
			paint.textToolInput.rows = 2;
			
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
			var textValue = paint.normalizeTextContent(paint.textToolInput.value);
			var effectColors = paint.getTextEffectColors();
			var textDrawing = {
				type: "text",
				text: textValue,
				x: Math.round(paint.local.leftTopX + (scaledCoords[0] / paint.local.zoom)),
				y: Math.round(paint.local.leftTopY + (scaledCoords[1] / paint.local.zoom)),
				size: paint.current_size,
				color: paint.current_color,
				rotation: paint.textRotation || 0,
				fontFamily: paint.textFontFamily,
				bold: !!paint.textBold,
				italic: !!paint.textItalic,
				lineHeight: paint.textLineHeight,
				align: paint.textAlign,
				valign: paint.textValign
			};
			if (paint.textEffect === "outline") textDrawing.outlineColor = effectColors.outlineColor;
			else if (paint.textEffect === "background") textDrawing.backgroundColor = effectColors.backgroundColor;
			paint.addUserDrawing(textDrawing);
			paint.textToolInput.value = "";
			paint.lastToolText = "";
			paint.effectsCanvasCtx.clearRect(0, 0, paint.effectsCanvas.width, paint.effectsCanvas.height);
		}

		if ((event.type == "mousemove" || event.type == "touchmove") && scaledCoords) {
			paint.lastMovePoint = scaledCoords;
			paint.lastToolText = paint.normalizeTextContent(paint.textToolInput.value);
			paint.drawTextPreview(paint.lastToolText, scaledCoords[0], scaledCoords[1]);
		}

		if (event == "redraw") {
			if (paint.lastMovePoint) {
				paint.lastToolText = paint.normalizeTextContent(paint.textToolInput.value);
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
		context.save();
		if (drawing.clip) this.applyWorldClip(context, drawing.clip);
		context.beginPath();
		context.arc(drawing.x, drawing.y, drawing.size, 0, 2 * Math.PI, true);
		context.fillStyle = drawing.color.toRgbString();
		context.fill();
		context.restore();

		if (tiledCanvas) {
			tiledCanvas.drawingRegion(drawing.x, drawing.y, drawing.x, drawing.y, drawing.size);
			tiledCanvas.executeNoRedraw();
		}
	},
	block: function (context, drawing, tiledCanvas) {
		context.save();
		if (drawing.clip) this.applyWorldClip(context, drawing.clip);
		context.fillStyle = drawing.color.toRgbString();
		context.fillRect(drawing.x, drawing.y, drawing.size, drawing.size);
		context.restore();

		if (tiledCanvas) {
			tiledCanvas.drawingRegion(drawing.x, drawing.y, drawing.x, drawing.y, drawing.size);
			tiledCanvas.executeNoRedraw();
		}
	},
	line: function (context, drawing, tiledCanvas) {
		context.save();
		if (drawing.clip) this.applyWorldClip(context, drawing.clip);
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
		context.restore();
		
		if (tiledCanvas) {
			tiledCanvas.drawingRegion(drawing.x, drawing.y, drawing.x1, drawing.y1, drawing.size);
			tiledCanvas.executeNoRedraw();
		}
	},
	shape: function (context, drawing, tiledCanvas) {
		if (!drawing || (drawing.shape !== "rectangle" && drawing.shape !== "ellipse" && drawing.shape !== "polygon")) return;
		if (drawing.mode !== "fill" && drawing.mode !== "stroke" && drawing.mode !== "both") return;
		var size = Number(drawing.size);
		if (!isFinite(size) || size <= 0) return;
		var bounds = this.getShapeBounds(drawing.shape, drawing.points, size, drawing.mode);
		if (!bounds || !(bounds.width > 0) || !(bounds.height > 0)) return;
		var color = drawing.color && typeof drawing.color.toRgbString === "function" ? drawing.color : tinycolor(drawing.color || "#000000");

		context.save();
		if (drawing.clip) this.applyWorldClip(context, drawing.clip);
		this.drawShapeOnContext(context, drawing.shape, drawing.points, drawing.mode, color, size, drawing.captype);
		context.restore();

		if (tiledCanvas) {
			tiledCanvas.drawingRegion(bounds.minX, bounds.minY, bounds.maxX, bounds.maxY, 0);
			tiledCanvas.executeNoRedraw();
		}
	},
	path: function (context, drawing, tiledCanvas) {
		this.drawPath(drawing, context, tiledCanvas);
	},
	text: function (context, drawing, tiledCanvas) {
		var measureContext = document.createElement("canvas").getContext("2d");
		var layout = this.getTextRenderLayout(measureContext, drawing, 1);
		var bounds = this.getTextWorldBounds(drawing);
		context.save();
		if (drawing.clip) this.applyWorldClip(context, drawing.clip);
		this.drawTextOnContext(context, drawing, 1, drawing.x, drawing.y, layout);
		context.restore();

		if (tiledCanvas) {
			tiledCanvas.drawingRegion(bounds.minX, bounds.minY, bounds.maxX, bounds.maxY, 0);
			tiledCanvas.executeNoRedraw();
		}
	},
	gradient: function (context, drawing, tiledCanvas) {
		if (!drawing || !drawing.bounds || !Array.isArray(drawing.stops) || drawing.stops.length < 2) return;
		if (drawing.gradient !== "linear" && drawing.gradient !== "radial") return;
		var bounds = drawing.bounds;
		if (!bounds || typeof bounds.x !== "number" || typeof bounds.y !== "number" ||
		    typeof bounds.width !== "number" || typeof bounds.height !== "number" ||
		    !isFinite(bounds.x) || !isFinite(bounds.y) || !isFinite(bounds.width) || !isFinite(bounds.height) ||
		    bounds.width <= 0 || bounds.height <= 0) return;
		if (typeof drawing.x1 !== "number" || typeof drawing.y1 !== "number" ||
		    typeof drawing.x2 !== "number" || typeof drawing.y2 !== "number" ||
		    !isFinite(drawing.x1) || !isFinite(drawing.y1) || !isFinite(drawing.x2) || !isFinite(drawing.y2)) return;

		context.save();
		if (drawing.clip) this.applyWorldClip(context, drawing.clip);
		var drew = this.drawGradientOnContext(context, drawing, null);
		context.restore();

		if (drew && tiledCanvas) {
			tiledCanvas.drawingRegion(bounds.x, bounds.y, bounds.x + bounds.width, bounds.y + bounds.height, 0);
			tiledCanvas.executeNoRedraw();
		}
	},
	fill: function (context, drawing, tiledCanvas) {
		if (!drawing || !Array.isArray(drawing.rects) || !drawing.rects.length) return;

		var color = drawing.color && typeof drawing.color.toRgbString === "function" ? drawing.color : tinycolor(drawing.color);
		var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
		var drew = false;

		var drawPath = typeof Path2D === "function" ? new Path2D() : null;
		context.save();
		if (drawing.clip) this.applyWorldClip(context, drawing.clip);
		if (drawing.behind) context.globalCompositeOperation = "destination-over";
		context.fillStyle = color.toRgbString();
		for (var k = 0; k < drawing.rects.length; k++) {
			var rect = drawing.rects[k];
			if (!Array.isArray(rect) || rect.length < 4) continue;
			var x = rect[0], y = rect[1], width = rect[2], height = rect[3];
			if (typeof x !== "number" || typeof y !== "number" || typeof width !== "number" || typeof height !== "number") continue;
			if (width <= 0 || height <= 0) continue;
			if (drawPath) drawPath.rect(x, y, width, height);
			else context.fillRect(x, y, width, height);
			minX = Math.min(minX, x);
			minY = Math.min(minY, y);
			maxX = Math.max(maxX, x + width - 1);
			maxY = Math.max(maxY, y + height - 1);
			drew = true;
		}
		if (drew && drawPath) context.fill(drawPath);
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
		context.save();
		if (drawing.clip) this.applyWorldClip(context, drawing.clip);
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
		context.restore();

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
		if (drawing.clip) this.applyWorldClip(context, drawing.clip);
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
		var stampImage = this.stampImages && this.stampImages[drawing.stamp];
		var useImage = stampImage && stampImage.complete && stampImage.naturalWidth > 0;
		if (!useImage && !glyph) return;

		var fontSize = Math.max(8, Number(drawing.size) * 4 || 20);
		var color = drawing.color && typeof drawing.color.toRgbString === "function" ? drawing.color.toRgbString() : (drawing.color || "#000000");

		context.save();
		if (drawing.clip) this.applyWorldClip(context, drawing.clip);
		if (useImage) {
			context.drawImage(stampImage, drawing.x - fontSize / 2, drawing.y - fontSize / 2, fontSize, fontSize);
		} else {
			context.font = fontSize + 'px "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif';
			context.textAlign = "center";
			context.textBaseline = "middle";
			context.fillStyle = color;
			context.fillText(glyph, drawing.x, drawing.y);
		}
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



