use std::collections::{HashMap, HashSet};
use std::io::ErrorKind;
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr};
use std::sync::Arc;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tokio::net::TcpStream;
use tokio::sync::Semaphore;

use crate::config::store::LanIpHistoryEntry;
use crate::error::{XolenError, XolenResult};

pub const MAX_IP_HISTORY: usize = 20;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum IpRule {
    Exact(IpAddr),
    Cidr { network: IpAddr, prefix_len: u8 },
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct IpRuleValidation {
    pub valid: bool,
    pub normalized: String,
    pub is_cidr: bool,
    pub is_private: bool,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct NetworkInterfaceInfo {
    pub name: String,
    pub ip: String,
    pub is_ipv6: bool,
    pub is_loopback: bool,
    pub is_private: bool,
    pub kind_hint: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct LanPeerInfo {
    pub ip: String,
    pub mac: Option<String>,
    pub hostname: Option<String>,
    #[serde(default)]
    pub vendor: Option<String>,
    pub interface: Option<String>,
    pub source: String,
    pub is_reachable: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct FirewallStatus {
    pub supported: bool,
    pub backend: Option<String>,
    pub active: bool,
    pub rules_summary: Option<String>,
    pub apply_command: Option<String>,
    pub remove_command: Option<String>,
    pub commands_preview: Vec<String>,
    pub note: Option<String>,
}

/// Canonicalizes IPv4-mapped IPv6 addresses (`::ffff:192.168.1.5`) to plain IPv4.
pub fn canonicalize_ip(ip: IpAddr) -> IpAddr {
    match ip {
        IpAddr::V6(v6) => match v6.to_ipv4_mapped() {
            Some(v4) => IpAddr::V4(v4),
            None => IpAddr::V6(v6),
        },
        other => other,
    }
}

pub fn is_private_or_local_ip(ip: IpAddr) -> bool {
    match canonicalize_ip(ip) {
        IpAddr::V4(v4) => {
            let octets = v4.octets();
            let is_cgnat = octets[0] == 100 && (64..=127).contains(&octets[1]);
            v4.is_private()
                || v4.is_loopback()
                || v4.is_link_local()
                || v4.is_unspecified()
                || is_cgnat
        }
        IpAddr::V6(v6) => {
            let seg0 = v6.segments()[0];
            let is_ula = (seg0 & 0xfe00) == 0xfc00;
            let is_link_local = (seg0 & 0xffc0) == 0xfe80;
            v6.is_loopback() || v6.is_unspecified() || is_ula || is_link_local
        }
    }
}

fn mask_ipv4(ip: Ipv4Addr, prefix_len: u8) -> Ipv4Addr {
    if prefix_len == 0 {
        return Ipv4Addr::new(0, 0, 0, 0);
    }
    let mask = u32::MAX << (32 - prefix_len);
    Ipv4Addr::from(u32::from(ip) & mask)
}

fn broadcast_ipv4(ip: Ipv4Addr, prefix_len: u8) -> Ipv4Addr {
    if prefix_len == 0 {
        return Ipv4Addr::new(255, 255, 255, 255);
    }
    let mask = u32::MAX << (32 - prefix_len);
    Ipv4Addr::from(u32::from(ip) | !mask)
}

fn mask_ipv6(ip: Ipv6Addr, prefix_len: u8) -> Ipv6Addr {
    if prefix_len == 0 {
        return Ipv6Addr::from(0u128);
    }
    let mask = u128::MAX << (128 - prefix_len);
    Ipv6Addr::from(u128::from(ip) & mask)
}

fn end_ipv6(ip: Ipv6Addr, prefix_len: u8) -> Ipv6Addr {
    if prefix_len == 0 {
        return Ipv6Addr::from(u128::MAX);
    }
    let mask = u128::MAX << (128 - prefix_len);
    Ipv6Addr::from(u128::from(ip) | !mask)
}

pub fn is_private_or_local_rule(rule: &IpRule) -> bool {
    match *rule {
        IpRule::Exact(ip) => is_private_or_local_ip(ip),
        IpRule::Cidr {
            network,
            prefix_len,
        } => {
            if prefix_len == 0 {
                return false;
            }
            match network {
                IpAddr::V4(v4) => {
                    is_private_or_local_ip(IpAddr::V4(mask_ipv4(v4, prefix_len)))
                        && is_private_or_local_ip(IpAddr::V4(broadcast_ipv4(v4, prefix_len)))
                }
                IpAddr::V6(v6) => {
                    is_private_or_local_ip(IpAddr::V6(mask_ipv6(v6, prefix_len)))
                        && is_private_or_local_ip(IpAddr::V6(end_ipv6(v6, prefix_len)))
                }
            }
        }
    }
}

pub fn format_rule(rule: &IpRule) -> String {
    match rule {
        IpRule::Exact(ip) => ip.to_string(),
        IpRule::Cidr {
            network,
            prefix_len,
        } => format!("{network}/{prefix_len}"),
    }
}

pub fn parse_ip_rule(raw: &str) -> Result<IpRule, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("IP address or CIDR cannot be empty".to_string());
    }

    if let Some((ip_part, prefix_part)) = trimmed.split_once('/') {
        let ip_clean = ip_part.trim().trim_start_matches('[').trim_end_matches(']');
        let ip: IpAddr = ip_clean
            .parse()
            .map_err(|_| format!("Invalid IP address in CIDR: \"{trimmed}\""))?;
        let ip = canonicalize_ip(ip);
        let prefix_len: u8 = prefix_part
            .trim()
            .parse()
            .map_err(|_| format!("Invalid CIDR prefix length in \"{trimmed}\""))?;

        match ip {
            IpAddr::V4(v4) => {
                if prefix_len > 32 {
                    return Err("IPv4 CIDR prefix must be between 0 and 32".to_string());
                }
                if prefix_len == 32 {
                    Ok(IpRule::Exact(IpAddr::V4(v4)))
                } else {
                    Ok(IpRule::Cidr {
                        network: IpAddr::V4(mask_ipv4(v4, prefix_len)),
                        prefix_len,
                    })
                }
            }
            IpAddr::V6(v6) => {
                if prefix_len > 128 {
                    return Err("IPv6 CIDR prefix must be between 0 and 128".to_string());
                }
                if prefix_len == 128 {
                    Ok(IpRule::Exact(IpAddr::V6(v6)))
                } else {
                    Ok(IpRule::Cidr {
                        network: IpAddr::V6(mask_ipv6(v6, prefix_len)),
                        prefix_len,
                    })
                }
            }
        }
    } else {
        let ip_clean = trimmed.trim_start_matches('[').trim_end_matches(']');
        let ip: IpAddr = ip_clean
            .parse()
            .map_err(|_| format!("Invalid IP address or CIDR: \"{trimmed}\""))?;
        Ok(IpRule::Exact(canonicalize_ip(ip)))
    }
}

pub fn validate_ip_rule(raw: &str) -> IpRuleValidation {
    match parse_ip_rule(raw) {
        Ok(rule) => IpRuleValidation {
            valid: true,
            normalized: format_rule(&rule),
            is_cidr: matches!(rule, IpRule::Cidr { .. }),
            is_private: is_private_or_local_rule(&rule),
            error: None,
        },
        Err(err) => IpRuleValidation {
            valid: false,
            normalized: raw.trim().to_string(),
            is_cidr: raw.contains('/'),
            is_private: false,
            error: Some(err),
        },
    }
}

pub fn compile_allowlist(raw_rules: &[String]) -> Result<Vec<IpRule>, String> {
    let mut rules = Vec::new();
    for raw in raw_rules {
        let trimmed = raw.trim();
        if trimmed.is_empty() {
            continue;
        }
        rules.push(parse_ip_rule(trimmed)?);
    }
    Ok(rules)
}

pub fn ip_matches_rule(ip: IpAddr, rule: &IpRule) -> bool {
    let peer = canonicalize_ip(ip);
    match (peer, *rule) {
        (IpAddr::V4(p), IpRule::Exact(IpAddr::V4(target))) => p == target,
        (IpAddr::V6(p), IpRule::Exact(IpAddr::V6(target))) => p == target,
        (
            IpAddr::V4(p),
            IpRule::Cidr {
                network: IpAddr::V4(net),
                prefix_len,
            },
        ) => mask_ipv4(p, prefix_len) == net,
        (
            IpAddr::V6(p),
            IpRule::Cidr {
                network: IpAddr::V6(net),
                prefix_len,
            },
        ) => mask_ipv6(p, prefix_len) == net,
        _ => false,
    }
}

/// Evaluates whether `peer_ip` may access the server given the allowlist.
/// - Empty allowlist: open to all clients.
/// - Non-empty allowlist: strict deny-by-default unless `peer_ip` matches a rule
///   (or is loopback when `allow_localhost` is true).
pub fn is_ip_allowed(peer_ip: IpAddr, rules: &[IpRule], allow_localhost: bool) -> bool {
    if rules.is_empty() {
        return true;
    }
    let peer = canonicalize_ip(peer_ip);
    if allow_localhost && peer.is_loopback() {
        return true;
    }
    rules.iter().any(|r| ip_matches_rule(peer, r))
}

pub fn parse_bind_ip(raw: Option<&str>) -> Result<IpAddr, String> {
    let Some(s) = raw.map(str::trim).filter(|s| !s.is_empty()) else {
        return Ok(IpAddr::V4(Ipv4Addr::UNSPECIFIED));
    };
    let clean = s.trim_start_matches('[').trim_end_matches(']');
    clean
        .parse::<IpAddr>()
        .map(canonicalize_ip)
        .map_err(|_| format!("Invalid bind IP address: \"{s}\""))
}

pub fn format_host_for_url(ip: IpAddr) -> String {
    match canonicalize_ip(ip) {
        IpAddr::V4(v4) => v4.to_string(),
        IpAddr::V6(v6) => format!("[{v6}]"),
    }
}

/// Upserts an IP/CIDR entry into a history list, deduping case-insensitively,
/// preserving any existing label when `label` is `None`, ordering newest first,
/// and capping length at `cap`.
pub fn upsert_ip_history(
    history: &mut Vec<LanIpHistoryEntry>,
    value: &str,
    label: Option<String>,
    now_secs: u64,
    cap: usize,
) {
    let clean_val = value.trim();
    if clean_val.is_empty() {
        return;
    }
    let clean_label = label
        .map(|l| l.trim().to_string())
        .filter(|l| !l.is_empty());

    let existing_label = history
        .iter()
        .find(|e| e.value.eq_ignore_ascii_case(clean_val))
        .and_then(|e| e.label.clone());

    history.retain(|e| !e.value.eq_ignore_ascii_case(clean_val));
    history.insert(
        0,
        LanIpHistoryEntry {
            value: clean_val.to_string(),
            label: clean_label.or(existing_label),
            last_used_secs: now_secs,
        },
    );
    history.truncate(cap);
}

fn classify_interface(name: &str, is_loopback: bool, ip: IpAddr) -> String {
    if is_loopback {
        return "loopback".to_string();
    }
    let lower = name.to_lowercase();
    if lower.starts_with("wl") || lower.contains("wifi") || lower.contains("wlan") {
        return "wifi".to_string();
    }
    if lower.starts_with("en") || lower.starts_with("eth") {
        return "ethernet".to_string();
    }
    if lower.starts_with("tailscale")
        || lower.starts_with("wg")
        || lower.starts_with("tun")
        || lower.starts_with("tap")
        || lower.starts_with("ppp")
        || matches!(ip, IpAddr::V4(v4) if v4.octets()[0] == 100 && (64..=127).contains(&v4.octets()[1]))
    {
        return "vpn".to_string();
    }
    if lower.starts_with("ap") || lower.contains("hotspot") || lower.starts_with("rndis") {
        return "hotspot".to_string();
    }
    if lower.starts_with("docker")
        || lower.starts_with("br-")
        || lower.starts_with("virbr")
        || lower.starts_with("veth")
        || lower.starts_with("vbox")
    {
        return "virtual".to_string();
    }
    "network".to_string()
}

/// Enumerates local network interfaces & IP addresses for bind selection.
pub fn list_local_interfaces() -> Vec<NetworkInterfaceInfo> {
    let mut seen = HashSet::new();
    let mut items = Vec::new();

    if let Ok(ifas) = local_ip_address::list_afinet_netifas() {
        for (name, ip) in ifas {
            let ip = canonicalize_ip(ip);
            let ip_str = ip.to_string();
            if !seen.insert(ip_str.clone()) {
                continue;
            }
            let is_loopback = ip.is_loopback();
            let kind_hint = classify_interface(&name, is_loopback, ip);
            items.push(NetworkInterfaceInfo {
                name,
                ip: ip_str,
                is_ipv6: ip.is_ipv6(),
                is_loopback,
                is_private: is_private_or_local_ip(ip),
                kind_hint,
            });
        }
    }

    // Ensure loopback IPv4 is always available even if enumeration failed/omitted it
    if seen.insert("127.0.0.1".to_string()) {
        items.push(NetworkInterfaceInfo {
            name: "lo".to_string(),
            ip: "127.0.0.1".to_string(),
            is_ipv6: false,
            is_loopback: true,
            is_private: true,
            kind_hint: "loopback".to_string(),
        });
    }

    let primary_ip = local_ip_address::local_ip()
        .ok()
        .map(|ip| canonicalize_ip(ip).to_string());

    items.sort_by(|a, b| {
        let a_primary = primary_ip.as_deref() == Some(a.ip.as_str());
        let b_primary = primary_ip.as_deref() == Some(b.ip.as_str());
        b_primary
            .cmp(&a_primary)
            .then_with(|| a.is_ipv6.cmp(&b.is_ipv6))
            .then_with(|| a.is_loopback.cmp(&b.is_loopback))
            .then_with(|| {
                let rank = |k: &str| match k {
                    "wifi" => 0,
                    "ethernet" => 1,
                    "hotspot" => 2,
                    "vpn" => 3,
                    "network" => 4,
                    "virtual" => 5,
                    "loopback" => 6,
                    _ => 7,
                };
                rank(&a.kind_hint).cmp(&rank(&b.kind_hint))
            })
            .then_with(|| a.ip.cmp(&b.ip))
    });

    items
}

/// Parses Linux `/proc/net/arp` text into neighbor entries.
pub fn parse_proc_net_arp(content: &str) -> Vec<LanPeerInfo> {
    let mut peers = Vec::new();
    for line in content.lines().skip(1) {
        let cols: Vec<&str> = line.split_whitespace().collect();
        if cols.len() < 6 {
            continue;
        }
        let ip_str = cols[0];
        let flags = cols[2];
        let mac = cols[3];
        let iface = cols[5];
        if flags == "0x0" || mac == "00:00:00:00:00:00" {
            continue;
        }
        if ip_str.parse::<IpAddr>().is_err() {
            continue;
        }
        peers.push(LanPeerInfo {
            ip: ip_str.to_string(),
            mac: Some(mac.to_lowercase()),
            hostname: None,
            vendor: None,
            interface: Some(iface.to_string()),
            source: "arp".to_string(),
            is_reachable: true,
        });
    }
    peers
}

/// Parses `ip neigh show` output into neighbor entries.
pub fn parse_ip_neigh(content: &str) -> Vec<LanPeerInfo> {
    let mut peers = Vec::new();
    for line in content.lines() {
        let cols: Vec<&str> = line.split_whitespace().collect();
        if cols.is_empty() {
            continue;
        }
        let Ok(ip) = cols[0].parse::<IpAddr>() else {
            continue;
        };
        let ip = canonicalize_ip(ip);
        let state = cols.last().copied().unwrap_or("");
        if state.eq_ignore_ascii_case("FAILED") || state.eq_ignore_ascii_case("INCOMPLETE") {
            continue;
        }
        let mut iface = None;
        let mut mac = None;
        let mut i = 1;
        while i + 1 < cols.len() {
            match cols[i] {
                "dev" => iface = Some(cols[i + 1].to_string()),
                "lladdr" => mac = Some(cols[i + 1].to_lowercase()),
                _ => {}
            }
            i += 1;
        }
        let is_reachable = matches!(
            state.to_uppercase().as_str(),
            "REACHABLE" | "STALE" | "DELAY" | "PROBE" | "PERMANENT"
        );
        peers.push(LanPeerInfo {
            ip: ip.to_string(),
            mac,
            hostname: None,
            vendor: None,
            interface: iface,
            source: "neighbor".to_string(),
            is_reachable,
        });
    }
    peers
}

/// Parses `/etc/hosts` lines into an `ip -> hostname` map (skips loopback/unspecified).
pub fn parse_etc_hosts(content: &str) -> HashMap<String, String> {
    let mut map = HashMap::new();
    for line in content.lines() {
        let trimmed = line.split('#').next().unwrap_or("").trim();
        if trimmed.is_empty() {
            continue;
        }
        let mut parts = trimmed.split_whitespace();
        let Some(ip_str) = parts.next() else { continue };
        let Ok(ip) = ip_str.parse::<IpAddr>() else {
            continue;
        };
        let ip = canonicalize_ip(ip);
        if ip.is_loopback() || ip.is_unspecified() {
            continue;
        }
        if let Some(host) = parts.next() {
            if !host.eq_ignore_ascii_case("localhost") {
                map.entry(ip.to_string())
                    .or_insert_with(|| host.trim_end_matches('.').to_string());
            }
        }
    }
    map
}

/// Extracts a human-friendly device name from an mDNS resolved service.
pub fn clean_mdns_display_name(
    fullname: &str,
    service_type: &str,
    hostname: &str,
) -> Option<String> {
    let clean_host = hostname.trim().trim_end_matches('.');
    let raw_instance = fullname
        .strip_suffix(service_type)
        .unwrap_or(fullname)
        .trim()
        .trim_end_matches('.');

    // Strip Avahi's trailing ` [aa:bb:cc:dd:ee:ff]` MAC suffix on `_workstation._tcp`.
    let cleaned_instance = if let Some(idx) = raw_instance.rfind(" [") {
        if raw_instance.ends_with(']') && raw_instance.len() - idx >= 18 {
            raw_instance[..idx].trim()
        } else {
            raw_instance
        }
    } else {
        raw_instance
    };

    if !cleaned_instance.is_empty()
        && !cleaned_instance.eq_ignore_ascii_case("XOLEN LAN Server")
    {
        return Some(cleaned_instance.to_string());
    }
    if !clean_host.is_empty() {
        return Some(clean_host.to_string());
    }
    None
}

const MDNS_DISCOVERY_SERVICES: &[&str] = &[
    "_workstation._tcp.local.",
    "_device-info._tcp.local.",
    "_companion-link._tcp.local.",
    "_airplay._tcp.local.",
    "_googlecast._tcp.local.",
    "_http._tcp.local.",
    "_ssh._tcp.local.",
    "_smb._tcp.local.",
    "_ipp._tcp.local.",
];

/// Browses common mDNS/Bonjour services for a short window to discover LAN devices
/// along with their human-friendly device names and `.local` hostnames.
pub fn discover_mdns_device_names(timeout_ms: u64) -> HashMap<String, String> {
    use mdns_sd::{ServiceDaemon, ServiceEvent};
    use std::time::Instant;

    let mut names: HashMap<String, String> = HashMap::new();
    let Ok(daemon) = ServiceDaemon::new() else {
        return names;
    };

    let mut receivers = Vec::new();
    for &svc in MDNS_DISCOVERY_SERVICES {
        if let Ok(rx) = daemon.browse(svc) {
            receivers.push((svc, rx));
        }
    }
    if receivers.is_empty() {
        let _ = daemon.shutdown();
        return names;
    }

    let deadline = Instant::now() + Duration::from_millis(timeout_ms.max(200));
    while Instant::now() < deadline {
        let mut saw_any = false;
        for (svc, rx) in &receivers {
            while let Ok(evt) = rx.try_recv() {
                saw_any = true;
                if let ServiceEvent::ServiceResolved(info) = evt {
                    let Some(display) = clean_mdns_display_name(
                        info.get_fullname(),
                        svc,
                        info.get_hostname(),
                    ) else {
                        continue;
                    };
                    for v4 in info.get_addresses_v4() {
                        let ip = IpAddr::V4(v4);
                        if ip.is_loopback() || ip.is_unspecified() {
                            continue;
                        }
                        let ip_str = ip.to_string();
                        names
                            .entry(ip_str)
                            .and_modify(|existing| {
                                // Prefer a friendly device name over a plain `.local` hostname.
                                let existing_is_host = existing.ends_with(".local");
                                let new_is_host = display.ends_with(".local");
                                if existing_is_host && !new_is_host {
                                    *existing = display.clone();
                                }
                            })
                            .or_insert_with(|| display.clone());
                    }
                }
            }
        }
        if !saw_any {
            std::thread::sleep(Duration::from_millis(40));
        }
    }

    let _ = daemon.shutdown();
    names
}

/// Normalizes a MAC address string into an uppercase 6-hex-char OUI prefix (`AABBCC`).
pub fn mac_oui_prefix(mac: &str) -> Option<String> {
    let hex: String = mac.chars().filter(|c| c.is_ascii_hexdigit()).collect();
    if hex.len() < 6 {
        return None;
    }
    Some(hex[..6].to_ascii_uppercase())
}

/// Returns `true` when the MAC has the IEEE locally-administered bit set
/// (commonly used by Android, iOS, and Windows Wi-Fi MAC randomization).
pub fn is_randomized_mac(mac: &str) -> bool {
    let hex: String = mac.chars().filter(|c| c.is_ascii_hexdigit()).collect();
    if hex.len() < 2 {
        return false;
    }
    u8::from_str_radix(&hex[..2], 16)
        .map(|first| (first & 0x02) != 0)
        .unwrap_or(false)
}

/// Parses IEEE `oui.txt` (`AABBCC (base 16) Org Name`) or `nmap-mac-prefixes` (`AABBCC Org Name`).
pub fn parse_oui_database(content: &str) -> HashMap<String, String> {
    let mut map = HashMap::new();
    for line in content.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        if let Some((prefix, rest)) = trimmed.split_once("(base 16)") {
            let key = prefix.trim().to_ascii_uppercase();
            let org = rest.trim();
            if key.len() == 6
                && key.chars().all(|c| c.is_ascii_hexdigit())
                && !org.is_empty()
                && !org.eq_ignore_ascii_case("Private")
            {
                map.entry(key).or_insert_with(|| org.to_string());
            }
        } else if let Some((first, rest)) = trimmed.split_once(char::is_whitespace) {
            if first.len() == 6 && first.bytes().all(|b| b.is_ascii_hexdigit()) {
                let org = rest.trim();
                if !org.is_empty() && !org.eq_ignore_ascii_case("Private") {
                    map.entry(first.to_ascii_uppercase())
                        .or_insert_with(|| org.to_string());
                }
            }
        }
    }
    map
}

fn system_oui_db() -> &'static HashMap<String, String> {
    static OUI_DB: std::sync::OnceLock<HashMap<String, String>> = std::sync::OnceLock::new();
    OUI_DB.get_or_init(|| {
        for path in [
            "/usr/share/hwdata/oui.txt",
            "/usr/share/ieee-data/oui.txt",
            "/usr/share/misc/oui.txt",
            "/usr/share/nmap/nmap-mac-prefixes",
        ] {
            if let Ok(raw) = std::fs::read_to_string(path) {
                let db = parse_oui_database(&raw);
                if !db.is_empty() {
                    return db;
                }
            }
        }
        HashMap::new()
    })
}

