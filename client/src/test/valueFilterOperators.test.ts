import { describe, expect, it } from "vitest";
import {
  filterValuesByCriteria,
  matchesValueOperator,
  matchesValueType
} from "../utils/filterUtils";

describe("matchesValueOperator", () => {
  it("supports contains, equals, startswith, endswith, not contains, and not equals", () => {
    expect(matchesValueOperator("sdcprod.unilever.com", "contains", "UNILEVER")).toBe(true);
    expect(matchesValueOperator("sdcprod.unilever.com", "!contains", "unilever")).toBe(false);
    expect(matchesValueOperator("sdcprod.unilever.com", "!contains", "contoso")).toBe(true);

    expect(matchesValueOperator("2600:387:f:7a32::2", "==", "2600:387:f:7a32::2")).toBe(true);
    expect(matchesValueOperator("2600:387:f:7a32::2", "==", "2600:387")).toBe(false);
    expect(matchesValueOperator("2600:387:f:7a32::2", "!=", "2600:387:f:7a32::2")).toBe(false);
    expect(matchesValueOperator("2600:387:f:7a32::2", "!=", "192.168.1.1")).toBe(true);

    expect(matchesValueOperator("2600:387:f:7a32::2", "startswith", "2600:387")).toBe(true);
    expect(matchesValueOperator("2600:387:f:7a32::2", "startswith", "387")).toBe(false);

    expect(matchesValueOperator("sdcprod.unilever.com", "endswith", ".com")).toBe(true);
    expect(matchesValueOperator("2600:387:f:7a32::2", "endswith", "::2")).toBe(true);
    expect(matchesValueOperator("sdcprod.unilever.com", "endswith", ".org")).toBe(false);
  });

  it("supports numeric comparisons alongside string operators", () => {
    expect(matchesValueOperator("502", ">", "400")).toBe(true);
    expect(matchesValueOperator("3.14", ">=", "3.14")).toBe(true);
    expect(matchesValueOperator("0.25", "<", "1")).toBe(true);
    expect(matchesValueOperator("200", "<=", "200")).toBe(true);
  });
});

describe("matchesValueType", () => {
  it("classifies integers accurately", () => {
    expect(matchesValueType("0", "integer")).toBe(true);
    expect(matchesValueType("200", "integer")).toBe(true);
    expect(matchesValueType("-42", "integer")).toBe(true);
    expect(matchesValueType("+15", "integer")).toBe(true);
    expect(matchesValueType("3.14", "integer")).toBe(false);
    expect(matchesValueType("192.168.1.1", "integer")).toBe(false);
    expect(matchesValueType("abc123", "integer")).toBe(false);
  });

  it("classifies floats accurately without matching IPs or integers", () => {
    expect(matchesValueType("0.0", "float")).toBe(true);
    expect(matchesValueType("3.14159", "float")).toBe(true);
    expect(matchesValueType("-0.125", "float")).toBe(true);
    expect(matchesValueType(".5", "float")).toBe(true);
    expect(matchesValueType("1.25e-4", "float")).toBe(true);
    expect(matchesValueType("200", "float")).toBe(false);
    expect(matchesValueType("192.168.1.1", "float")).toBe(false);
    expect(matchesValueType("1.2.3", "float")).toBe(false);
  });

  it("classifies IPv4 and IPv6 addresses accurately without matching timestamps or MACs", () => {
    expect(matchesValueType("192.168.1.1", "ip")).toBe(true);
    expect(matchesValueType("10.0.0.5:443", "ip")).toBe(true);
    expect(matchesValueType("10.0.0.0/24", "ip")).toBe(true);
    expect(matchesValueType("2600:387:f:7a32::2", "ip")).toBe(true);
    expect(matchesValueType("::1", "ip")).toBe(true);
    expect(matchesValueType("2001:0db8:85a3:0000:0000:8a2e:0370:7334", "ip")).toBe(true);
    expect(matchesValueType("::ffff:192.0.2.128", "ip")).toBe(true);
    expect(matchesValueType("fe80::1%eth0", "ip")).toBe(true);
    expect(matchesValueType("[::1]:8080", "ip")).toBe(true);
    expect(matchesValueType("2600:387::/32", "ip")).toBe(true);

    expect(matchesValueType("999.1.1.1", "ip")).toBe(false);
    expect(matchesValueType("12:34:56", "ip")).toBe(false);
    expect(matchesValueType("00:11:22:33:44:55", "ip")).toBe(false);
    expect(matchesValueType("1:2::3::4", "ip")).toBe(false);
    expect(matchesValueType("sdcprod.unilever.com", "ip")).toBe(false);
    expect(matchesValueType("200", "ip")).toBe(false);
  });

  it("classifies alphanumeric and alphabetic values accurately", () => {
    expect(matchesValueType("TLS12", "alphanumeric")).toBe(true);
    expect(matchesValueType("Block", "alphanumeric")).toBe(true);
    expect(matchesValueType("200", "alphanumeric")).toBe(true);
    expect(matchesValueType("sdcprod.unilever.com", "alphanumeric")).toBe(false);
    expect(matchesValueType("/api/v1/health", "alphanumeric")).toBe(false);
    expect(matchesValueType("192.168.1.1", "alphanumeric")).toBe(false);

    expect(matchesValueType("Block", "alphabetic")).toBe(true);
    expect(matchesValueType("GET", "alphabetic")).toBe(true);
    expect(matchesValueType("TLS12", "alphabetic")).toBe(false);
    expect(matchesValueType("200", "alphabetic")).toBe(false);
    expect(matchesValueType("sdcprod.unilever.com", "alphabetic")).toBe(false);
  });
});

describe("filterValuesByCriteria", () => {
  const mixedValues = [
    "200",
    "404",
    "0.125",
    "3.14",
    "192.168.1.10",
    "2600:387:f:7a32::2",
    "TLS12",
    "Block",
    "Allow",
    "sdcprod.unilever.com"
  ];

  it("filters by value type and operator together", () => {
    expect(filterValuesByCriteria(mixedValues, "", "contains", "integer")).toEqual(["200", "404"]);
    expect(filterValuesByCriteria(mixedValues, "4", "startswith", "integer")).toEqual(["404"]);
    expect(filterValuesByCriteria(mixedValues, "125", "endswith", "float")).toEqual(["0.125"]);
    expect(filterValuesByCriteria(mixedValues, "2600:", "startswith", "ip")).toEqual([
      "2600:387:f:7a32::2"
    ]);
    expect(filterValuesByCriteria(mixedValues, "192.168", "!contains", "ip")).toEqual([
      "2600:387:f:7a32::2"
    ]);
    expect(filterValuesByCriteria(mixedValues, "Block", "!=", "alphabetic")).toEqual(["Allow"]);
    expect(filterValuesByCriteria(mixedValues, "tls12", "==", "alphanumeric")).toEqual(["TLS12"]);
  });
});

