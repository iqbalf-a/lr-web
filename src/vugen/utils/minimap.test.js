import { describe, expect, it } from "vitest";

import { classColorMap, colorOfClasses, colorRuns } from "./minimap.js";

describe("classColorMap / colorOfClasses", () => {
  const map = classColorMap(".ͼp {color: #c678dd;}\n.ͼx {font-weight: bold;}\n.ͼ10 {color: #7d8799; text-decoration: underline;}");

  it("hanya kelas yang punya warna", () => {
    expect([...map]).toEqual([["ͼp", "#c678dd"], ["ͼ10", "#7d8799"]]);
  });

  it("kelas terakhir yang berwarna menang; tanpa warna -> null", () => {
    expect(colorOfClasses("ͼp ͼx", map)).toBe("#c678dd");
    expect(colorOfClasses("ͼp ͼ10", map)).toBe("#7d8799");
    expect(colorOfClasses("ͼx", map)).toBeNull();
  });
});

describe("colorRuns", () => {
  it("menggabungkan karakter berwarna sama, melewati spasi, tab = 4 kolom", () => {
    const text = "\tif (x) y;";
    const colors = [null, "K", "K", null, null, "V", null, null, null, null];
    expect(colorRuns(text, colors, "D")).toEqual([
      { col: 4, len: 2, color: "K" },
      { col: 7, len: 1, color: "D" },
      { col: 8, len: 1, color: "V" },
      { col: 9, len: 1, color: "D" },
      { col: 11, len: 2, color: "D" },
    ]);
  });

  it("baris kosong / hanya spasi: tanpa potongan", () => {
    expect(colorRuns("   ", [], "D")).toEqual([]);
  });
});