/// Resolves a MAC address vendor name from the local system OUI database,
/// or labels locally administered randomized MACs as `"Randomized MAC"`.
pub fn lookup_mac_vendor(mac: &str) -> Option<String> {
    if let Some(prefix) = mac_oui_prefix(mac) {
        if let Some(org) = system_oui_db().get(&prefix) {
            return Some(org.clone());
        }
    }
    if is_randomized_mac(mac) {
        return Some("Randomized MAC".to_string());
    }
    None
}

/// Builds a standard RFC 1002 NetBIOS NBSTAT (`*`) query packet for UDP port 137.
fn build_netbios_nbstat_query(tx_id: u16) -> [u8; 50] {
    let mut pkt = [0u8; 50];
    pkt[0..2].copy_from_slice(&tx_id.to_be_bytes());
    pkt[2] = 0x00; // flags: standard query
    pkt[3] = 0x00;
    pkt[4..6].copy_from_slice(&1u16.to_be_bytes()); // QDCOUNT = 1
    // Question name: encoded "*" (CKAAAA...) length 32
    pkt[12] = 0x20;
    pkt[13] = b'C';
    pkt[14] = b'K';
    for b in &mut pkt[15..45] {
        *b = b'A';
    }
    pkt[45] = 0x00; // root label
    pkt[46..48].copy_from_slice(&0x0021u16.to_be_bytes()); // QTYPE = NBSTAT (33)
    pkt[48..50].copy_from_slice(&0x0001u16.to_be_bytes()); // QCLASS = IN
    pkt
}

