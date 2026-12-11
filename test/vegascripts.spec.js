import { strict as assert } from "assert";
import fs from "node:fs";
import { VEGA_LICENSES, VEGA_CODE } from "../lib/vegascripts.js";
import { findPackages, readLicenses, moduleText } from "../scripts/vendor-vega.js";

describe("vendored Vega (lib/vegascripts.js)", () => {
  it("is what the generator produces from the installed packages", () => {
    // Fails after upgrading Vega without rerunning `npm run vendor-vega`, or
    // after editing the generated file by hand
    const file = fs.readFileSync(new URL("../lib/vegascripts.js", import.meta.url), "utf8");
    assert.ok(file === moduleText(), "lib/vegascripts.js is out of date: run `npm run vendor-vega`");
  });

  it("contains every licence file exactly as it is", () => {
    const licenses = readLicenses(findPackages());
    assert.ok(licenses.length > 0);
    for (const license of licenses) {
      assert.ok(VEGA_LICENSES.includes(license.text), `${license.file} is not included verbatim`);
    }
  });

  it("contains no \"</script\", which would end an inline script early", () => {
    assert.ok(!/<\/script/i.test(VEGA_LICENSES + VEGA_CODE));
  });
});
