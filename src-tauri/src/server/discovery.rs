use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::io::ErrorKind;
use std::net::{Ipv4Addr, SocketAddrV4, UdpSocket};
use std::time::{Duration, Instant};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiscoveredLanDevice {
    pub id: String,
    pub name: String,
    pub protocol: String, // "NDI" | "DANTE" | "AIRPLAY" | "OSC" | "COMPANION" | "PJLINK" | "AV_IP"
    pub service_type: String,
    pub ip: String,
    pub port: u16,
    pub host_name: String,
    pub details: String,
}

const MDNS_ADDR: Ipv4Addr = Ipv4Addr::new(224, 0, 0, 251);
const MDNS_PORT: u16 = 5353;

const AV_SERVICE_QUERIES: &[(&str, &str)] = &[
    ("_ndi._tcp.local", "NDI"),
    ("_netaudio-arc._udp.local", "DANTE"),
    ("_netaudio-chan._udp.local", "DANTE"),
    ("_airplay._tcp.local", "AIRPLAY"),
    ("_googlecast._tcp.local", "AIRPLAY"),
    ("_osc._udp.local", "OSC"),
    ("_companion-satellite._tcp.local", "COMPANION"),
];

/// Builds a minimal RFC 6762 mDNS standard PTR query packet requesting unicast response (QU bit = 0x8001).
pub fn build_mdns_ptr_query(service_name: &str) -> Vec<u8> {
    let mut pkt = Vec::with_capacity(64);
    // Transaction ID = 0, Flags = 0 (Standard Query), QDCOUNT = 1, AN/NS/AR = 0
    pkt.extend_from_slice(&[0x00, 0x00, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00]);
    for label in service_name.trim_end_matches('.').split('.') {
        let bytes = label.as_bytes();
        if bytes.is_empty() || bytes.len() > 63 {
            continue;
        }
        pkt.push(bytes.len() as u8);
        pkt.extend_from_slice(bytes);
    }
    pkt.push(0x00); // root label
    pkt.extend_from_slice(&12u16.to_be_bytes()); // QTYPE = PTR (12)
    pkt.extend_from_slice(&0x8001u16.to_be_bytes()); // QCLASS = IN with QU (unicast response requested)
    pkt
}

/// Decodes a DNS wire-format domain name with RFC 1035 compression pointer & strict label bounds checks.
pub fn read_dns_name(buf: &[u8], mut offset: usize) -> Option<(String, usize)> {
    let mut labels = Vec::new();
    let mut jumped = false;
    let mut end_offset = offset;
    let mut guard = 0usize;

    while offset < buf.len() && guard < 64 {
        guard += 1;
        let len = buf[offset];
        if len == 0 {
            if !jumped {
                end_offset = offset + 1;
            }
            return Some((labels.join("."), end_offset));
        }
        let top_bits = len & 0xC0;
        if top_bits == 0xC0 {
            if offset + 1 >= buf.len() {
                return None;
            }
            let ptr = (((len & 0x3F) as usize) << 8) | (buf[offset + 1] as usize);
            if ptr >= buf.len() {
                return None;
            }
            if !jumped {
                end_offset = offset + 2;
                jumped = true;
            }
            offset = ptr;
            continue;
        }
        // Reject reserved DNS label bit patterns (0x40..=0xBF)
        if top_bits != 0 {
            return None;
        }
        let l = len as usize;
        offset += 1;
        if offset + l > buf.len() {
            return None;
        }
        if let Ok(s) = std::str::from_utf8(&buf[offset..offset + l]) {
            labels.push(s.to_string());
        }
        offset += l;
        if !jumped {
            end_offset = offset;
        }
    }

    None
}

#[derive(Default)]
struct AccumulatedMdnsRecords {
    ptrs: HashSet<(String, String)>,        // (service_type, instance_name)
    ptr_sources: HashMap<String, String>,   // instance_lower -> sender_ip fallback
    srvs: HashMap<String, (u16, String)>,   // instance_lower -> (port, target_host)
    addrs: HashMap<String, String>,         // host_lower -> ipv4
}