/// Parses a NetBIOS NBSTAT UDP response packet and returns the unique computer name.
pub fn parse_netbios_nbstat_response(pkt: &[u8]) -> Option<String> {
    if pkt.len() < 57 {
        return None;
    }
    // Skip 12-byte header, walk question name until null byte
    let mut idx = 12;
    while idx < pkt.len() {
        let len = pkt[idx] as usize;
        idx += 1;
        if len == 0 {
            break;
        }
        idx = idx.checked_add(len)?;
    }
    // Skip QTYPE (2), QCLASS (2), TTL (4), RDLENGTH (2)
    idx = idx.checked_add(10)?;
    if idx >= pkt.len() {
        return None;
    }
    let num_names = pkt[idx] as usize;
    idx += 1;

    let mut fallback: Option<String> = None;
    for _ in 0..num_names {
        if idx + 18 > pkt.len() {
            break;
        }
        let raw_name = &pkt[idx..idx + 15];
        let suffix = pkt[idx + 15];
        let flags = u16::from_be_bytes([pkt[idx + 16], pkt[idx + 17]]);
        idx += 18;

        let is_group = (flags & 0x8000) != 0;
        if is_group {
            continue;
        }
        let name = String::from_utf8_lossy(raw_name).trim().to_string();
        if name.is_empty() || name.starts_with("__MSBROWSE__") {
            continue;
        }
        if suffix == 0x00 {
            return Some(name);
        }
        if suffix == 0x20 && fallback.is_none() {
            fallback = Some(name);
        }
    }
    fallback
}

