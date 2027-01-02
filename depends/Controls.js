function Controls (container, controls) {
	this.controls = controls || [];
	this.byName = {};
    this.container = container;

	this.buildControls();
}

// Removes everything from the container and
// Creates the given controls, includes adding them to .byName
Controls.prototype.buildControls = function buildControls () {
	// Empty the container
	while (this.container.firstChild) {
		this.container.removeChild(this.container.firstChild);
	}

	// Create each controler from its definition
	// Add to the container and .byName
	for (var cKey = 0; cKey < this.controls.length; cKey++) {
		var control = this.createControl(this.controls[cKey])
		this.container.appendChild(control.containerAppend);
		this.byName[this.controls[cKey].name] = control;
		if (typeof control.executeAfterAppend == "function") {
			control.executeAfterAppend();
		}
	}
};

// Adds a single control at runtime. Optionally insert it before another named control.
Controls.prototype.addControl = function addControl (control, beforeName) {
	if (!control || !control.name || this.byName[control.name]) return null;

	var built = this.createControl(control);
	if (!built || !built.containerAppend) return null;

	var insertIndex = this.controls.length;
	var beforeControl = null;
	if (beforeName) {
		for (var k = 0; k < this.controls.length; k++) {
			if (this.controls[k].name === beforeName) {
				insertIndex = k;
				beforeControl = this.byName[beforeName];
				break;
			}
		}
	}

	if (beforeControl && beforeControl.containerAppend && beforeControl.containerAppend.parentNode === this.container) {
		this.container.insertBefore(built.containerAppend, beforeControl.containerAppend);
	} else {
		this.container.appendChild(built.containerAppend);
	}
	this.controls.splice(insertIndex, 0, control);
	this.byName[control.name] = built;

	if (typeof built.executeAfterAppend == "function") {
		built.executeAfterAppend();
	}
	return built;
};

// CreateControl calls the constructor for the given control
Controls.prototype.createControl = function createControl (control) {
	if (typeof this.constructors[control.type] == "function") {
		return this.constructors[control.type](control);
	}

	// Control is not defined
	console.error("Unknown control: " + control.type, control);
	return {
		containerAppend: document.createTextNode("Unknown control: " + control.type)
	};
};

// Object that holds all the contruction functions for the controllers
// A construction object should return whatever should be stored in .byName["nameOfTheControl"]
// The returned object should at least have:
//{
//	input: domElement,              //DomElement of which .value can be get and set,
//	containerAppend: domElement,    // Element that should be appended to the container
//}
Controls.prototype.constructors = {};

Controls.prototype.defaultColorPalette = [
	["#000000", "#555555", "#aaaaaa", "#ffffff"],
	["#ff0000", "#ff7f00", "#ffff00", "#00ff00", "#00ffff", "#0000ff", "#7f00ff", "#ff00ff"],
	["#7f0000", "#7f3f00", "#7f7f00", "#007f00", "#007f7f", "#00007f", "#3f007f", "#7f007f"],
	["#ff9999", "#ffcc99", "#ffff99", "#99ff99", "#99ffff", "#9999ff", "#cc99ff", "#ff99ff"]
];

Controls.prototype.constructors.button = function createButton (control) {
	var input = document.createElement("div");
	input.className = (control.classAppend || "") + "control-button";
	if (control.name)
		input.setAttribute("data-control-name", control.name);

	if (control.value)
		input.value = control.value;

	if (control.text)
		input.appendChild(document.createTextNode(control.text));

	var accessibleName = control.alt || control.title || control.text || control.name || "";

	if (control.image) {
		var img = input.appendChild(document.createElement("img"));
		img.src = control.image;
		img.alt = accessibleName;
	}

	if (control.title)
		input.title = control.title;
	if (accessibleName)
		input.setAttribute("aria-label", accessibleName);

	if (control.data)
		for (var datakey in control.data)
			input.setAttribute("data-" + datakey, control.data[datakey]);

	input.addEventListener("click", function (event) {
		control.action(input.value);
		event.preventDefault();
	});

	return {
		input: input,
		containerAppend: input
	}
};

Controls.prototype.constructors.integer = function createIntegerInput (control) {
	var container = document.createElement("div");
	container.className = (control.classAppend || "") + "control-integer";
	if (control.name)
		container.setAttribute("data-control-name", control.name);

	// Create the actual input field
	var input = document.createElement("input");
	input.type = control.range ? "range" : "number";
	input.value = control.value;
	input.className = (control.classAppend || "") + "control-integer-input";

	if (control.text)
		input.placeholder = control.text;

	if (control.title)
		input.title = control.title;
	if (control.title || control.text)
		input.setAttribute("aria-label", control.title || control.text);

	if (control.max)
		input.max = control.max;

	if (control.min)
		input.min = control.min;

	if (control.data)
		for (var datakey in control.data)
			input.setAttribute("data-" + datakey, control.data[datakey]);
	
	var integerOutput = container.appendChild(document.createElement("div"));
	integerOutput.className = "control-integer-output";
	integerOutput.textContent = '0';
	
	input.addEventListener("input", function () {
		//integerOutput.textContent = input.value;
		control.action(input.value, true);
	});

	var valueLabel = control.text || control.title || control.name || "value";
	var decreaseLabel = control.decreaseTitle || ("Decrease " + valueLabel);
	var increaseLabel = control.increaseTitle || ("Increase " + valueLabel);

	// Create the minus button
	var minusButton = container.appendChild(this.button({
		text: "-",
		title: decreaseLabel,
		alt: decreaseLabel,
		action: function () {
			var max = parseInt(input.max || Infinity);
			var nextValue = parseInt(input.value) - 1;
			input.value = Math.min(max, nextValue);
			control.action(input.value, true);
		}
	}).containerAppend);

	// Append the input
	container.appendChild(input);

	// Create a plus button
	container.appendChild(this.button({
		text: "+",
		title: increaseLabel,
		alt: increaseLabel,
		action: function () {
			var max = parseInt(input.max || Infinity);
			var nextValue = parseInt(input.value) + 1;
			input.value = Math.min(max, nextValue);
			control.action(input.value, true);
		}
	}).containerAppend);

	return {
		input: input,
		integerOutput: integerOutput,
		containerAppend: container
	}
};

