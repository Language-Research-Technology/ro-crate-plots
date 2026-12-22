/**
 * @fileoverview Writes `lib/vegascripts.js`: the browser code of Vega,
 * Vega-Lite and vega-embed as one string, with the licence files of these
 * packages and everything they depend on, so that pages can include Vega
 * inline and work offline.
 *
 * Run with `npm run vendor-vega` after installing or upgrading Vega; the
 * output is committed.
 *
 * Licence files are copied exactly as they are, each labelled with the file
 * it came from. The generator never writes a licence text itself: a package
 * without a licence file stops it with an error.
 *
 * @author Anton Malko
 * @author Claude Opus 5.5 (Anthropic)
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// The packages whose browser code is vendored, in the order they must load
// (Vega-Lite and vega-embed expect Vega to be loaded first)
const VENDORED = ["vega", "vega-lite", "vega-embed"];

// Names of licence files, as packages use them: LICENSE, LICENSE.txt,
// LICENSE.md, license, LICENCE, LICENSE-MIT.txt, ...
const LICENSE_FILE_PATTERN = /^licen[cs]e/i;

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const OUTPUT = path.join(ROOT, "lib", "vegascripts.js");

// =============================================================================
//  FINDING PACKAGES
// =============================================================================

/**
 * Find the directory of an installed package the way Node does: look in
 * `node_modules` next to the requiring package, then in each parent
 * directory's `node_modules`
 *
 * Files are read by path, so packages' `exports` maps (which block paths
 * like `vega/build/vega.min.js`) don't get in the way.
 *
 * @param {string} name - Package name
 * @param {string} fromDir - Directory of the package that depends on it
 * @returns {string} The package's directory
 * @throws {Error} If the package is not installed
 */
function findPackageDir(name, fromDir) {
    let dir = fromDir;
    while (true) {
        const candidate = path.join(dir, "node_modules", name);
        if (fs.existsSync(path.join(candidate, "package.json"))) {
            return(candidate);
        }
        const parent = path.dirname(dir);
        if (parent === dir) {
            throw new Error(`package "${name}" is not installed ` +
                            `(needed from ${fromDir})`);
        }
        dir = parent;
    }
}

/**
 * The vendored packages and every package they depend on, following the
 * `dependencies` of each `package.json`
 *
 * This includes a few packages whose code isn't in the browser files (e.g.
 * command-line tools used by Vega-Lite); listing their licences too is
 * harmless, and simpler than judging what each minified file contains.
 *
 * @returns {Array.<{name: string, version: string, dir: string}>} Packages in
 *   the order found, each once
 */
export function findPackages() {
    const packages = [];
    const seenDirs = new Set();
    const toVisit = VENDORED.map((name) => ({ name, fromDir: ROOT }));

    while (toVisit.length > 0) {
        const { name, fromDir } = toVisit.shift();
        const dir = findPackageDir(name, fromDir);
        if (seenDirs.has(dir)) {
            continue;
        }
        seenDirs.add(dir);

        const packageFile = path.join(dir, "package.json");
        const packageJson = JSON.parse(fs.readFileSync(packageFile, "utf8"));
        packages.push({ name, version: packageJson.version, dir });

        for (const dependency of Object.keys(packageJson.dependencies || {})) {
            toVisit.push({ name: dependency, fromDir: dir });
        }
    }

    return(packages);
}

// =============================================================================
//  LICENCES
// =============================================================================

/**
 * Read the licence file(s) of each package, exactly as they are
 *
 * @param {Array.<{name: string, version: string, dir: string}>} packages
 * @returns {Array.<{file: string, text: string, package: string}>} One entry
 *   per licence file; `file` is relative to the project root, `package` is
 *   "<name> <version>"
 * @throws {Error} If a package has no licence file
 */
export function readLicenses(packages) {
    const licenses = [];

    for (const pkg of packages) {
        // The package's licence files, in a fixed order
        const files = fs.readdirSync(pkg.dir)
            .filter((file) => LICENSE_FILE_PATTERN.test(file))
            .sort();
        if (files.length === 0) {
            throw new Error(`package "${pkg.name}" (${pkg.dir}) has no ` +
                            "licence file");
        }
        for (const file of files) {
            const fullPath = path.join(pkg.dir, file);
            licenses.push({
                file: path.relative(ROOT, fullPath),
                text: fs.readFileSync(fullPath, "utf8"),
                package: `${pkg.name} ${pkg.version}`,
            });
        }
    }

    return(licenses);
}