/// Sends a single UDP NetBIOS NBSTAT query (port 137) to resolve a Windows/Samba/NAS name.
pub fn query_netbios_name(ip: IpAddr, timeout_ms: u64) -> Option<String> {
    let IpAddr::V4(v4) = canonicalize_ip(ip) else {
        return None;
    };
    let sock = std::net::UdpSocket::bind("0.0.0.0:0").ok()?;
    sock.set_read_timeout(Some(Duration::from_millis(timeout_ms)))
        .ok()?;
    sock.set_write_timeout(Some(Duration::from_millis(timeout_ms)))
        .ok()?;
    let pkt = build_netbios_nbstat_query(0x584f); // "XO"
    sock.send_to(&pkt, SocketAddr::new(IpAddr::V4(v4), 137))
        .ok()?;
    let mut buf = [0u8; 512];
    let (n, _) = sock.recv_from(&mut buf).ok()?;
    parse_netbios_nbstat_response(&buf[..n])
}

/// Runs mDNS discovery asynchronously and also enriches existing ARP/neighbor peers
/// with NetBIOS names, reverse-DNS (`getent` / `avahi-resolve`), and MAC vendor labels.
pub async fn discover_mdns_peers(timeout_ms: u64) -> Vec<LanPeerInfo> {
    let mut by_ip: HashMap<String, LanPeerInfo> = list_passive_neighbors()
        .into_iter()
        .map(|p| (p.ip.clone(), p))
        .collect();

    let mdns_map = tokio::task::spawn_blocking(move || discover_mdns_device_names(timeout_ms))
        .await
        .unwrap_or_default();

    for (ip, name) in mdns_map {
        by_ip
            .entry(ip.clone())
            .and_modify(|existing| {
                existing.is_reachable = true;
                existing.hostname = Some(name.clone());
            })
            .or_insert(LanPeerInfo {
                ip,
                mac: None,
                hostname: Some(name),
                vendor: None,
                interface: None,
                source: "mdns".to_string(),
                is_reachable: true,
            });
    }

    enrich_unnamed_peer_names(&mut by_ip).await;

    let mut peers: Vec<LanPeerInfo> = by_ip.into_values().collect();
    peers.sort_by(|a, b| {
        b.hostname
            .is_some()
            .cmp(&a.hostname.is_some())
            .then_with(|| b.vendor.is_some().cmp(&a.vendor.is_some()))
            .then_with(|| a.ip.cmp(&b.ip))
    });
    peers
}