fn ingest_mdns_packet(buf: &[u8], src_ip: Option<&str>, acc: &mut AccumulatedMdnsRecords) -> bool {
    if buf.len() < 12 {
        return false;
    }
    let flags = u16::from_be_bytes([buf[2], buf[3]]);
    // QR bit (0x8000) must be set for response
    if (flags & 0x8000) == 0 {
        return false;
    }

    let qdcount = u16::from_be_bytes([buf[4], buf[5]]) as usize;
    let ancount = u16::from_be_bytes([buf[6], buf[7]]) as usize;
    let nscount = u16::from_be_bytes([buf[8], buf[9]]) as usize;
    let arcount = u16::from_be_bytes([buf[10], buf[11]]) as usize;

    let mut pos = 12usize;
    for _ in 0..qdcount {
        let Some((_, next)) = read_dns_name(buf, pos) else {
            return false;
        };
        let Some(after_q) = next.checked_add(4) else {
            return false;
        };
        if after_q > buf.len() {
            return false;
        }
        pos = after_q;
    }

    let total_rr = ancount.saturating_add(nscount).saturating_add(arcount);
    for _ in 0..total_rr {
        if pos >= buf.len() {
            break;
        }
        let Some((name, next)) = read_dns_name(buf, pos) else {
            break;
        };
        if next + 10 > buf.len() {
            break;
        }
        let rtype = u16::from_be_bytes([buf[next], buf[next + 1]]);
        let rdlength = u16::from_be_bytes([buf[next + 8], buf[next + 9]]) as usize;
        let rdata_start = next + 10;
        let Some(rdata_end) = rdata_start.checked_add(rdlength) else {
            break;
        };
        if rdata_end > buf.len() {
            break;
        }

        match rtype {
            12 if rdlength > 0 => {
                // PTR record: verify parsed name stays strictly inside RDATA slice
                if let Some((target, end)) = read_dns_name(buf, rdata_start) {
                    if end <= rdata_end {
                        if let Some(ip) = src_ip {
                            acc.ptr_sources
                                .entry(target.to_lowercase())
                                .or_insert_with(|| ip.to_string());
                        }
                        acc.ptrs.insert((name.to_lowercase(), target));
                    }
                }
            }
            33 if rdlength > 6 => {
                // SRV record: priority(2), weight(2), port(2), target
                let port = u16::from_be_bytes([buf[rdata_start + 4], buf[rdata_start + 5]]);
                if let Some((target_host, end)) = read_dns_name(buf, rdata_start + 6) {
                    if end <= rdata_end {
                        acc.srvs.insert(name.to_lowercase(), (port, target_host));
                    }
                }
            }
            1 if rdlength == 4 => {
                // A record (IPv4)
                let ip = Ipv4Addr::new(
                    buf[rdata_start],
                    buf[rdata_start + 1],
                    buf[rdata_start + 2],
                    buf[rdata_start + 3],
                )
                .to_string();
                acc.addrs.insert(name.to_lowercase(), ip);
            }
            _ => {}
        }

        pos = rdata_end;
    }

    true
}

fn finalize_discovered_devices(acc: &AccumulatedMdnsRecords) -> Vec<DiscoveredLanDevice> {
    let mut found: HashMap<String, DiscoveredLanDevice> = HashMap::new();

    for (svc_type, instance) in &acc.ptrs {
        let protocol = AV_SERVICE_QUERIES
            .iter()
            .find(|(q, _)| svc_type.contains(q))
            .map(|(_, p)| *p)
            .unwrap_or("AV_IP");

        let inst_lower = instance.to_lowercase();
        let (port, host_name) = acc
            .srvs
            .get(&inst_lower)
            .cloned()
            .unwrap_or_else(|| (0, String::new()));

        let ip = acc
            .addrs
            .get(&host_name.to_lowercase())
            .cloned()
            .or_else(|| acc.ptr_sources.get(&inst_lower).cloned())
            .unwrap_or_else(|| "LAN mDNS".to_string());

        let friendly = instance
            .split("._")
            .next()
            .unwrap_or(instance)
            .trim()
            .to_string();

        if friendly.is_empty() {
            continue;
        }

        let id = format!(
            "lan-{}-{}",
            protocol.to_lowercase(),
            friendly
                .chars()
                .filter(|c| c.is_alphanumeric() || *c == '-' || *c == '_')
                .collect::<String>()
        );

        found.insert(
            id.clone(),
            DiscoveredLanDevice {
                id,
                name: friendly,
                protocol: protocol.to_string(),
                service_type: svc_type.clone(),
                ip,
                port,
                host_name,
                details: format!("Auto-discovered via mDNS ({})", protocol),
            },
        );
    }

    let mut list: Vec<DiscoveredLanDevice> = found.into_values().collect();
    list.sort_by(|a, b| a.protocol.cmp(&b.protocol).then(a.name.cmp(&b.name)));
    list
}

pub fn parse_mdns_response(buf: &[u8]) -> Option<Vec<DiscoveredLanDevice>> {
    let mut acc = AccumulatedMdnsRecords::default();
    if !ingest_mdns_packet(buf, None, &mut acc) {
        return None;
    }
    Some(finalize_discovered_devices(&acc))
}

