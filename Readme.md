Paint.js
========

A drawing app that can easily be used to create networked drawing apps.

LICENSE: MIT

Demo
====

## Pure paint.js:

http://squarific.github.io/Paint.js/demo.html

## Used in another project:

http://www.anondraw.com

Dependency
==========

jQuery is declared in `package.json` and pinned by `yarn.lock`. The build
copies it from the installed package to `jquery.js` for the demo.

Building
========

Install dependencies and build the bundle:

	yarn install
	yarn build

Or with the repository-pinned Yarn release:

	node .yarn/releases/yarn-4.19.0.cjs install
	node .yarn/releases/yarn-4.19.0.cjs build

How to use
==========

Include Paint.min.js, paint.css and spectrum.css
Make sure the container has the position property set!

Create a paint object:
    
```js
var container = document.getElementById("container");
var paint = new Paint(container);
```

Settings can be passed as the second argument:

```js
var paint = new Paint(container, {
	maxSize: 100,                          // Maximum tool size
	maxLineLength: 200,
	brushSizeInput: "number",              // "slider" (default) or "number"
	textRotation: 0,                       // Text angle in degrees
	textFontFamily: "sans-serif",          // "sans-serif" (default), "serif" or "monospace"
	textBold: false,                       // New text is bold
	textItalic: false,                     // New text is italic
	showGrid: false,                       // Show a grid overlay
	gridSize: 50,                          // Grid spacing in world units
	gridColor: "rgba(0, 0, 0, 0.25)",
	gridLineWidth: 1
});
```

The grid is a client-side view overlay and is not exported or sent to other users. Toggle it with the toolbar button, `paint.setGridVisible(true)` / `paint.toggleGrid()`, and change its spacing with `paint.setGridSize(50)`.

Configurable toolbar
====================

The toolbar can be trimmed or extended without forking `createControlArray`:

```js
var paint = new Paint(container, {
	// Hide built-in controls by name (they stay available through the API/shortcuts)
	hiddenControls: ["importimage", "select", "tool-color"],
	// Append custom controls (same definitions that Controls accepts)
	customControls: [{
		name: "save",
		type: "button",
		text: "Save PNG",
		title: "Download the current view as a PNG",
		action: function () {
			paint.saveImage("drawing.png");
		}
	}]
});
```

Runtime helpers:

```js
paint.addControl(controlDefinition);                // Append a control
paint.addControl(controlDefinition, "undo");        // Insert before a named control
paint.setControlVisible("importimage", false);      // Hide / show any control
paint.setControlVisible("importimage", true);
paint.isControlVisible("importimage");
```

- Control types are the built-in `Controls` types: `button`, `toggle`, `select`, `integer`, `text`, `color`, and `gradient`. A custom control can also set `before: "control-name"` instead of passing the second argument to `addControl`.
- `addControl` returns `false` for missing/duplicate names; names must be unique.
- Hidden controls remain in `paint.controls.byName`, so they can be shown again or used programmatically. Controls marked with `tool: "text"` (`text-rotation`, `text-font`, `text-bold`, `text-italic`) are additionally hidden unless the Text tool is active.
- The demo's **Save PNG**, **Clear**, and layer panel are built on these public APIs rather than core toolbar entries.
- Color controls hide/show their Spectrum replacer together with the original input.

Now you can bind to events:

```js
paint.addEventListener("drawing", function (event) {
	console.log(event.type);
	console.log(event.drawing);
});
```

The above code will output the following when a line is drawn:

```js
"drawing"
{type: "line", x: 4, y: 5, x1: 6, y1: 7, size: 10, color: "#ffaabb"}
```

Methods
=======

```js
paint.drawDrawings(layer, drawingArray);
paint.drawDrawing(layer, drawing);
```

These functions will put the drawings on the given layer. Layer can be 'public' or 'local'.

```js
paint.changeTool(tool);
paint.changeColor(color);
paint.changeToolSize(size);
```

These functions allow you to change the tool, color and size.
Tool can be one of the following: "grab", "line", "brush", "curve", "pressure", "eraser", "blend", "spray", "fill", "text", "picker", "zoom", "select" or a stamp tool.

