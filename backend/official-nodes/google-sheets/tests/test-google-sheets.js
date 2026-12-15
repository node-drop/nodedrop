/**
 * Google Sheets Node - Unit Tests
 *
 * Run from NodeDrop with bun run test:nodes
 */

const GoogleSheetsNode = require("../nodes/GoogleSheets.node.js");

describe("Google Sheets Node", () => {
  let node;

  beforeEach(() => {
    node = GoogleSheetsNode;
  });

  describe("normalizeData", () => {
    it("should handle 2D array input", () => {
      const input = [
        ["Name", "Age"],
        ["John", 30],
      ];
      const result = node.normalizeData(input);
      expect(result).toEqual(input);
    });

    it("should convert array of objects to 2D array", () => {
      const input = [
        { Name: "John", Age: 30 },
        { Name: "Jane", Age: 28 },
      ];
      const result = node.normalizeData(input);
      expect(result[0]).toEqual(["Name", "Age"]);
      expect(result[1]).toEqual(["John", 30]);
      expect(result[2]).toEqual(["Jane", 28]);
    });

    it("should handle single row of values", () => {
      const input = ["John", 30, "john@example.com"];
      const result = node.normalizeData(input);
      expect(result).toEqual([input]);
    });

    it("should throw error for non-array input", () => {
      expect(() => node.normalizeData("not an array")).toThrow();
    });

    it("should handle empty array", () => {
      const result = node.normalizeData([]);
      expect(result).toEqual([]);
    });
  });

  describe("resolveValue", () => {
    it("should resolve simple template expressions", () => {
      const value = "{{json.name}}";
      const data = { name: "John" };
      const result = node.resolveValue(value, data);
      expect(result).toBe("John");
    });

    it("should resolve nested template expressions", () => {
      const value = "{{json.user.email}}";
      const data = { user: { email: "john@example.com" } };
      const result = node.resolveValue(value, data);
      expect(result).toBe("john@example.com");
    });

    it("should return original value if path not found", () => {
      const value = "{{json.missing}}";
      const data = { name: "John" };
      const result = node.resolveValue(value, data);
      expect(result).toBe("{{json.missing}}");
    });

    it("should handle non-string values", () => {
      const value = 123;
      const data = {};
      const result = node.resolveValue(value, data);
      expect(result).toBe(123);
    });

    it("should handle multiple expressions in one string", () => {
      const value = "Sheet: {{json.sheet}}, Range: {{json.range}}";
      const data = { sheet: "Sheet1", range: "A1:D10" };
      const result = node.resolveValue(value, data);
      expect(result).toBe("Sheet: Sheet1, Range: A1:D10");
    });
  });

  describe("sleep", () => {
    it("should delay execution", async () => {
      const start = Date.now();
      await node.sleep(100);
      const elapsed = Date.now() - start;
      expect(elapsed).toBeGreaterThanOrEqual(100);
    });
  });

  describe("Node Configuration", () => {
    it("should have correct identifier", () => {
      expect(node.name).toBe("google-sheets");
    });

    it("should have correct category", () => {
      expect(node.category).toBe("action");
    });

    it("should have all required operations", async () => {
      const operations = (await node.loadOptions.getOperations()).map(o => o.value);

      expect(operations).toContain("read");
      expect(operations).toContain("write");
      expect(operations).toContain("append");
      expect(operations).toContain("update");
      expect(operations).toContain("clear");
      expect(operations).toContain("createSheet");
      expect(operations).toContain("deleteSheet");
      expect(operations).toContain("getSheetInfo");
    });

    it("should have credentials configuration", () => {
      expect(node.credentials).toBeDefined();
      expect(node.credentials.length).toBeGreaterThan(0);
    });

    it("should have properties configuration", () => {
      expect(node.properties).toBeDefined();
      expect(node.properties.length).toBeGreaterThan(0);
    });
  });
});
