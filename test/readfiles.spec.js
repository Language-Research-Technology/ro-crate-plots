import { strict as assert } from "assert";
import fs from "fs";
import os from "os";
import path from "path";
import { readDatasetFiles } from "../lib/readfiles.js";

// A config with one plot per dataset, so every dataset is referenced.
// `datasets` is grouped, as in a config.
function configWith(datasets) {
  const names = Object.values(datasets).flatMap((group) => Object.keys(group));
  return {
    datasets,
    plotList: names.map((name) => ({
      dataset: { name },
      specRecipe: { plotFunction: "barPlotCount", args: {} },
    })),
  };
}

describe("readDatasetFiles", () => {
  let dir;

  // A fresh temporary directory for each test.
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "ro-crate-plots-"));
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  function writeFile(name, text) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text, "utf8");
  }

  // Reads a single file and returns { data, problem }.
  async function readOne(filePath) {
    const config = configWith({ files: { d: filePath } });
    const { files, problems } = await readDatasetFiles(config, dir);
    return { data: files[filePath], problem: problems.files[filePath] };
  }

  describe("CSV files", () => {
    it("reads the data, keeping values as strings and empty cells as null", async () => {
      writeFile("d.csv", "name,age\nAda,36\nLin,\n");
      const { data, problem } = await readOne("d.csv");
      assert.equal(problem, undefined);
      assert.deepEqual(data, [{ name: "Ada", age: "36" }, { name: "Lin", age: null }]);
    });

    it("handles quoted values, CRLF line endings and a byte order mark", async () => {
      writeFile("d.csv", '﻿name,note\r\n"Smith, Ada","said ""hi"""\r\n');
      const { data } = await readOne("d.csv");
      assert.deepEqual(data, [{ name: "Smith, Ada", note: 'said "hi"' }]);
    });

    it("returns no rows for a header-only file", async () => {
      writeFile("d.csv", "a,b\n");
      const { data, problem } = await readOne("d.csv");
      assert.equal(problem, undefined);
      assert.deepEqual(data, []);
    });

    it("matches the .csv extension in any case", async () => {
      writeFile("D.CSV", "a\n1\n");
      const { data } = await readOne("D.CSV");
      assert.deepEqual(data, [{ a: "1" }]);
    });

    it("reports an empty file", async () => {
      writeFile("d.csv", "");
      const { problem } = await readOne("d.csv");
      assert.match(problem, /can't read "d\.csv": the file is empty/);
    });

    it("reports duplicate column names instead of merging them", async () => {
      writeFile("d.csv", "a,b,a,b\n1,2,3,4\n");
      const { data, problem } = await readOne("d.csv");
      assert.equal(data, undefined);
      assert.match(problem, /duplicate column name\(s\) in the header row: "a", "b"/);
    });

    it("reports columns with no name", async () => {
      writeFile("d.csv", "a,,c,\n1,2,3,4\n");
      const { problem } = await readOne("d.csv");
      assert.match(problem, /column\(s\) 2, 4 have no name/);
    });
  });

  describe("JSON files", () => {
    it("reads an array of row objects, keeping JSON types", async () => {
      writeFile("d.json", '[{"name":"Ada","age":36,"born":"1815-12-10"}]');
      const { data, problem } = await readOne("d.json");
      assert.equal(problem, undefined);
      // Dates stay strings: they are not converted to Date objects.
      assert.deepEqual(data, [{ name: "Ada", age: 36, born: "1815-12-10" }]);
    });

    it("reads an object of columns", async () => {
      writeFile("d.json", '{"name":["Ada","Lin"],"age":[36,null]}');
      const { data } = await readOne("d.json");
      assert.deepEqual(data, [{ name: "Ada", age: 36 }, { name: "Lin", age: null }]);
    });

    it("reports invalid JSON", async () => {
      writeFile("d.json", "[{");
      const { problem } = await readOne("d.json");
      assert.match(problem, /can't read "d\.json": .*JSON/);
    });
  });

  describe("finding files", () => {
    it("resolves relative paths against baseDir", async () => {
      writeFile("data/x.csv", "a\n1\n");
      const { data } = await readOne("data/x.csv");
      assert.deepEqual(data, [{ a: "1" }]);
    });

    it("accepts absolute paths", async () => {
      writeFile("x.csv", "a\n1\n");
      const { data } = await readOne(path.join(dir, "x.csv"));
      assert.deepEqual(data, [{ a: "1" }]);
    });

    it("reports a missing file", async () => {
      const { problem } = await readOne("missing.csv");
      assert.match(problem, /file "missing\.csv" was not found/);
    });

    it("reports a file that can't be read", async () => {
      fs.mkdirSync(path.join(dir, "folder.csv"));
      const { problem } = await readOne("folder.csv");
      assert.match(problem, /can't read "folder\.csv"/);
    });
  });

  describe("config validation", () => {
    it("throws on an invalid config before reading anything", async () => {
      const config = configWith({ files: { d: "d.txt" } });
      await assert.rejects(readDatasetFiles(config, dir), /must be a path to a \.csv or \.json file/);
    });
  });

  describe("which files are read", () => {
    it("reads only the files of datasets used by some plot", async () => {
      writeFile("used.csv", "a\n1\n");
      writeFile("unused.csv", "a\n2\n");
      const config = configWith({
        files: { used: "used.csv" },
        memory: { speakers: "T" },
        values: { inline: [] },
      });
      config.datasets.files.unused = "unused.csv";

      const { files, problems } = await readDatasetFiles(config, dir);
      assert.deepEqual(Object.keys(files), ["used.csv"]);
      assert.deepEqual(problems, { files: {} });
    });

    it("reads a file that several datasets name once, under its path", async () => {
      writeFile("x.csv", "a\n1\n");
      const config = configWith({ files: { first: "x.csv", second: "x.csv" } });
      const { files } = await readDatasetFiles(config, dir);
      assert.deepEqual(files, { "x.csv": [{ a: "1" }] });
    });

    it("reads the good files when others fail, giving problems under their paths", async () => {
      writeFile("ok.csv", "a\n1\n");
      const config = configWith({ files: { good: "ok.csv", bad: "missing.csv" } });
      const { files, problems } = await readDatasetFiles(config, dir);

      assert.deepEqual(Object.keys(files), ["ok.csv"]);
      assert.deepEqual(problems,
        { files: { "missing.csv": 'file "missing.csv" was not found' } });
    });
  });
});