async fn enrich_unnamed_peer_names(by_ip: &mut HashMap<String, LanPeerInfo>) {
    let unnamed_ips: Vec<String> = by_ip
        .values()
        .filter(|p| p.hostname.is_none())
        .map(|p| p.ip.clone())
        .take(32)
        .collect();
    if unnamed_ips.is_empty() {
        return;
    }

    let sem = Arc::new(Semaphore::new(8));
    let mut handles = Vec::with_capacity(unnamed_ips.len());
    for ip in unnamed_ips {
        let permit = sem.clone();
        handles.push(tokio::spawn(async move {
            let _p = permit.acquire().await.ok()?;
            let ip_clone = ip.clone();
            let resolved = tokio::task::spawn_blocking(move || {
                if let Ok(parsed) = ip_clone.parse::<IpAddr>() {
                    if let Some(nb) = query_netbios_name(parsed, 180) {
                        return Some(nb);
                    }
                }
                resolve_reverse_hostname_desktop(&ip_clone)
            })
            .await
            .ok()
            .flatten()?;
            Some((ip, resolved))
        }));
    }
    for h in handles {
        if let Ok(Some((ip, host))) = h.await {
            if let Some(entry) = by_ip.get_mut(&ip) {
                if entry.hostname.is_none() {
                    entry.hostname = Some(host);
                }
            }
        }
    }
}

#[cfg(all(unix, not(any(target_os = "android", target_os = "ios"))))]
fn resolve_reverse_hostname_desktop(ip: &str) -> Option<String> {
    // 1. Try `getent hosts <ip>` (uses OS NSS / DNS / nss-mdns).
    if let Ok(out) = std::process::Command::new("getent")
        .args(["hosts", ip])
        .output()
    {
        if out.status.success() {
            let line = String::from_utf8_lossy(&out.stdout);
            if let Some(first_line) = line.lines().next() {
                let mut cols = first_line.split_whitespace();
                let _ip = cols.next();
                if let Some(name) = cols.next() {
                    let clean = name.trim().trim_end_matches('.');
                    if !clean.is_empty() && clean != ip {
                        return Some(clean.to_string());
                    }
                }
            }
        }
    }

    // 2. Fallback to `avahi-resolve -a <ip>` if installed.
    if let Ok(out) = std::process::Command::new("avahi-resolve")
        .args(["-a", ip])
        .output()
    {
        if out.status.success() {
            let line = String::from_utf8_lossy(&out.stdout);
            if let Some(first_line) = line.lines().next() {
                let mut cols = first_line.split_whitespace();
                let _ip = cols.next();
                if let Some(name) = cols.next() {
                    let clean = name.trim().trim_end_matches('.');
                    if !clean.is_empty() && clean != ip {
                        return Some(clean.to_string());
                    }
                }
            }
        }
    }
    None
}

#[cfg(not(all(unix, not(any(target_os = "android", target_os = "ios")))))]
fn resolve_reverse_hostname_desktop(_ip: &str) -> Option<String> {
    None
}

