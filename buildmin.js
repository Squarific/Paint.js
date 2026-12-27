var fs = require("fs");

var dependsOrder = [
	"Controls.js",
	"GradientCreator.js",
	"intro.js",
	"quicksettings.js",
	"spectrum.js",
	"TiledCanvas.js"
];

var bundle = "";
for (var k = 0; k < dependsOrder.length; k++) {
	bundle += fs.readFileSync("depends/" + dependsOrder[k], { encoding: "utf-8" });
}
bundle += fs.readFileSync("Paint.js", { encoding: "utf-8" });
bundle = bundle.replace(/\s+$/, "") + "\n";
fs.writeFileSync("Paint.min.js", bundle, { encoding: "utf-8" });
