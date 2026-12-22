// Render the example dashboard, and the example's spec files (without data),
// from examples/config/plots-config.json. Run `npm run prep_example_data`
// first, to make the dataset file.

import { renderTemplate } from "../node.js";

const { plots, problems } = await renderTemplate({
    configFile: "./examples/config/plots-config.json",
    outputHTML: "./examples/example_dashboard.html",
    dumpSpecs: "./examples/specs",
});

// Report what didn't work; the page shows it too
for (const problem of problems) {
    console.warn(`Dataset "${problem.name}": ${problem.message}`);
}
for (const plot of plots) {
    if (plot.error !== null) {
        console.warn(`${plot.label}: ${plot.error}`);
    }
    for (const warning of plot.warnings) {
        console.warn(`${plot.label}: ${warning}`);
    }
}
console.log("Wrote examples/example_dashboard.html and examples/specs/ " +
            `(${plots.length} plots)`);