/// Reads passive OS neighbor/ARP entries without sending network packets.
pub fn list_passive_neighbors() -> Vec<LanPeerInfo> {
    let mut by_ip: HashMap<String, LanPeerInfo> = HashMap::new();
    let hosts_map = std::fs::read_to_string("/etc/hosts")
        .map(|s| parse_etc_hosts(&s))
        .unwrap_or_default();

    if let Ok(raw) = std::fs::read_to_string("/proc/net/arp") {
        for mut p in parse_proc_net_arp(&raw) {
            if p.hostname.is_none() {
                p.hostname = hosts_map.get(&p.ip).cloned();
            }
            if p.vendor.is_none() {
                p.vendor = p.mac.as_deref().and_then(lookup_mac_vendor);
            }
            by_ip.entry(p.ip.clone()).or_insert(p);
        }
    }

    #[cfg(all(unix, not(any(target_os = "android", target_os = "ios"))))]
    {
        if let Ok(out) = std::process::Command::new("ip").args(["neigh", "show"]).output() {
            if out.status.success() {
                let text = String::from_utf8_lossy(&out.stdout);
                for mut p in parse_ip_neigh(&text) {
                    if p.hostname.is_none() {
                        p.hostname = hosts_map.get(&p.ip).cloned();
                    }
                    if p.vendor.is_none() {
                        p.vendor = p.mac.as_deref().and_then(lookup_mac_vendor);
                    }
                    by_ip
                        .entry(p.ip.clone())
                        .and_modify(|existing| {
                            if existing.mac.is_none() {
                                existing.mac = p.mac.clone();
                            }
                            if existing.interface.is_none() {
                                existing.interface = p.interface.clone();
                            }
                            if existing.hostname.is_none() {
                                existing.hostname = p.hostname.clone();
                            }
                            if existing.vendor.is_none() {
                                existing.vendor = p.vendor.clone();
                            }
                        })
                        .or_insert(p);
                }
            }
        }
    }

    let mut peers: Vec<LanPeerInfo> = by_ip.into_values().collect();
    peers.sort_by(|a, b| a.ip.cmp(&b.ip));
    peers
}

/// Computes all host IPv4 addresses in the `/24` subnet containing `local_ip`,
/// excluding `.0`, `.255`, and `local_ip` itself.
pub fn subnet_scan_candidates(local_ip: Ipv4Addr) -> Vec<Ipv4Addr> {
    let [a, b, c, self_last] = local_ip.octets();
    (1u8..=254)
        .filter(|&last| last != self_last)
        .map(|last| Ipv4Addr::new(a, b, c, last))
        .collect()
}

async fn probe_host_alive(ip: Ipv4Addr) -> bool {
    // A TCP connect returning Ok OR ConnectionRefused proves a live host responded on the LAN.
    let probe_ports: [u16; 3] = [80, 443, 445];
    for port in probe_ports {
        let addr = SocketAddr::new(IpAddr::V4(ip), port);
        match tokio::time::timeout(Duration::from_millis(140), TcpStream::connect(addr)).await {
            Ok(Ok(_)) => return true,
            Ok(Err(e)) if e.kind() == ErrorKind::ConnectionRefused => return true,
            _ => continue,
        }
    }
    false
}

/// Performs a bounded active probe across the local `/24` subnet and merges with
/// passive ARP/neighbor entries. Only call explicitly on user action ("Scan LAN").
pub async fn scan_lan_subnet(target_ip: Option<&str>) -> Vec<LanPeerInfo> {
    let base_ip: Option<Ipv4Addr> = target_ip
        .and_then(|s| s.trim().parse::<IpAddr>().ok())
        .map(canonicalize_ip)
        .and_then(|ip| match ip {
            IpAddr::V4(v4) if !v4.is_unspecified() && !v4.is_loopback() => Some(v4),
            _ => None,
        })
        .or_else(|| match local_ip_address::local_ip().ok().map(canonicalize_ip) {
            Some(IpAddr::V4(v4)) if !v4.is_loopback() => Some(v4),
            _ => None,
        });

    let mut by_ip: HashMap<String, LanPeerInfo> = list_passive_neighbors()
        .into_iter()
        .map(|p| (p.ip.clone(), p))
        .collect();

    // Run mDNS device-name discovery in parallel with the bounded TCP /24 probe.
    let mdns_task = tokio::task::spawn_blocking(|| discover_mdns_device_names(1200));

    if let Some(self_ip) = base_ip {
        let candidates = subnet_scan_candidates(self_ip);
        let sem = Arc::new(Semaphore::new(64));
        let mut handles = Vec::with_capacity(candidates.len());

        for ip in candidates {
            let permit = sem.clone();
            handles.push(tokio::spawn(async move {
                let _p = permit.acquire().await.ok()?;
                if probe_host_alive(ip).await {
                    Some(ip)
                } else {
                    None
                }
            }));
        }

        for h in handles {
            if let Ok(Some(ip)) = h.await {
                let ip_str = ip.to_string();
                by_ip
                    .entry(ip_str.clone())
                    .and_modify(|p| p.is_reachable = true)
                    .or_insert(LanPeerInfo {
                        ip: ip_str,
                        mac: None,
                        hostname: None,
                        vendor: None,
                        interface: None,
                        source: "scan".to_string(),
                        is_reachable: true,
                    });
            }
        }

        // Refresh passive ARP cache after probes in case kernel populated MACs
        for p in list_passive_neighbors() {
            by_ip
                .entry(p.ip.clone())
                .and_modify(|existing| {
                    if existing.mac.is_none() {
                        existing.mac = p.mac.clone();
                    }
                    if existing.interface.is_none() {
                        existing.interface = p.interface.clone();
                    }
                    if existing.hostname.is_none() {
                        existing.hostname = p.hostname.clone();
                    }
                    if existing.vendor.is_none() {
                        existing.vendor = p.vendor.clone();
                    }
                })
                .or_insert(p);
        }
    }

    // Merge mDNS-discovered device names (even if TCP ports 80/443/445 were closed, e.g. phones).
    if let Ok(mdns_names) = mdns_task.await {
        for (ip, name) in mdns_names {
            by_ip
                .entry(ip.clone())
                .and_modify(|existing| {
                    existing.is_reachable = true;
                    existing.hostname = Some(name.clone());
                })
                .or_insert(LanPeerInfo {
                    ip,
                    mac: None,
                    hostname: Some(name),
                    vendor: None,
                    interface: None,
                    source: "mdns".to_string(),
                    is_reachable: true,
                });
        }
    }

    // Best-effort NetBIOS + reverse DNS hostname lookup for still-unnamed peers.
    enrich_unnamed_peer_names(&mut by_ip).await;

    let mut peers: Vec<LanPeerInfo> = by_ip.into_values().collect();
    // Sort named devices first, then devices with vendor hints, then by IP.
    peers.sort_by(|a, b| {
        b.hostname
            .is_some()
            .cmp(&a.hostname.is_some())
            .then_with(|| b.vendor.is_some().cmp(&a.vendor.is_some()))
            .then_with(|| a.ip.cmp(&b.ip))
    });
    peers
}