/// Performs a polite, zero-install 850ms mDNS/DNS-SD discovery sweep across the local LAN
/// for NDI video streams, Dante/AES67 audio devices, AirPlay/Cast receivers, OSC endpoints, and Companion hubs.
pub fn scan_lan_av_devices_sync() -> Vec<DiscoveredLanDevice> {
    let socket = match UdpSocket::bind(SocketAddrV4::new(Ipv4Addr::UNSPECIFIED, 0)) {
        Ok(s) => s,
        Err(_) => return Vec::new(),
    };

    // Never risk blocking indefinitely if OS fails to set read timeout
    if socket.set_read_timeout(Some(Duration::from_millis(120))).is_err() {
        return Vec::new();
    }
    let _ = socket.set_multicast_ttl_v4(255); // RFC 6762 §11

    let dest = SocketAddrV4::new(MDNS_ADDR, MDNS_PORT);
    for (service, _) in AV_SERVICE_QUERIES {
        let query = build_mdns_ptr_query(service);
        let _ = socket.send_to(&query, dest);
    }

    let mut acc = AccumulatedMdnsRecords::default();
    let deadline = Instant::now() + Duration::from_millis(850);
    let mut buf = [0u8; 4096];

    while Instant::now() < deadline {
        match socket.recv_from(&mut buf) {
            Ok((n, src_addr)) => {
                let src_ip = src_addr.ip().to_string();
                ingest_mdns_packet(&buf[..n], Some(&src_ip), &mut acc);
            }
            Err(e) if matches!(e.kind(), ErrorKind::WouldBlock | ErrorKind::TimedOut) => {
                // Expected timeout tick while awaiting responses
            }
            Err(_) => {
                // Non-timeout socket error: exit cleanly instead of busy-spinning
                break;
            }
        }
    }

    finalize_discovered_devices(&acc)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_mdns_query_and_response_parser() {
        let query = build_mdns_ptr_query("_ndi._tcp.local");
        assert!(query.len() > 20);
        assert_eq!(query[5], 1); // 1 question
        // Verify reserved DNS label bit rejection (0x40..=0xBF)
        assert!(read_dns_name(&[0x40, b'a', 0x00], 0).is_none());

        fn push_name(out: &mut Vec<u8>, name: &str) {
            for label in name.split('.') {
                out.push(label.len() as u8);
                out.extend_from_slice(label.as_bytes());
            }
            out.push(0);
        }

        // Packet 1: PTR only (tests cross-packet accumulation!)
        let mut pkt1 = vec![0x00, 0x00, 0x84, 0x00, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00];
        push_name(&mut pkt1, "_ndi._tcp.local");
        pkt1.extend_from_slice(&12u16.to_be_bytes());
        pkt1.extend_from_slice(&1u16.to_be_bytes());
        pkt1.extend_from_slice(&120u32.to_be_bytes());
        let mut rdata1 = Vec::new();
        push_name(&mut rdata1, "StudioCam1._ndi._tcp.local");
        pkt1.extend_from_slice(&(rdata1.len() as u16).to_be_bytes());
        pkt1.extend_from_slice(&rdata1);

        // Packet 2: SRV + A records arriving separately
        let mut pkt2 = vec![0x00, 0x00, 0x84, 0x00, 0x00, 0x00, 0x00, 0x02, 0x00, 0x00, 0x00, 0x00];
        push_name(&mut pkt2, "StudioCam1._ndi._tcp.local");
        pkt2.extend_from_slice(&33u16.to_be_bytes());
        pkt2.extend_from_slice(&1u16.to_be_bytes());
        pkt2.extend_from_slice(&120u32.to_be_bytes());
        let mut rdata2 = vec![0, 0, 0, 0];
        rdata2.extend_from_slice(&5961u16.to_be_bytes());
        push_name(&mut rdata2, "cam1.local");
        pkt2.extend_from_slice(&(rdata2.len() as u16).to_be_bytes());
        pkt2.extend_from_slice(&rdata2);

        push_name(&mut pkt2, "cam1.local");
        pkt2.extend_from_slice(&1u16.to_be_bytes());
        pkt2.extend_from_slice(&1u16.to_be_bytes());
        pkt2.extend_from_slice(&120u32.to_be_bytes());
        pkt2.extend_from_slice(&4u16.to_be_bytes());
        pkt2.extend_from_slice(&[192, 168, 1, 44]);

        let mut acc = AccumulatedMdnsRecords::default();
        assert!(ingest_mdns_packet(&pkt1, Some("192.168.1.99"), &mut acc));
        assert!(ingest_mdns_packet(&pkt2, Some("192.168.1.44"), &mut acc));

        let devices = finalize_discovered_devices(&acc);
        assert_eq!(devices.len(), 1);
        assert_eq!(devices[0].name, "StudioCam1");
        assert_eq!(devices[0].protocol, "NDI");
        assert_eq!(devices[0].ip, "192.168.1.44");
        assert_eq!(devices[0].port, 5961);
    }
}