/**
 * The comments that carry the licences: each distinct licence text once, in
 * its own comment, headed by the file it was copied from and the packages
 * that have that same text
 *
 * @param {Array.<{file: string, text: string, package: string}>} licenses
 * @param {Object<string, string>} versions - Versions of the vendored packages
 * @returns {string} The comments, ready to go before the code
 * @throws {Error} If a licence text contains "*\/", which would end its
 *   comment early
 */
function licenseComments(licenses, versions) {
    // Group packages by identical licence text, keeping the first file found
    const groups = new Map();
    for (const license of licenses) {
        if (!groups.has(license.text)) {
            groups.set(license.text, { file: license.file, packages: [] });
        }
        groups.get(license.text).packages.push(license.package);
    }

    // A header saying what follows, then each text in its own comment
    const vendored = VENDORED
        .map((name) => `${name} ${versions[name]}`)
        .join(", ");
    const parts = [
        "/*!\n" +
        ` * Browser code of ${vendored},\n` +
        " * and the packages they include.\n" +
        " * Their licence files follow, copied exactly as they are. Above each: the\n" +
        " * file it was copied from, and the packages that have that same file.\n" +
        " */\n"
    ];
    for (const [text, group] of groups) {
        if (text.includes("*/")) {
            throw new Error(`the licence in ${group.file} contains "*/"`);
        }
        let comment = `/*! ==== ${group.file}\n * ==== Licence of:\n`;
        for (const pkg of group.packages) {
            comment += ` *   ${pkg}\n`;
        }
        comment += ` *\n${text}\n*/\n`;
        parts.push(comment);
    }

    return(parts.join(""));
}

// =============================================================================
//  WRITING THE MODULE
// =============================================================================

/**
 * Write a text as a JavaScript template literal, keeping its line breaks
 * visible in the generated file. Only the characters a template literal
 * would otherwise change are escaped: backslashes, backticks, "${", and
 * carriage returns (which would become plain line feeds).
 *
 * @param {string} text - Any text
 * @returns {string} A template literal whose value is exactly `text`
 */
function templateLiteral(text) {
    const escaped = text
        .replaceAll("\\", "\\\\")
        .replaceAll("`", "\\`")
        .replaceAll("${", "\\${")
        .replaceAll("\r", "\\r");
    return("`" + escaped + "`");
}

/**
 * The text of `lib/vegascripts.js`, from the installed packages: the licence
 * comments (`VEGA_LICENSES`), and each package's minified browser build
 * (`VEGA_CODE`). A page includes the licences, then the code.
 *
 * @returns {string} The module's text
 * @throws {Error} If a package has no licence file, or a licence text
 *   contains "*\/" or "</script"
 */
export function moduleText() {
    const packages = findPackages();

    // Versions and minified builds of the vendored packages (found first).
    // "</script" in the code would end an inline <script> early; "<\/script"
    // means the same inside JavaScript strings and regular expressions.
    const versions = {};
    const builds = [];
    for (const name of VENDORED) {
        const pkg = packages.find((p) => p.name === name);
        versions[name] = pkg.version;
        const buildFile = path.join(pkg.dir, "build", `${name}.min.js`);
        const build = fs.readFileSync(buildFile, "utf8");
        builds.push(build.replace(/<\/(script)/gi, "<\\/$1"));
    }

    // The licences, which can't be escaped like the code
    const licenses = licenseComments(readLicenses(packages), versions);
    if (/<\/script/i.test(licenses)) {
        throw new Error('a licence text contains "</script", which would ' +
                        "end the page's script early");
    }

    return("// Generated by scripts/vendor-vega.js (npm run vendor-vega). Do not edit.\n" +
           "// The browser code of Vega, Vega-Lite and vega-embed, with the licence\n" +
           "// files of these packages and of the packages they include.\n\n" +
           "// The licence files, copied exactly as they are; a page includes this\n" +
           "// text before the code\n" +
           `export const VEGA_LICENSES = ${templateLiteral(licenses)};\n\n` +
           "// The minified browser builds, one per line, in the order they load\n" +
           "export const VEGA_CODE = [\n" +
           builds.map((build) => JSON.stringify(build)).join(",\n") +
           '\n].join(";\\n");\n');
}

// Write lib/vegascripts.js when run as a script
if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const text = moduleText();
    fs.writeFileSync(OUTPUT, text);
    const size = Math.round(text.length / 1024);
    console.log(`Wrote ${path.relative(ROOT, OUTPUT)} (${size} KB)`);
}