Controls.prototype.constructors.text = function createTextInput (control) {
	// Create the actual input field
	var input = document.createElement("input");
	input.type = "text";
	input.value = control.value;
	input.className = (control.classAppend || "") + "control-text-input";
	if (control.name)
		input.setAttribute("data-control-name", control.name);

	if (control.text)
		input.placeholder = control.text;

	if (control.title)
		input.title = control.title;

	if (control.max)
		input.max = control.max;

	if (control.min)
		input.min = control.min;

	if (control.data)
		for (var datakey in control.data)
			input.setAttribute("data-" + datakey, control.data[datakey]);

	input.addEventListener("input", function () {
		control.action(input.value);
	});

	return {
		input: input,
		containerAppend: input
	}
};

Controls.prototype.constructors.select = function createSelectInput (control) {
	var wrapper = document.createElement("label");
	wrapper.className = (control.classAppend || "") + "control-select";
	if (control.name)
		wrapper.setAttribute("data-control-name", control.name);

	if (control.text) {
		var label = wrapper.appendChild(document.createElement("span"));
		label.className = "control-select-label";
		label.textContent = control.text;
	}

	var select = document.createElement("select");
	select.className = "control-select-input";
	if (control.title) {
		select.title = control.title;
		select.setAttribute("aria-label", control.title);
	} else if (control.text) {
		select.setAttribute("aria-label", control.text);
	}

	var options = control.options || [];
	for (var k = 0; k < options.length; k++) {
		var option = options[k];
		var optionElement = select.appendChild(document.createElement("option"));
		if (typeof option === "string") {
			optionElement.value = option;
			optionElement.textContent = option;
		} else {
			optionElement.value = option.value;
			optionElement.textContent = typeof option.label !== "undefined" ? option.label : option.value;
		}
	}
	if (typeof control.value !== "undefined") select.value = control.value;
	select.addEventListener("change", function () {
		control.action(select.value);
	});
	wrapper.appendChild(select);

	return {
		input: select,
		containerAppend: wrapper
	}
};

Controls.prototype.constructors.toggle = function createToggleInput (control) {
	var input = document.createElement("button");
	input.type = "button";
	input.className = (control.classAppend || "") + "control-button";
	if (control.name)
		input.setAttribute("data-control-name", control.name);
	if (control.text)
		input.textContent = control.text;
	if (control.title) {
		input.title = control.title;
		input.setAttribute("aria-label", control.title);
	}

	var state = !!control.value;
	function syncState () {
		input.setAttribute("aria-pressed", state ? "true" : "false");
		input.classList.toggle("paint-toggle-active", state);
	}
	input.addEventListener("click", function (event) {
		event.preventDefault();
		state = !state;
		syncState();
		control.action(state);
	});
	syncState();

	return {
		input: input,
		containerAppend: input,
		setValue: function (value) {
			state = !!value;
			syncState();
			return state;
		}
	}
};

Controls.prototype.constructors.color = function createColorInput (control) {
	// Create the actual input field
	var input = document.createElement("input");
	input.type = "text";
	input.value = control.value;
	input.className = (control.classAppend || "") + "control-color-input";
	if (control.name)
		input.setAttribute("data-control-name", control.name);

	if (control.data)
		for (var datakey in control.data)
			input.setAttribute("data-" + datakey, control.data[datakey]);

	var returnData = {
		input: input,
		containerAppend: input,
		executeAfterAppend: function () {
			var spectrum = $(input).spectrum({
				showAlpha: true,
				showInput: true,
				showInitial: true,
				preferredFormat: "rgb",
				showPalette: true,
				palette: control.palette || Controls.prototype.defaultColorPalette,
				maxSelectionSize: 32,
				clickoutFiresChange: true,
				localStorageKey: typeof control.paletteStorageKey !== "undefined" ? control.paletteStorageKey : "paintjs-palette",
				colorModelStorageKey: typeof control.colorModelStorageKey !== "undefined" ? control.colorModelStorageKey : "paintjs-color-model",
				move: function (color) {
					control.action(color);
				}
			});
		}
	};

	return returnData;
};

Controls.prototype.constructors.gradient = function createGradientInput (control) {
	var gradientDom = document.createElement("div");
	gradientDom.className = (control.classAppend || "") + "control-gradient";

	var gradientCreator = new GradientCreator(gradientDom);
	gradientCreator.addEventListener("change", control.action)

	return {
		input: gradientDom,
		containerAppend: gradientDom,
		gradientCreator: gradientCreator
	};
};