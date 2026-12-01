import { describe, expect, it } from "vitest";
import { csvCell, csvTime, toCsv } from "../app/admin/_components/csv";

describe("CSV export", () => {
  it("quotes commas, quotes and line breaks", () => {
    expect(csvCell("Patel, Asha")).toBe('"Patel, Asha"');
    expect(csvCell('Say "hi"')).toBe('"Say ""hi"""');
    expect(csvCell("two\nlines")).toBe('"two\nlines"');
    expect(csvCell(12)).toBe("12");
    expect(csvCell(null)).toBe("");
  });

  it("stops values from running as spreadsheet formulas", () => {
    expect(csvCell("=HYPERLINK(\"http://x\")")).toBe("\"'=HYPERLINK(\"\"http://x\"\")\"");
    expect(csvCell("+91 98765")).toBe("'+91 98765");
    expect(csvCell("-1")).toBe("'-1");
    expect(csvCell("@admin")).toBe("'@admin");
    expect(csvCell(-1)).toBe("-1"); // real numbers stay numbers
  });

  it("builds rows with CRLF and keeps non-English names", () => {
    expect(toCsv([["Name", "Scans"], ["आशा", 3]])).toBe("Name,Scans\r\nआशा,3\r\n");
    expect(csvTime(null)).toBe("");
    expect(csvTime("2026-12-01T08:35:00")).toMatch(/^2026-12-01 \d{2}:\d{2}$/);
  });
});