Right-clicking the canvas with any tool picks the color under the cursor (drag while holding right-click to keep sampling). Alt+right-drag changes the brush size, and right-click finishes an in-progress curve.

```js
paint.clear();
```

Clears all drawings.

```js
paint.newCanvasOnTop(name)
```

Returns a canvas that will be automatically resized, it's .leftTopX and .leftTopY constantly updated to reflect it's 'world' coordinates and is added on top of the other canvasses except the effect canvas. It will have a class of className = "paint-canvas paint-canvas-" + name;

Events
======

```js
{
	type: "userdrawing"             // The type of event
	drawing: {type: "brush", ...}   // The drawing that was just added
	removeDrawing: function () {}   // Remove the drawing from the local layer
	                                // For example when the server acknowledged the drawing
	                                // or if the user wasn't allowed to draw
}
```

Drawing types
=============

Brush (dot):

```js
{type: "brush", x: int, y: int, size: int, color: string}
```

Block:

```js
{type: "block", x: int, y: int, size: int, color: string}
```

Line:

```js	
{type: "line", x: int, y: int, x1: int, y1: int, size: int, color: string}
```

Path:

```js
{
	type: "path",
	points: [[x, y], ...],      // World coordinates; an optional third value is pen pressure (0..1)
	size: int,                  // Stroke width
	color: string,              // Or a tinycolor / gradient object
	layer: int,                 // Layer id (defaults to the first layer)
	captype: string,            // Optional: "round" (default), "square" or "butt"
	erase: boolean              // Optional: true for an eraser path
}
```

Text:

```js
{
	type: "text",
	text: string,
	x: int, y: int,
	size: int,
	color: string,
	rotation: number,           // Optional: degrees, 0 when omitted
	fontFamily: string,         // Optional: "sans-serif", "serif" or "monospace"; omitted keeps the legacy Verdana sans-serif stack
	bold: boolean,              // Optional: bold text; omitted/false renders regular
	italic: boolean,            // Optional: italic text; omitted/false renders upright
	layer: int
}
```

Text rotation can be changed with `paint.setTextRotation(degrees)` or the `textRotation` setting. Font family, bold and italic can be changed with `paint.setTextFontFamily("sans-serif" | "serif" | "monospace")`, `paint.setTextBold(boolean)`, `paint.setTextItalic(boolean)` or the corresponding settings. With the text tool active, the toolbar shows the **Text angle**, font family, bold and italic controls; they are hidden for other tools so they do not clutter the toolbar. The options apply to new text drawings and are stored on the drawing so all clients render them the same way, and the live preview updates as you change them. Drawings that omit the new optional fields keep rendering with the legacy default font.

Blend (smudge):

```js
{
	type: "blend",
	x: int, y: int,             // First dab position
	size: int,                  // Tool size
	layer: int,
	dabs: [[x, y, radius, "#rrggbb", alpha], ...]
}
```

The blend tool samples colors from the visible layers while dragging and stores every dab with its sampled color and alpha. The dabs are plain, bounded data so clients and a server renderer can replay the exact same smudge stroke.

Spray:

```js
{
	type: "spray",
	x: int, y: int,             // First dab position
	size: int,                  // Brush size
	color: string,
	layer: int,
	dabs: [[x, y, radius], ...]
}
```

The spray tool scatters small dots around the cursor while pressed. Dots are generated once (capped at 800 per stroke), stored in the drawing, and replayed identically on every client.

Paths are used for freehand strokes, eraser strokes, pressure strokes and curves. They are drawn as connected points; a path with only one point is rendered as a dot. If any point has a pressure value, the stroke width follows the pressure at each point.

Live paths
==========

Brush, eraser, pressure and curve tools stream the path being drawn through events. This lets a host application relay the stroke to a server and only finalize it once accepted:

```js
paint.addEventListener("startuserpath", function (event) {
	// event.props is the new path object (see Path above)
});

paint.addEventListener("userpathpoint", function (event) {
	// event.point is [x, y] or [x, y, pressure] in world coordinates
	// event.removePathPoint() removes this point again
});

paint.addEventListener("enduserpath", function (event) {
	// event.removePath(finalize, id) finishes the local user path.
	// Pass finalize = true once the server accepted the stroke.
	event.removePath(true, serverAssignedId);
});
```

