import { describe, expect, it } from "vitest";
import {
  buildIpSuggestions,
  deriveSubnetCidr,
  removeIpHistoryEntry,
  updateIpHistoryLabel,
  upsertIpHistory,
  validateIpOrCidr,
} from "../lanIp";

describe("lanIp helpers", () => {
  it("validates IPv4, IPv6, mapped IPv4, and CIDR rules", () => {
    expect(validateIpOrCidr("192.168.1.42")).toMatchObject({
      valid: true,
      normalized: "192.168.1.42",
      isCidr: false,
      isPrivate: true,
    });

    expect(validateIpOrCidr("192.168.1.42/24")).toMatchObject({
      valid: true,
      normalized: "192.168.1.0/24",
      isCidr: true,
      isPrivate: true,
    });

    expect(validateIpOrCidr("::ffff:192.168.1.5")).toMatchObject({
      valid: true,
      normalized: "192.168.1.5",
      isIpv6: false,
      isPrivate: true,
    });

    expect(validateIpOrCidr("8.8.8.8")).toMatchObject({
      valid: true,
      isPrivate: false,
    });

    expect(validateIpOrCidr("0.0.0.0/0")).toMatchObject({
      valid: true,
      isPrivate: false,
    });

    expect(validateIpOrCidr("100.64.5.10")).toMatchObject({
      valid: true,
      isPrivate: true,
    });

    expect(validateIpOrCidr("fe80::1/64")).toMatchObject({
      valid: true,
      isIpv6: true,
      isCidr: true,
      isPrivate: true,
    });

    expect(validateIpOrCidr("192.168.1.0/24", false).valid).toBe(false);
    expect(validateIpOrCidr("999.0.0.1").valid).toBe(false);
    expect(validateIpOrCidr("192.168.1.1/33").valid).toBe(false);
  });

  it("manages IP history with dedupe, labels, and cap", () => {
    let hist = upsertIpHistory([], "192.168.1.10", "My Phone", 100, 3);
    hist = upsertIpHistory(hist, "192.168.1.20", null, 110, 3);
    hist = upsertIpHistory(hist, "192.168.1.10", undefined, 120, 3);
    expect(hist).toHaveLength(2);
    expect(hist[0]).toEqual({ value: "192.168.1.10", label: "My Phone", last_used_secs: 120 });

    hist = updateIpHistoryLabel(hist, "192.168.1.20", "Work Laptop");
    expect(hist[1].label).toBe("Work Laptop");

    hist = upsertIpHistory(hist, "192.168.1.30", null, 130, 3);
    hist = upsertIpHistory(hist, "192.168.1.40", null, 140, 3);
    expect(hist).toHaveLength(3);
    expect(hist.map((e) => e.value)).toEqual(["192.168.1.40", "192.168.1.30", "192.168.1.10"]);

    hist = removeIpHistoryEntry(hist, "192.168.1.30");
    expect(hist.map((e) => e.value)).toEqual(["192.168.1.40", "192.168.1.10"]);
  });

  it("filters suggestions across history, interfaces, and discovered peers", () => {
    const history = [{ value: "192.168.1.42", label: "Pixel Phone", last_used_secs: 100 }];
    const interfaces = [
      {
        name: "wlan0",
        ip: "192.168.1.10",
        is_ipv6: false,
        is_loopback: false,
        is_private: true,
        kind_hint: "wifi",
      },
    ];
    const peers = [
      {
        ip: "192.168.1.77",
        mac: "aa:bb:cc:dd:ee:ff",
        hostname: "nas.local",
        vendor: "Synology",
        interface: "wlan0",
        source: "scan",
        is_reachable: true,
      },
      {
        ip: "192.168.0.204",
        mac: "d4:43:0e:51:4e:ca",
        hostname: null,
        vendor: "Zhejiang Dahua Technology Co., Ltd.",
        interface: "enp7s0",
        source: "arp",
        is_reachable: true,
      },
    ];

    const bindOpts = buildIpSuggestions({
      mode: "bind",
      history,
      interfaces,
      peers,
      query: "wifi",
    });
    expect(bindOpts.map((o) => o.value)).toEqual(["192.168.1.10"]);

    const clientOpts = buildIpSuggestions({
      mode: "client",
      history,
      interfaces,
      peers,
      query: "nas",
    });
    expect(clientOpts.map((o) => o.value)).toEqual(["192.168.1.77"]);
    expect(clientOpts[0].title).toBe("nas.local");
    expect(clientOpts[0].label).toBe("nas.local");

    const vendorMatch = buildIpSuggestions({
      mode: "client",
      history,
      interfaces,
      peers,
      query: "dahua",
    });
    expect(vendorMatch.map((o) => o.value)).toEqual(["192.168.0.204"]);
    expect(vendorMatch[0].subtitle).toContain("Zhejiang Dahua Technology Co., Ltd.");
    expect(vendorMatch[0].label).toBe("Zhejiang Dahua Technology Co., Ltd.");

    const historyMatch = buildIpSuggestions({
      mode: "client",
      history,
      interfaces,
      peers,
      query: "pixel",
    });
    expect(historyMatch.map((o) => o.value)).toEqual(["192.168.1.42"]);
  });

  it("derives /24 subnet CIDR from private IPv4 addresses only", () => {
    expect(deriveSubnetCidr("192.168.1.45")).toBe("192.168.1.0/24");
    expect(deriveSubnetCidr("127.0.0.1")).toBeNull();
    expect(deriveSubnetCidr("0.0.0.0")).toBeNull();
    expect(deriveSubnetCidr("fe80::1")).toBeNull();
  });
});