/// Builds validated shell-free command argument vectors for apply & remove firewall rules.
pub fn build_firewall_commands(
    backend: &str,
    port: u16,
    bind_ip: &str,
    allowed_rules: &[String],
) -> XolenResult<(Vec<Vec<String>>, Vec<Vec<String>>)> {
    if port == 0 {
        return Err(XolenError::InvalidArgument("Port must be between 1 and 65535".into()));
    }
    let parsed_bind = parse_bind_ip(Some(bind_ip)).map_err(XolenError::InvalidArgument)?;
    let compiled = compile_allowlist(allowed_rules).map_err(XolenError::InvalidArgument)?;

    let mut apply_cmds = Vec::new();
    let mut remove_cmds = Vec::new();

    match backend {
        "ufw" => {
            if compiled.is_empty() {
                if parsed_bind.is_unspecified() {
                    apply_cmds.push(vec![
                        "ufw".into(),
                        "allow".into(),
                        format!("{port}/tcp"),
                    ]);
                    remove_cmds.push(vec![
                        "ufw".into(),
                        "delete".into(),
                        "allow".into(),
                        format!("{port}/tcp"),
                    ]);
                } else {
                    let dst = parsed_bind.to_string();
                    apply_cmds.push(vec![
                        "ufw".into(),
                        "allow".into(),
                        "to".into(),
                        dst.clone(),
                        "port".into(),
                        port.to_string(),
                        "proto".into(),
                        "tcp".into(),
                    ]);
                    remove_cmds.push(vec![
                        "ufw".into(),
                        "delete".into(),
                        "allow".into(),
                        "to".into(),
                        dst,
                        "port".into(),
                        port.to_string(),
                        "proto".into(),
                        "tcp".into(),
                    ]);
                }
            } else {
                for rule in &compiled {
                    let src = format_rule(rule);
                    let mut args = vec!["ufw".into(), "allow".into(), "from".into(), src];
                    if !parsed_bind.is_unspecified() {
                        args.push("to".into());
                        args.push(parsed_bind.to_string());
                    } else {
                        args.push("to".into());
                        args.push("any".into());
                    }
                    args.push("port".into());
                    args.push(port.to_string());
                    args.push("proto".into());
                    args.push("tcp".into());

                    let mut del = vec!["ufw".into(), "delete".into()];
                    del.extend(args.iter().skip(1).cloned());
                    apply_cmds.push(args);
                    remove_cmds.push(del);
                }
            }
        }
        "firewalld" => {
            if compiled.is_empty() {
                apply_cmds.push(vec![
                    "firewall-cmd".into(),
                    format!("--add-port={port}/tcp"),
                ]);
                remove_cmds.push(vec![
                    "firewall-cmd".into(),
                    format!("--remove-port={port}/tcp"),
                ]);
            } else {
                for rule in &compiled {
                    let family = match rule {
                        IpRule::Exact(IpAddr::V6(_))
                        | IpRule::Cidr {
                            network: IpAddr::V6(_),
                            ..
                        } => "ipv6",
                        _ => "ipv4",
                    };
                    let src = format_rule(rule);
                    let dst_clause = if parsed_bind.is_unspecified() {
                        String::new()
                    } else {
                        format!(" destination address=\"{parsed_bind}\"")
                    };
                    let rich = format!(
                        "rule family=\"{family}\" source address=\"{src}\"{dst_clause} port protocol=\"tcp\" port=\"{port}\" accept"
                    );
                    apply_cmds.push(vec![
                        "firewall-cmd".into(),
                        format!("--add-rich-rule={rich}"),
                    ]);
                    remove_cmds.push(vec![
                        "firewall-cmd".into(),
                        format!("--remove-rich-rule={rich}"),
                    ]);
                }
            }
        }
        "nftables" => {
            if compiled.is_empty() {
                apply_cmds.push(vec![
                    "nft".into(),
                    "add".into(),
                    "rule".into(),
                    "inet".into(),
                    "filter".into(),
                    "input".into(),
                    "tcp".into(),
                    "dport".into(),
                    port.to_string(),
                    "accept".into(),
                ]);
            } else {
                for rule in &compiled {
                    let is_v6 = matches!(
                        rule,
                        IpRule::Exact(IpAddr::V6(_))
                            | IpRule::Cidr {
                                network: IpAddr::V6(_),
                                ..
                            }
                    );
                    let family = if is_v6 { "ip6" } else { "ip" };
                    let mut cmd = vec![
                        "nft".into(),
                        "add".into(),
                        "rule".into(),
                        "inet".into(),
                        "filter".into(),
                        "input".into(),
                        family.into(),
                        "saddr".into(),
                        format_rule(rule),
                    ];
                    if !parsed_bind.is_unspecified()
                        && parsed_bind.is_ipv6() == is_v6
                    {
                        cmd.push(family.into());
                        cmd.push("daddr".into());
                        cmd.push(parsed_bind.to_string());
                    }
                    cmd.extend([
                        "tcp".into(),
                        "dport".into(),
                        port.to_string(),
                        "accept".into(),
                    ]);
                    apply_cmds.push(cmd);
                }
            }
            // nft rule deletion requires rule handles; guide user cleanly.
            remove_cmds.push(vec![
                "nft".into(),
                "-a".into(),
                "list".into(),
                "chain".into(),
                "inet".into(),
                "filter".into(),
                "input".into(),
            ]);
        }
        other => {
            return Err(XolenError::InvalidArgument(format!(
                "Unsupported firewall backend: {other}"
            )));
        }
    }

    Ok((apply_cmds, remove_cmds))
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
fn join_cmd_preview(cmds: &[Vec<String>]) -> Option<String> {
    if cmds.is_empty() {
        return None;
    }
    Some(
        cmds.iter()
            .map(|c| {
                let rendered = c
                    .iter()
                    .map(|a| {
                        if a.contains(' ') {
                            format!("'{a}'")
                        } else {
                            a.clone()
                        }
                    })
                    .collect::<Vec<_>>()
                    .join(" ");
                format!("sudo {rendered}")
            })
            .collect::<Vec<_>>()
            .join(" && "),
    )
}

#[cfg(all(target_os = "linux", not(target_os = "android")))]
fn detect_linux_firewall_backend() -> Option<(String, bool, Option<String>)> {
    use std::process::Command;

    if let Ok(out) = Command::new("which").arg("ufw").output() {
        if out.status.success() {
            let status_out = Command::new("ufw").arg("status").output().ok();
            let (active, summary) = match status_out {
                Some(ref o) if o.status.success() => {
                    let text = String::from_utf8_lossy(&o.stdout);
                    let active = text.to_lowercase().contains("status: active");
                    (active, Some(text.lines().take(2).collect::<Vec<_>>().join(" ")))
                }
                _ => {
                    // Non-root often cannot run `ufw status`; check systemd unit instead
                    let active = Command::new("systemctl")
                        .args(["is-active", "--quiet", "ufw"])
                        .status()
                        .map(|s| s.success())
                        .unwrap_or(false);
                    (active, Some(if active { "ufw service active (status requires root)".into() } else { "ufw installed".into() }))
                }
            };
            return Some(("ufw".to_string(), active, summary));
        }
    }

    if let Ok(out) = Command::new("which").arg("firewall-cmd").output() {
        if out.status.success() {
            let active = Command::new("firewall-cmd")
                .arg("--state")
                .output()
                .map(|o| o.status.success() && String::from_utf8_lossy(&o.stdout).trim() == "running")
                .unwrap_or(false);
            return Some((
                "firewalld".to_string(),
                active,
                Some(if active { "firewalld running".into() } else { "firewalld installed (not running)".into() }),
            ));
        }
    }

    if let Ok(out) = Command::new("which").arg("nft").output() {
        if out.status.success() {
            let active = Command::new("systemctl")
                .args(["is-active", "--quiet", "nftables"])
                .status()
                .map(|s| s.success())
                .unwrap_or(false);
            return Some((
                "nftables".to_string(),
                active,
                Some(if active { "nftables service active".into() } else { "nftables installed".into() }),
            ));
        }
    }

    None
}

pub fn detect_firewall_status(port: u16, bind_ip: &str, allowed_rules: &[String]) -> FirewallStatus {
    #[cfg(all(target_os = "linux", not(target_os = "android")))]
    {
        if let Some((backend, active, summary)) = detect_linux_firewall_backend() {
            let (apply_cmds, remove_cmds) =
                build_firewall_commands(&backend, port, bind_ip, allowed_rules)
                    .unwrap_or_default();
            let preview = apply_cmds
                .iter()
                .map(|c| c.join(" "))
                .collect::<Vec<_>>();
            let note = if backend == "nftables" {
                Some("nftables apply adds runtime rules; remove lists handles so you can delete the exact rule safely.".to_string())
            } else if !active {
                Some(format!("{backend} is installed but currently inactive. App-level IP filtering is always active."))
            } else {
                Some("App-level IP filtering is always active. Firewall rules add an extra OS-level barrier.".to_string())
            };
            return FirewallStatus {
                supported: true,
                backend: Some(backend),
                active,
                rules_summary: summary,
                apply_command: join_cmd_preview(&apply_cmds),
                remove_command: join_cmd_preview(&remove_cmds),
                commands_preview: preview,
                note,
            };
        }
        return FirewallStatus {
            supported: true,
            backend: None,
            active: false,
            rules_summary: Some("No supported firewall CLI detected (ufw, firewalld, nftables).".into()),
            apply_command: None,
            remove_command: None,
            commands_preview: Vec::new(),
            note: Some("App-level IP filtering is still strictly enforced inside XOLEN.".into()),
        };
    }

    #[cfg(not(all(target_os = "linux", not(target_os = "android"))))]
    {
        let _ = (port, bind_ip, allowed_rules);
        FirewallStatus {
            supported: false,
            backend: None,
            active: false,
            rules_summary: None,
            apply_command: None,
            remove_command: None,
            commands_preview: Vec::new(),
            note: Some("OS-level firewall helper is available on Linux desktop only. App-level IP filtering is active on all platforms.".into()),
        }
    }
}

#[cfg(all(target_os = "linux", not(target_os = "android")))]
pub fn execute_firewall_action(
    action: &str,
    port: u16,
    bind_ip: &str,
    allowed_rules: &[String],
) -> XolenResult<String> {
    let Some((backend, _, _)) = detect_linux_firewall_backend() else {
        return Err(XolenError::CommandFailed(
            "No supported firewall CLI found (ufw, firewalld, or nftables).".to_string(),
        ));
    };
    if action == "remove" && backend == "nftables" {
        return Err(XolenError::CommandFailed(
            "Run the shown `nft -a list chain` command to remove a specific nftables rule handle.".to_string(),
        ));
    }
    let (apply_cmds, remove_cmds) = build_firewall_commands(&backend, port, bind_ip, allowed_rules)?;
    let cmds = match action {
        "apply" => apply_cmds,
        "remove" => remove_cmds,
        other => {
            return Err(XolenError::InvalidArgument(format!(
                "Invalid firewall action: {other}"
            )));
        }
    };

    if cmds.is_empty() {
        return Err(XolenError::InvalidArgument("No firewall rules to execute.".into()));
    }

    // Build a single safe sh -c invocation using single-quoted validated arguments
    // so pkexec only prompts once for the password even with multiple allowed IPs.
    let shell_cmd = cmds
        .iter()
        .map(|args| {
            args.iter()
                .map(|a| format!("'{}'", a.replace('\'', "'\\''")))
                .collect::<Vec<_>>()
                .join(" ")
        })
        .collect::<Vec<_>>()
        .join(" && ");

    let out = std::process::Command::new("pkexec")
        .args(["sh", "-c", &shell_cmd])
        .output()
        .map_err(|e| XolenError::CommandFailed(format!("Failed to launch pkexec: {e}")))?;

    if !out.status.success() {
        let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
        let stdout = String::from_utf8_lossy(&out.stdout).trim().to_string();
        let detail = if !stderr.is_empty() { stderr } else { stdout };
        return Err(XolenError::CommandFailed(if detail.is_empty() {
            "Firewall command cancelled or failed.".to_string()
        } else {
            detail
        }));
    }

    let ok_msg = String::from_utf8_lossy(&out.stdout).trim().to_string();
    let verb = if action == "apply" { "applied" } else { "removed" };
    Ok(if ok_msg.is_empty() {
        format!(
            "Firewall rule {verb} via {backend} ({} rule{}).",
            cmds.len(),
            if cmds.len() == 1 { "" } else { "s" }
        )
    } else {
        ok_msg
    })
}

#[cfg(not(all(target_os = "linux", not(target_os = "android"))))]
pub fn execute_firewall_action(
    _action: &str,
    _port: u16,
    _bind_ip: &str,
    _allowed_rules: &[String],
) -> XolenResult<String> {
    Err(XolenError::CommandFailed(
        "OS-level firewall helper is only supported on Linux desktop.".to_string(),
    ))
}
