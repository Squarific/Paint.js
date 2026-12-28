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

// The demo loads jQuery as a separate script tag. Copy the installed npm
// package into place so it is no longer stored in version control.
var jqueryPath = require.resolve("jquery/dist/jquery.min.js");
fs.copyFileSync(jqueryPath, "jquery.js");