Remote live paths are drawn with:

```js
paint.addPath(id, props);          // Start a path with an id and path properties
paint.addPathPoint(id, point);     // Append a point
paint.finalizePath(id);            // Commit it to the public layer
paint.removePath(id);              // Discard it
paint.removePathPoint(id, point);  // Remove a single point
```

Undo and redo
=============

`paint.undo()` and `paint.redo()` do not change layers directly. They dispatch `"undo"` and `"redo"` events so a networked app can ask its server first and update Paint when the server confirms:

```js
paint.addEventListener("undo", function () {
	network.socket.emit("undo");
});

paint.addEventListener("redo", function () {
	network.socket.emit("redo");
});

// When the server confirms an undo of a public drawing with this id:
paint.undodrawings(drawingId, false);

// When the server confirms a redo:
paint.redodrawings(drawingId, drawing);
```

The demo in `demo.html` shows a local implementation for apps without a server: it tracks local drawings and paths, calls `paint.undodrawings(...)` for public paths, and removes/restores local drawings. Undo and redo requests are ignored (and return `false`) while a stroke or placement is in progress; the events return `true` when dispatched. Note that the undo button itself only works when the host app listens for the event, which is the intended design for networked apps.

Saving images
=============

Paint can composite its visible layers into a single image:

```js
// Download the current viewport as a PNG and get its data URL
var png = paint.saveImage("drawing.png");

// Get a canvas of the current viewport instead
var viewCanvas = paint.exportView(true);

// Export a world-coordinate rectangle (from [x, y] to [x1, y1])
var regionUrl = paint.exportImage([0, 0], [500, 300]);
var regionCanvas = paint.exportImage([0, 0], [500, 300], true);

// Add an existing canvas to the page / save it however you like
document.body.appendChild(viewCanvas);
```

Exports include the visible `background`, `public`, and `local` layers in layer order. Hidden layers are skipped, and editor-only overlays such as the grid, path previews, selections, and effect canvas are not included. `exportImage` works in world units (one canvas pixel per world unit); `exportView` uses the current viewport bounds.

Controls
========

Controls can be added to

```js
paint.controlContainer; // Dom element that contains all controllers
```

Adding new tools
================

If you want to add a new tool you have to do 2 things. Add a button and add a event handling function.

## Adding the button ##

The button will look like this:

```js
{
    name: "toolName",
    type: "button",
    image: "images/icons/toolName.png",
    title: "Change tool to toolName",
    value: "toolNameFunction",
    action: this.changeTool.bind(this)
}
```

This object should be added to the createControlArray function.
You should also add your tools name to the toolButtons array.
ToolName and toolNameFunction should be the same because of the selection state of the buttons.

## Adding the event handler ##

The event handler looks like this:

```js
function toolNameFunction (paint, event) {

}
```

This function should be added to 'Paint.tools'.

Possible events are: 

```js
"remove"

{type: "mousedown", ...}
{type: "mousemove", ...}
{type: "mouseup", ...}

{type: "touchstart", ...}
{type: "touchmove", ...}
{type: "touchend", ...}
```

You can then use all methods on the paint object, some you will need are: 

```js
// Returns the coordinates of the event relative to the canvas
// To get relative to the world, do + paint.layer.leftTopX and leftTopY
paint.getCoords(event);

// TiledCanvas objects for the last layer and the local layer
paint.public
paint.local

// The canavas and context on top of all other layers
paint.effectCanvas
paint.effectCanvasCtx
```

### Template: ###

```js
if (event == "remove") {
	delete paint.lastPickerPoint;
	return;
}

// Get the coordinates relative to the world
var targetCoords = paint.getCoords(event);

if ((event.type == "mousedown" || event.type == "touchstart") && !paint.lastPickerPoint) {
	
}

if (event.type == "mouseup" || event.type == "touchend") {
	
}

if (event.type == "mousemove" || event.type == "touchmove") {
	
}
```

Adding new drawing types
========================

TBA
