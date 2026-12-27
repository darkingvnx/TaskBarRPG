use std::collections::HashMap;
use std::net::{SocketAddr, UdpSocket as StdUdpSocket};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use rand::Rng;
use serde::{Deserialize, Serialize};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::net::{TcpListener, TcpStream, UdpSocket};
use tokio::sync::mpsc;
use tokio::task::JoinHandle;

use crate::models::{
    CombatEvent, DerivedStats, DungeonKind, Element, Facing, HeroAnimState, InventoryItem,
    ItemRarity, LanPvpPhase, LanPvpState, LanRoomInfo, LanRoomMode, LanTradeState, MythicPassive,
    PvpFighterSnapshot, SkillDef, WeaponType,
};

pub const DEFAULT_LAN_TCP_PORT: u16 = 24680;
pub const LAN_DISCOVERY_UDP_PORT: u16 = 24681;
pub const MAX_COOP_REMOTE_PEERS: usize = 3; // Host + up to 3 teammates = 4 players total

/// PvP Balance Scaling: prevents 1-shots and makes 1v1 Taskbar duels tactical & exciting.
pub const PVP_HP_MULTIPLIER: f32 = 2.5;
pub const PVP_DAMAGE_MULTIPLIER: f32 = 0.35;
pub const PVP_SYNC_INTERVAL_MS: u32 = 50; // 20 ticks/sec over TCP
pub const PVP_RETURN_DELAY_MS: u32 = 4500;

const GHOST_CODE_PREFIX: &str = "TRPG7:";

// ============================================================================
// Pure-Rust Base64URL Codec for Compact Ghost PvP Codes (Zero Extra Crates)
// ============================================================================

const B64_TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

fn base64url_encode(input: &[u8]) -> String {
    let mut out = String::with_capacity((input.len() * 4 + 2) / 3);
    let mut i = 0;
    while i < input.len() {
        let b0 = input[i] as u32;
        let b1 = if i + 1 < input.len() { input[i + 1] as u32 } else { 0 };
        let b2 = if i + 2 < input.len() { input[i + 2] as u32 } else { 0 };
        let triple = (b0 << 16) | (b1 << 8) | b2;
        out.push(B64_TABLE[((triple >> 18) & 0x3f) as usize] as char);
        out.push(B64_TABLE[((triple >> 12) & 0x3f) as usize] as char);
        if i + 1 < input.len() {
            out.push(B64_TABLE[((triple >> 6) & 0x3f) as usize] as char);
        }
        if i + 2 < input.len() {
            out.push(B64_TABLE[(triple & 0x3f) as usize] as char);
        }
        i += 3;
    }
    out
}

fn b64_val(c: u8) -> Option<u32> {
    match c {
        b'A'..=b'Z' => Some((c - b'A') as u32),
        b'a'..=b'z' => Some((c - b'a' + 26) as u32),
        b'0'..=b'9' => Some((c - b'0' + 52) as u32),
        b'-' | b'+' => Some(62),
        b'_' | b'/' => Some(63),
        _ => None,
    }
}

fn base64url_decode(encoded: &str) -> Result<Vec<u8>, String> {
    let clean: Vec<u8> = encoded
        .bytes()
        .filter(|b| !b.is_ascii_whitespace() && *b != b'=')
        .collect();
    if clean.len() % 4 == 1 {
        return Err("Mã Bóng Ma không hợp lệ (độ dài sai).".to_string());
    }
    let mut out = Vec::with_capacity((clean.len() * 3) / 4);
    let mut i = 0;
    while i < clean.len() {
        let c0 = b64_val(clean[i]).ok_or_else(|| "Ký tự Base64 không hợp lệ".to_string())?;
        let c1 = b64_val(clean[i + 1]).ok_or_else(|| "Ký tự Base64 không hợp lệ".to_string())?;
        let c2 = if i + 2 < clean.len() {
            Some(b64_val(clean[i + 2]).ok_or_else(|| "Ký tự Base64 không hợp lệ".to_string())?)
        } else {
            None
        };
        let c3 = if i + 3 < clean.len() {
            Some(b64_val(clean[i + 3]).ok_or_else(|| "Ký tự Base64 không hợp lệ".to_string())?)
        } else {
            None
        };
        let triple = (c0 << 18) | (c1 << 12) | (c2.unwrap_or(0) << 6) | c3.unwrap_or(0);
        out.push(((triple >> 16) & 0xff) as u8);
        if c2.is_some() {
            out.push(((triple >> 8) & 0xff) as u8);
        }
        if c3.is_some() {
            out.push((triple & 0xff) as u8);
        }
        i += 4;
    }
    Ok(out)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FighterProfile {
    pub name: String,
    pub class_id: String,
    #[serde(default)]
    pub advanced_class: Option<String>,
    pub level: u32,
    #[serde(default)]
    pub rebirth_count: u32,
    pub max_hp: i32,
    pub atk: i32,
    pub def: i32,
    pub crit_rate: f32,
    pub crit_damage: f32,
    pub speed: f32,
    pub attack_range: f32,
    pub weapon_type: Option<WeaponType>,
    pub weapon_rarity: Option<ItemRarity>,
    pub weapon_enhance: u8,
    pub element: Element,
    #[serde(default)]
    pub has_legendary: bool,
    #[serde(default)]
    pub has_mythic: bool,
    #[serde(default)]
    pub has_relic: bool,
    #[serde(default)]
    pub has_set4: bool,
    #[serde(default)]
    pub equipped_title: Option<String>,
    #[serde(default)]
    pub equipped_title_color: Option<String>,
    #[serde(default)]
    pub equipped_wing_id: Option<u8>,
    #[serde(default)]
    pub pvp_crit_resist: f32,
    #[serde(default)]
    pub pvp_armor_pen: f32,
    #[serde(default)]
    pub pvp_heal_cut: f32,
    #[serde(default)]
    pub has_pvp_thorns: bool,
    #[serde(default)]
    pub has_undying_will: bool,
    #[serde(default)]
    pub has_executioner: bool,
}

impl FighterProfile {
    pub fn from_engine(
        name: &str,
        class_id: &str,
        advanced_class: Option<String>,
        level: u32,
        rebirth_count: u32,
        stats: &DerivedStats,
        weapon_rarity: Option<ItemRarity>,
        equipped_wing_id: Option<u8>,
    ) -> Self {
        let scaled_hp = ((stats.max_hp as f32) * PVP_HP_MULTIPLIER).round().max(150.0) as i32;
        Self {
            name: name.to_string(),
            class_id: class_id.to_string(),
            advanced_class,
            level,
            rebirth_count,
            max_hp: scaled_hp,
            atk: stats.atk.max(5),
            def: stats.def.max(0),
            crit_rate: stats.crit_rate.clamp(0.05, 0.78),
            crit_damage: stats.crit_damage.clamp(1.3, 3.4),
            speed: stats.speed.clamp(0.6, 2.4),
            attack_range: stats.attack_range.clamp(38.0, 220.0),
            weapon_type: stats.equipped_weapon_type,
            weapon_rarity,
            weapon_enhance: stats.equipped_weapon_enhance,
            element: stats.attack_element,
            has_legendary: stats.has_legendary_gear,
            has_mythic: stats.has_mythic_gear,
            has_relic: stats.has_relic,
            has_set4: stats.has_set4_bonus,
            equipped_title: stats.equipped_title_name.clone(),
            equipped_title_color: stats.equipped_title_color.clone(),
            equipped_wing_id,
            pvp_crit_resist: stats.pvp_crit_resist,
            pvp_armor_pen: stats.pvp_armor_pen,
            pvp_heal_cut: stats.pvp_heal_cut,
            has_pvp_thorns: stats
                .active_mythic_passives
                .contains(&MythicPassive::PvpThorns),
            has_undying_will: stats
                .active_mythic_passives
                .contains(&MythicPassive::UndyingWill),
            has_executioner: stats
                .active_mythic_passives
                .contains(&MythicPassive::Executioner),
        }
    }

    pub fn to_snapshot(&self, x: f32, facing: Facing, ready: bool) -> PvpFighterSnapshot {
        PvpFighterSnapshot {
            name: self.name.clone(),
            class_id: self.class_id.clone(),
            advanced_class: self.advanced_class.clone(),
            level: self.level,
            rebirth_count: self.rebirth_count,
            x,
            facing,
            anim_state: HeroAnimState::Idle,
            hp: self.max_hp,
            max_hp: self.max_hp,
            rage: 0.0,
            weapon_type: self.weapon_type,
            weapon_rarity: self.weapon_rarity,
            weapon_enhance: self.weapon_enhance,
            has_legendary: self.has_legendary,
            has_mythic: self.has_mythic,
            has_relic: self.has_relic,
            has_set4: self.has_set4,
            equipped_title: self.equipped_title.clone(),
            equipped_title_color: self.equipped_title_color.clone(),
            equipped_wing_id: self.equipped_wing_id,
            element: self.element,
            ready,
        }
    }
}

pub fn encode_ghost_code(profile: &FighterProfile) -> Result<String, String> {
    let json = serde_json::to_vec(profile).map_err(|e| format!("Lỗi nén Bóng Ma: {e}"))?;
    Ok(format!("{GHOST_CODE_PREFIX}{}", base64url_encode(&json)))
}

pub fn decode_ghost_code(code: &str) -> Result<FighterProfile, String> {
    let trimmed = code.trim();
    let payload = trimmed
        .strip_prefix(GHOST_CODE_PREFIX)
        .ok_or_else(|| "Mã Bóng Ma phải bắt đầu bằng TRPG7:".to_string())?;
    let bytes = base64url_decode(payload)?;
    let mut prof: FighterProfile = serde_json::from_slice(&bytes)
        .map_err(|_| "Mã Bóng Ma bị lỗi hoặc không đúng định dạng!".to_string())?;
    // Sanitize clamped bounds so tampered codes cannot break PvP fairness
    prof.max_hp = prof.max_hp.clamp(150, 500_000);
    prof.atk = prof.atk.clamp(5, 80_000);
    prof.def = prof.def.clamp(0, 40_000);
    prof.crit_rate = prof.crit_rate.clamp(0.05, 0.80);
    prof.crit_damage = prof.crit_damage.clamp(1.3, 3.8);
    prof.speed = prof.speed.clamp(0.6, 2.6);
    prof.attack_range = prof.attack_range.clamp(38.0, 220.0);
    if prof.name.trim().is_empty() {
        prof.name = "Bóng Ma Vô Danh".to_string();
    }
    Ok(prof)
}

#[derive(Debug, Clone)]
pub struct PendingTradeCommit {
    pub outgoing_ids: Vec<String>,
    pub outgoing_gold: u64,
    pub incoming_items: Vec<InventoryItem>,
    pub incoming_gold: u64,
}

/// Newline-delimited JSON wire protocol for TCP 1v1 LAN PvP, 2-4 Player Co-op Dungeons & LAN Trade.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "msg", rename_all = "snake_case")]
pub enum LanWireMessage {
    Hello {
        profile: FighterProfile,
    },
    RoomModeInfo {
        mode: LanRoomMode,
        coop_kind: Option<DungeonKind>,
        coop_tier: u8,
        party_members: Vec<PvpFighterSnapshot>,
    },
    Ready {
        ready: bool,
    },
    MatchStart {
        seed: u64,
    },
    StateSync {
        x: f32,
        facing: Facing,
        anim_state: HeroAnimState,
        hp: i32,
        max_hp: i32,
        rage: f32,
        damage_dealt: i32,
        is_crit: bool,
        skill_vfx: Option<String>,
        skill_label: Option<String>,
        is_ultimate: bool,
    },
    MatchEnd {
        winner_is_host: bool,
    },
    // V7.0 Co-op Dungeon Messages
    CoopStart {
        kind: DungeonKind,
        tier: u8,
        party_size: u8,
    },
    CoopPeerTick {
        sender_name: String,
        x: f32,
        facing: Facing,
        anim_state: HeroAnimState,
        hp: i32,
        max_hp: i32,
        boss_damage: i32,
        skill_vfx: Option<String>,
    },
    // V7.0 Safe 2-Player LAN Trade Messages
    TradeOpen {
        sender_name: String,
    },
    TradeOffer {
        items: Vec<InventoryItem>,
        gold: u64,
    },
    TradeLock {
        locked: bool,
    },
    TradeConfirm {
        confirmed: bool,
    },
    TradeCancel,
    Leave,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct RoomBeacon {
    room_name: String,
    host_name: String,
    class_id: String,
    level: u32,
    ip: String,
    port: u16,
    #[serde(default)]
    mode: LanRoomMode,
    #[serde(default)]
    coop_kind: Option<DungeonKind>,
    #[serde(default = "default_beacon_tier")]
    coop_tier: u8,
    #[serde(default = "default_beacon_cnt")]
    player_count: u8,
    #[serde(default = "default_beacon_max")]
    max_players: u8,
}

fn default_beacon_tier() -> u8 {
    1
}
fn default_beacon_cnt() -> u8 {
    1
}
fn default_beacon_max() -> u8 {
    2
}

/// Detects the machine's preferred LAN IPv4 address via the OS routing table (sends 0 packets).
pub fn detect_local_lan_ip() -> String {
    if let Ok(sock) = StdUdpSocket::bind("0.0.0.0:0") {
        if sock.connect("8.8.8.8:80").is_ok() {
            if let Ok(local) = sock.local_addr() {
                return local.ip().to_string();
            }
        }
    }
    "127.0.0.1".to_string()
}

/// Compute balanced PvP damage between two fighters using 6-element counter, Relic PvP stats & Mythic passives.
#[allow(dead_code)]
pub fn compute_pvp_damage(
    attacker: &FighterProfile,
    defender_def: i32,
    defender_element: Element,
    skill_mult: f32,
    skill_element: Element,
    is_crit: bool,
) -> i32 {
    compute_pvp_damage_v6(
        attacker,
        defender_def,
        defender_element,
        0.0,
        1.0,
        skill_mult,
        skill_element,
        is_crit,
    )
}

#[allow(clippy::too_many_arguments)]
pub fn compute_pvp_damage_v6(
    attacker: &FighterProfile,
    defender_def: i32,
    defender_element: Element,
    defender_crit_resist: f32,
    defender_hp_ratio: f32,
    skill_mult: f32,
    skill_element: Element,
    is_crit: bool,
) -> i32 {
    let elem_mult = Element::counter_multiplier(skill_element, defender_element);
    let exec_mult = if attacker.has_executioner && defender_hp_ratio <= 0.35 {
        1.35
    } else {
        1.0
    };
    let raw = (attacker.atk as f32) * skill_mult * elem_mult * exec_mult;
    let eff_def = (defender_def.max(0) as f32) * (1.0 - attacker.pvp_armor_pen.clamp(0.0, 0.55));
    let mitigation = 100.0 / (100.0 + eff_def * 1.4);
    let crit_mult = if is_crit {
        let bonus = (attacker.crit_damage - 1.0) * (1.0 - defender_crit_resist.clamp(0.0, 0.60));
        1.0 + bonus.max(0.15)
    } else {
        1.0
    };
    (raw * mitigation * crit_mult * PVP_DAMAGE_MULTIPLIER)
        .round()
        .max(2.0) as i32
}

struct PeerConn {
    tx: mpsc::UnboundedSender<LanWireMessage>,
    profile: Option<FighterProfile>,
    snapshot: Option<PvpFighterSnapshot>,
}

struct LanInner {
    state: LanPvpState,
    local_profile: Option<FighterProfile>,
    remote_profile: Option<FighterProfile>,
    /// Primary peer channel (for 1v1 PvP, Client->Host, and LAN Trade)
    tx_out: Option<mpsc::UnboundedSender<LanWireMessage>>,
    /// Multi-peer connections for Host Co-op Dungeons (up to 3 remote teammates)
    peers: HashMap<u64, PeerConn>,
    next_peer_id: u64,
    discovered: HashMap<String, (LanRoomInfo, Instant)>,
    pending_events: Vec<CombatEvent>,
    /// Set once when a LAN PvP match ends so `main.rs` can record win/loss + grant rewards once.
    pending_match_reward: Option<bool>,
    /// Set once when a Ghost PvP match ends
    pending_ghost_reward: Option<bool>,
    /// Set when Co-op dungeon starts on host or client so `main.rs` opens scaled Dungeon
    pending_coop_start: Option<(DungeonKind, u8, usize)>,
    /// Queued remote teammate boss damage in Co-op Dungeon
    pending_coop_damage: Vec<(i32, f32)>,
    /// Set once when both players lock & confirm a LAN Trade
    pending_trade_commit: Option<PendingTradeCommit>,
    // Local duel timers
    attack_cd_ms: u32,
    anim_ms: u32,
    skill_cd_ms: u32,
    sync_accum_ms: u32,
    // Ghost AI duel timers
    ghost_attack_cd_ms: u32,
    ghost_anim_ms: u32,
    ghost_skill_cd_ms: u32,
    pending_damage_to_send: i32,
    pending_crit_to_send: bool,
    pending_vfx_to_send: Option<(String, String, bool)>,
    coop_sync_accum_ms: u32,
    tasks: Vec<JoinHandle<()>>,
}

impl Default for LanInner {
    fn default() -> Self {
        Self {
            state: LanPvpState {
                phase: LanPvpPhase::Idle,
                mode: LanRoomMode::Pvp,
                is_host: false,
                local_ip: detect_local_lan_ip(),
                port: DEFAULT_LAN_TCP_PORT,
                local_ready: false,
                peer_ready: false,
                local_fighter: None,
                opponent: None,
                coop_peers: Vec::new(),
                coop_kind: None,
                coop_tier: 1,
                coop_boss_hp_scale: 1.0,
                trade: LanTradeState::default(),
                is_ghost_match: false,
                discovered_rooms: Vec::new(),
                winner_is_local: None,
                status_message: "Chưa kết nối phòng LAN.".to_string(),
                match_elapsed_ms: 0,
                return_countdown_ms: 0,
            },
            local_profile: None,
            remote_profile: None,
            tx_out: None,
            peers: HashMap::new(),
            next_peer_id: 1,
            discovered: HashMap::new(),
            pending_events: Vec::new(),
            pending_match_reward: None,
            pending_ghost_reward: None,
            pending_coop_start: None,
            pending_coop_damage: Vec::new(),
            pending_trade_commit: None,
            attack_cd_ms: 0,
            anim_ms: 0,
            skill_cd_ms: 1400,
            sync_accum_ms: 0,
            ghost_attack_cd_ms: 600,
            ghost_anim_ms: 0,
            ghost_skill_cd_ms: 1900,
            pending_damage_to_send: 0,
            pending_crit_to_send: false,
            pending_vfx_to_send: None,
            coop_sync_accum_ms: 0,
            tasks: Vec::new(),
        }
    }
}

pub struct LanPvpManager {
    inner: Arc<Mutex<LanInner>>,
}

impl Default for LanPvpManager {
    fn default() -> Self {
        Self::new()
    }
}

impl LanPvpManager {
    pub fn new() -> Self {
        Self {
            inner: Arc::new(Mutex::new(LanInner::default())),
        }
    }

    pub fn snapshot_state(&self) -> LanPvpState {
        if let Ok(mut g) = self.inner.lock() {
            let now = Instant::now();
            g.discovered
                .retain(|_, (_, ts)| now.duration_since(*ts) < Duration::from_secs(6));
            g.state.discovered_rooms = g.discovered.values().map(|(r, _)| r.clone()).collect();
            g.state.clone()
        } else {
            LanPvpState::default()
        }
    }

    pub fn is_in_match(&self) -> bool {
        self.inner
            .lock()
            .map(|g| {
                g.state.mode == LanRoomMode::Pvp
                    && matches!(g.state.phase, LanPvpPhase::InMatch | LanPvpPhase::Finished)
            })
            .unwrap_or(false)
    }

    pub fn is_in_coop_active(&self) -> bool {
        self.inner
            .lock()
            .map(|g| g.state.mode == LanRoomMode::Coop && g.state.phase == LanPvpPhase::InMatch)
            .unwrap_or(false)
    }

    pub fn take_pending_events(&self) -> Vec<CombatEvent> {
        if let Ok(mut g) = self.inner.lock() {
            std::mem::take(&mut g.pending_events)
        } else {
            Vec::new()
        }
    }

    pub fn take_match_reward(&self) -> Option<bool> {
        if let Ok(mut g) = self.inner.lock() {
            g.pending_match_reward.take()
        } else {
            None
        }
    }

    pub fn take_ghost_reward(&self) -> Option<bool> {
        if let Ok(mut g) = self.inner.lock() {
            g.pending_ghost_reward.take()
        } else {
            None
        }
    }

    pub fn take_coop_start(&self) -> Option<(DungeonKind, u8, usize)> {
        if let Ok(mut g) = self.inner.lock() {
            g.pending_coop_start.take()
        } else {
            None
        }
    }

    pub fn take_coop_damage(&self) -> Vec<(i32, f32)> {
        if let Ok(mut g) = self.inner.lock() {
            std::mem::take(&mut g.pending_coop_damage)
        } else {
            Vec::new()
        }
    }

    pub fn take_trade_commit(&self) -> Option<PendingTradeCommit> {
        if let Ok(mut g) = self.inner.lock() {
            g.pending_trade_commit.take()
        } else {
            None
        }
    }

    fn abort_tasks(inner: &mut LanInner) {
        for handle in inner.tasks.drain(..) {
            handle.abort();
        }
        inner.tx_out = None;
        inner.peers.clear();
    }

    fn broadcast_all(inner: &LanInner, msg: &LanWireMessage, exclude_peer: Option<u64>) {
        if !inner.peers.is_empty() {
            for (pid, p) in &inner.peers {
                if Some(*pid) != exclude_peer {
                    let _ = p.tx.send(msg.clone());
                }
            }
        } else if let Some(ref tx) = inner.tx_out {
            let _ = tx.send(msg.clone());
        }
    }

    fn rebuild_coop_peers_locked(g: &mut LanInner) {
        g.state.coop_peers = g
            .peers
            .values()
            .filter_map(|p| p.snapshot.clone())
            .collect();
        let total = 1 + g.state.coop_peers.len();
        g.state.coop_boss_hp_scale = 1.0 + 0.70 * ((total.saturating_sub(1)) as f32);
    }

    /// Start UDP discovery listener (port 24681) so nearby LAN hosts appear automatically.
    pub fn start_discovery_listener(&self) {
        let inner_arc = Arc::clone(&self.inner);
        tauri::async_runtime::spawn(async move {
            let Ok(sock) = UdpSocket::bind(("0.0.0.0", LAN_DISCOVERY_UDP_PORT)).await else {
                return;
            };
            let _ = sock.set_broadcast(true);
            let mut buf = [0u8; 1024];
            loop {
                match sock.recv_from(&mut buf).await {
                    Ok((len, src)) => {
                        if let Ok(beacon) = serde_json::from_slice::<RoomBeacon>(&buf[..len]) {
                            if let Ok(mut g) = inner_arc.lock() {
                                if g.state.is_host
                                    && g.state.phase != LanPvpPhase::Idle
                                    && beacon.ip == g.state.local_ip
                                    && beacon.port == g.state.port
                                {
                                    continue;
                                }
                                let ip = if beacon.ip == "0.0.0.0" || beacon.ip.is_empty() {
                                    src.ip().to_string()
                                } else {
                                    beacon.ip.clone()
                                };
                                let key = format!("{}:{}", ip, beacon.port);
                                g.discovered.insert(
                                    key,
                                    (
                                        LanRoomInfo {
                                            room_name: beacon.room_name,
                                            host_name: beacon.host_name,
                                            class_id: beacon.class_id,
                                            level: beacon.level,
                                            ip,
                                            port: beacon.port,
                                            mode: beacon.mode,
                                            coop_kind: beacon.coop_kind,
                                            coop_tier: beacon.coop_tier,
                                            player_count: beacon.player_count,
                                            max_players: beacon.max_players,
                                        },
                                        Instant::now(),
                                    ),
                                );
                            }
                        }
                    }
                    Err(_) => {
                        tokio::time::sleep(Duration::from_millis(500)).await;
                    }
                }
            }
        });
    }

    /// Host a 1v1 LAN PvP room on `0.0.0.0:port` + broadcast UDP beacon every 1.2s.
    pub async fn host_room(&self, profile: FighterProfile, port: u16) -> Result<LanPvpState, String> {
        self.host_room_with_mode(profile, port, LanRoomMode::Pvp, None, 1)
            .await
    }

    /// Host a 2–4 Player LAN Co-op Dungeon room (Boss HP scales 1.0x + 0.7x per teammate).
    pub async fn host_coop_room(
        &self,
        profile: FighterProfile,
        kind: DungeonKind,
        tier: u8,
        port: u16,
    ) -> Result<LanPvpState, String> {
        self.host_room_with_mode(profile, port, LanRoomMode::Coop, Some(kind), tier.clamp(1, 5))
            .await
    }

    async fn host_room_with_mode(
        &self,
        profile: FighterProfile,
        port: u16,
        mode: LanRoomMode,
        coop_kind: Option<DungeonKind>,
        coop_tier: u8,
    ) -> Result<LanPvpState, String> {
        let listen_port = if port == 0 { DEFAULT_LAN_TCP_PORT } else { port };
        let listener = TcpListener::bind(("0.0.0.0", listen_port))
            .await
            .map_err(|e| format!("Không thể mở cổng LAN {listen_port}: {e}"))?;

        let local_ip = detect_local_lan_ip();

        {
            let mut g = self.inner.lock().map_err(|_| "LAN lock poisoned")?;
            Self::abort_tasks(&mut g);
            g.local_profile = Some(profile.clone());
            g.remote_profile = None;
            g.state.phase = LanPvpPhase::Hosting;
            g.state.mode = mode;
            g.state.is_host = true;
            g.state.is_ghost_match = false;
            g.state.local_ip = local_ip.clone();
            g.state.port = listen_port;
            g.state.local_ready = false;
            g.state.peer_ready = false;
            g.state.local_fighter = Some(profile.to_snapshot(260.0, Facing::Right, false));
            g.state.opponent = None;
            g.state.coop_peers.clear();
            g.state.coop_kind = coop_kind;
            g.state.coop_tier = coop_tier;
            g.state.coop_boss_hp_scale = 1.0;
            g.state.trade = LanTradeState::default();
            g.state.winner_is_local = None;
            g.state.match_elapsed_ms = 0;
            g.state.return_countdown_ms = 0;
            g.state.status_message = match mode {
                LanRoomMode::Pvp => {
                    format!("Đang mở phòng PvP tại {local_ip}:{listen_port} — Chờ đối thủ...")
                }
                LanRoomMode::Coop => format!(
                    "Đang mở phòng Co-op T{coop_tier} tại {local_ip}:{listen_port} (1/4) — Chờ tổ đội..."
                ),
            };
        }

        // Spawn UDP Broadcast Beacon task
        let beacon_inner = Arc::clone(&self.inner);
        let beacon_profile = profile.clone();
        let beacon_ip = local_ip.clone();
        let beacon_handle = tokio::spawn(async move {
            let Ok(sock) = UdpSocket::bind("0.0.0.0:0").await else {
                return;
            };
            let _ = sock.set_broadcast(true);
            let target: SocketAddr = ([255, 255, 255, 255], LAN_DISCOVERY_UDP_PORT).into();
            loop {
                let (keep_broadcasting, count) = beacon_inner
                    .lock()
                    .map(|g| {
                        let active = match g.state.mode {
                            LanRoomMode::Pvp => g.state.phase == LanPvpPhase::Hosting,
                            LanRoomMode::Coop => {
                                matches!(g.state.phase, LanPvpPhase::Hosting | LanPvpPhase::Connected)
                                    && g.peers.len() < MAX_COOP_REMOTE_PEERS
                            }
                        };
                        (active, (1 + g.peers.len()) as u8)
                    })
                    .unwrap_or((false, 1));
                if !keep_broadcasting {
                    break;
                }
                let max_players = if mode == LanRoomMode::Coop { 4 } else { 2 };
                let prefix = if mode == LanRoomMode::Coop {
                    format!("[Co-op T{coop_tier}] ")
                } else {
                    "[PvP] ".to_string()
                };
                let payload = serde_json::to_vec(&RoomBeacon {
                    room_name: format!("{prefix}Phòng của {}", beacon_profile.name),
                    host_name: beacon_profile.name.clone(),
                    class_id: beacon_profile.class_id.clone(),
                    level: beacon_profile.level,
                    ip: beacon_ip.clone(),
                    port: listen_port,
                    mode,
                    coop_kind,
                    coop_tier,
                    player_count: count,
                    max_players,
                })
                .unwrap_or_default();
                let _ = sock.send_to(&payload, target).await;
                tokio::time::sleep(Duration::from_millis(1200)).await;
            }
        });

        // Spawn TCP Accept task (1 peer for PvP, up to 3 remote peers for Co-op)
        let accept_inner = Arc::clone(&self.inner);
        let accept_handle = tokio::spawn(async move {
            let max_accepts = if mode == LanRoomMode::Coop {
                MAX_COOP_REMOTE_PEERS
            } else {
                1
            };
            loop {
                let current_peers = accept_inner
                    .lock()
                    .map(|g| g.peers.len())
                    .unwrap_or(max_accepts);
                if current_peers >= max_accepts {
                    tokio::time::sleep(Duration::from_millis(400)).await;
                    continue;
                }
                match listener.accept().await {
                    Ok((stream, peer_addr)) => {
                        Self::attach_stream(Arc::clone(&accept_inner), stream, peer_addr.to_string());
                        if mode == LanRoomMode::Pvp {
                            break;
                        }
                    }
                    Err(_) => break,
                }
            }
        });

        if let Ok(mut g) = self.inner.lock() {
            g.tasks.push(beacon_handle);
            g.tasks.push(accept_handle);
        }

        Ok(self.snapshot_state())
    }

    /// Join a remote LAN Host at `addr` (supports both PvP and Co-op rooms automatically).
    pub async fn join_room(&self, raw_addr: String, profile: FighterProfile) -> Result<LanPvpState, String> {
        let cleaned = raw_addr.trim();
        if cleaned.is_empty() {
            return Err("Vui lòng nhập địa chỉ IP:Port của phòng LAN".to_string());
        }
        let target = if cleaned.contains(':') {
            cleaned.to_string()
        } else {
            format!("{cleaned}:{DEFAULT_LAN_TCP_PORT}")
        };

        let stream = tokio::time::timeout(Duration::from_secs(4), TcpStream::connect(&target))
            .await
            .map_err(|_| format!("Hết thời gian kết nối tới {target}"))?
            .map_err(|e| format!("Không thể kết nối tới {target}: {e}"))?;

        {
            let mut g = self.inner.lock().map_err(|_| "LAN lock poisoned")?;
            Self::abort_tasks(&mut g);
            g.local_profile = Some(profile.clone());
            g.remote_profile = None;
            g.state.phase = LanPvpPhase::Connected;
            g.state.mode = LanRoomMode::Pvp;
            g.state.is_host = false;
            g.state.is_ghost_match = false;
            g.state.local_ready = false;
            g.state.peer_ready = false;
            g.state.local_fighter = Some(profile.to_snapshot(760.0, Facing::Left, false));
            g.state.opponent = None;
            g.state.coop_peers.clear();
            g.state.trade = LanTradeState::default();
            g.state.winner_is_local = None;
            g.state.match_elapsed_ms = 0;
            g.state.return_countdown_ms = 0;
            g.state.status_message = format!("Đã kết nối tới {target}! Chờ bắt đầu hoặc Giao dịch.");
        }

        Self::attach_stream(Arc::clone(&self.inner), stream, target);
        Ok(self.snapshot_state())
    }

    fn attach_stream(inner_arc: Arc<Mutex<LanInner>>, stream: TcpStream, peer_label: String) {
        let _ = stream.set_nodelay(true);
        let (read_half, mut write_half) = stream.into_split();
        let (tx, mut rx) = mpsc::unbounded_channel::<LanWireMessage>();

        let (peer_id, local_hello, mode_info_opt) = if let Ok(mut g) = inner_arc.lock() {
            let pid = g.next_peer_id;
            g.next_peer_id += 1;
            if g.tx_out.is_none() {
                g.tx_out = Some(tx.clone());
            }
            g.peers.insert(
                pid,
                PeerConn {
                    tx: tx.clone(),
                    profile: None,
                    snapshot: None,
                },
            );
            if g.state.phase == LanPvpPhase::Hosting {
                g.state.phase = LanPvpPhase::Connected;
                if g.state.mode == LanRoomMode::Coop {
                    g.state.status_message = format!(
                        "Đồng đội ({peer_label}) đã vào tổ đội ({}/4)! Host có thể Bắt đầu Hầm Ngục.",
                        1 + g.peers.len()
                    );
                } else {
                    g.state.status_message =
                        format!("Đối thủ ({peer_label}) đã vào phòng! Bấm Sẵn sàng.");
                }
            }
            let mode_msg = if g.state.is_host {
                let mut members = Vec::new();
                if let Some(ref lf) = g.state.local_fighter {
                    members.push(lf.clone());
                }
                for p in g.peers.values() {
                    if let Some(ref s) = p.snapshot {
                        members.push(s.clone());
                    }
                }
                Some(LanWireMessage::RoomModeInfo {
                    mode: g.state.mode,
                    coop_kind: g.state.coop_kind,
                    coop_tier: g.state.coop_tier,
                    party_members: members,
                })
            } else {
                None
            };
            (pid, g.local_profile.clone(), mode_msg)
        } else {
            return;
        };

        if let Some(prof) = local_hello {
            let _ = tx.send(LanWireMessage::Hello { profile: prof });
        }
        if let Some(mode_msg) = mode_info_opt {
            let _ = tx.send(mode_msg);
        }

        // Writer task
        let write_handle = tokio::spawn(async move {
            while let Some(msg) = rx.recv().await {
                if let Ok(mut line) = serde_json::to_string(&msg) {
                    line.push('\n');
                    if write_half.write_all(line.as_bytes()).await.is_err() {
                        break;
                    }
                }
            }
        });

        // Reader task
        let read_inner = Arc::clone(&inner_arc);
        let read_handle = tokio::spawn(async move {
            let mut reader = BufReader::new(read_half);
            let mut line = String::new();
            loop {
                line.clear();
                match reader.read_line(&mut line).await {
                    Ok(0) | Err(_) => {
                        if let Ok(mut g) = read_inner.lock() {
                            g.peers.remove(&peer_id);
                            if g.state.mode == LanRoomMode::Coop && g.state.is_host {
                                Self::rebuild_coop_peers_locked(&mut g);
                                if g.peers.is_empty() && g.state.phase == LanPvpPhase::Connected {
                                    g.state.phase = LanPvpPhase::Hosting;
                                }
                                g.state.status_message = format!(
                                    "1 thành viên đã rời tổ đội (còn {}/4).",
                                    1 + g.peers.len()
                                );
                            } else if g.state.phase != LanPvpPhase::Idle && !g.state.is_ghost_match {
                                g.state.phase = LanPvpPhase::Idle;
                                g.state.opponent = None;
                                g.state.coop_peers.clear();
                                g.state.trade = LanTradeState::default();
                                g.state.local_ready = false;
                                g.state.peer_ready = false;
                                g.state.status_message = "Đối thủ đã ngắt kết nối LAN.".to_string();
                                g.tx_out = None;
                            }
                        }
                        break;
                    }
                    Ok(_) => {
                        let trimmed = line.trim();
                        if trimmed.is_empty() {
                            continue;
                        }
                        if let Ok(msg) = serde_json::from_str::<LanWireMessage>(trimmed) {
                            Self::handle_incoming(&read_inner, peer_id, msg);
                        }
                    }
                }
            }
        });

        if let Ok(mut g) = inner_arc.lock() {
            g.tasks.push(write_handle);
            g.tasks.push(read_handle);
        }
    }

    fn handle_incoming(inner_arc: &Arc<Mutex<LanInner>>, peer_id: u64, msg: LanWireMessage) {
        let Ok(mut g) = inner_arc.lock() else {
            return;
        };
        match msg {
            LanWireMessage::Hello { profile } => {
                let opp_x = if g.state.is_host {
                    680.0 + ((peer_id % 3) as f32) * 55.0
                } else {
                    260.0
                };
                let opp_face = if g.state.is_host {
                    Facing::Left
                } else {
                    Facing::Right
                };
                let snap = profile.to_snapshot(opp_x, opp_face, g.state.peer_ready);
                if let Some(p) = g.peers.get_mut(&peer_id) {
                    p.profile = Some(profile.clone());
                    p.snapshot = Some(snap.clone());
                }
                if g.state.mode == LanRoomMode::Coop {
                    Self::rebuild_coop_peers_locked(&mut g);
                    g.state.status_message = format!(
                        "Tổ đội Co-op T{} ({}/4 • Boss HP ×{:.1}) — {} đã tham gia!",
                        g.state.coop_tier,
                        1 + g.state.coop_peers.len(),
                        g.state.coop_boss_hp_scale,
                        profile.name
                    );
                    // Broadcast updated member roster to all teammates if host
                    if g.state.is_host {
                        let mut members = Vec::new();
                        if let Some(ref lf) = g.state.local_fighter {
                            members.push(lf.clone());
                        }
                        members.extend(g.state.coop_peers.clone());
                        let info = LanWireMessage::RoomModeInfo {
                            mode: LanRoomMode::Coop,
                            coop_kind: g.state.coop_kind,
                            coop_tier: g.state.coop_tier,
                            party_members: members,
                        };
                        Self::broadcast_all(&g, &info, None);
                    }
                } else {
                    g.state.opponent = Some(snap);
                    g.state.status_message = format!(
                        "Đã kết nối với {} (Lv.{})! Bấm Sẵn sàng hoặc mở Giao Dịch.",
                        profile.name, profile.level
                    );
                    g.remote_profile = Some(profile);
                }
            }
            LanWireMessage::RoomModeInfo {
                mode,
                coop_kind,
                coop_tier,
                party_members,
            } => {
                g.state.mode = mode;
                g.state.coop_kind = coop_kind;
                g.state.coop_tier = coop_tier;
                if mode == LanRoomMode::Coop {
                    let my_name = g.local_profile.as_ref().map(|p| p.name.as_str()).unwrap_or("");
                    g.state.coop_peers = party_members
                        .into_iter()
                        .filter(|m| m.name != my_name)
                        .collect();
                    let total = 1 + g.state.coop_peers.len();
                    g.state.coop_boss_hp_scale = 1.0 + 0.70 * ((total.saturating_sub(1)) as f32);
                    g.state.status_message = format!(
                        "Đã vào tổ đội Co-op T{coop_tier} ({total}/4 • Boss HP ×{:.1})! Chờ Host bắt đầu.",
                        g.state.coop_boss_hp_scale
                    );
                }
            }
            LanWireMessage::Ready { ready } => {
                g.state.peer_ready = ready;
                if let Some(ref mut opp) = g.state.opponent {
                    opp.ready = ready;
                }
                if g.state.is_host
                    && g.state.mode == LanRoomMode::Pvp
                    && g.state.phase == LanPvpPhase::Connected
                    && g.state.local_ready
                    && g.state.peer_ready
                {
                    let seed: u64 = rand::thread_rng().gen();
                    if let Some(ref tx) = g.tx_out {
                        let _ = tx.send(LanWireMessage::MatchStart { seed });
                    }
                    Self::begin_match_locked(&mut g, 1280.0);
                }
            }
            LanWireMessage::MatchStart { .. } => {
                if g.state.phase == LanPvpPhase::Connected || g.state.phase == LanPvpPhase::Finished
                {
                    Self::begin_match_locked(&mut g, 1280.0);
                }
            }
            LanWireMessage::CoopStart {
                kind,
                tier,
                party_size,
            } => {
                g.state.mode = LanRoomMode::Coop;
                g.state.coop_kind = Some(kind);
                g.state.coop_tier = tier;
                g.state.phase = LanPvpPhase::InMatch;
                g.state.coop_boss_hp_scale =
                    1.0 + 0.70 * ((party_size.saturating_sub(1)) as f32);
                g.pending_coop_start = Some((kind, tier, party_size as usize));
                g.state.status_message = format!(
                    "⚔ TỔ ĐỘI CO-OP ({party_size} người) ĐANG ĐÁNH HẦM NGỤC T{tier}!"
                );
            }
            LanWireMessage::CoopPeerTick {
                sender_name,
                x,
                facing,
                anim_state,
                hp,
                max_hp,
                boss_damage,
                skill_vfx,
            } => {
                // Relay to other clients if we are the Co-op Host
                if g.state.is_host {
                    let relay = LanWireMessage::CoopPeerTick {
                        sender_name: sender_name.clone(),
                        x,
                        facing,
                        anim_state,
                        hp,
                        max_hp,
                        boss_damage,
                        skill_vfx: skill_vfx.clone(),
                    };
                    Self::broadcast_all(&g, &relay, Some(peer_id));
                }
                if let Some(peer) = g.peers.get_mut(&peer_id) {
                    if let Some(ref mut s) = peer.snapshot {
                        s.x = x;
                        s.facing = facing;
                        s.anim_state = anim_state;
                        s.hp = hp;
                        s.max_hp = max_hp.max(1);
                    }
                }
                if let Some(cp) = g
                    .state
                    .coop_peers
                    .iter_mut()
                    .find(|p| p.name == sender_name)
                {
                    cp.x = x;
                    cp.facing = facing;
                    cp.anim_state = anim_state;
                    cp.hp = hp;
                    cp.max_hp = max_hp.max(1);
                }
                if boss_damage > 0 {
                    g.pending_coop_damage.push((boss_damage, x));
                }
                if let Some(vfx) = skill_vfx {
                    g.pending_events.push(CombatEvent::SkillCast {
                        skill_id: "coop_peer".to_string(),
                        vfx_type: vfx,
                        caster_x: x,
                        target_x: x + if facing == Facing::Right { 80.0 } else { -80.0 },
                        is_ultimate: false,
                        label: sender_name,
                    });
                }
            }
            LanWireMessage::TradeOpen { sender_name } => {
                g.state.trade = LanTradeState {
                    active: true,
                    peer_id: Some(peer_id),
                    peer_name: sender_name.clone(),
                    status: format!("🤝 {sender_name} đã mở khung Giao Dịch!"),
                    ..LanTradeState::default()
                };
            }
            LanWireMessage::TradeOffer { items, gold } => {
                g.state.trade.active = true;
                g.state.trade.peer_items = items;
                g.state.trade.peer_gold = gold;
                // Any offer edit resets both lock & confirm for anti-scam safety
                g.state.trade.local_locked = false;
                g.state.trade.local_confirmed = false;
                g.state.trade.peer_locked = false;
                g.state.trade.peer_confirmed = false;
                g.state.trade.status =
                    "Đối tác vừa cập nhật vật phẩm/Vàng. Hãy kiểm tra và bấm [Khóa].".to_string();
            }
            LanWireMessage::TradeLock { locked } => {
                g.state.trade.peer_locked = locked;
                if !locked {
                    g.state.trade.peer_confirmed = false;
                    g.state.trade.local_confirmed = false;
                }
                g.state.trade.status = if locked {
                    "🔒 Đối tác đã Khóa giao dịch.".to_string()
                } else {
                    "🔓 Đối tác đã mở khóa để chỉnh sửa.".to_string()
                };
            }
            LanWireMessage::TradeConfirm { confirmed } => {
                g.state.trade.peer_confirmed = confirmed;
                if g.state.trade.local_locked
                    && g.state.trade.peer_locked
                    && g.state.trade.local_confirmed
                    && g.state.trade.peer_confirmed
                {
                    Self::queue_trade_commit_locked(&mut g);
                } else if confirmed {
                    g.state.trade.status =
                        "✅ Đối tác đã Xác nhận! Bấm [Xác nhận] để hoàn tất.".to_string();
                }
            }
            LanWireMessage::TradeCancel => {
                g.state.trade = LanTradeState {
                    status: "❌ Giao dịch đã bị hủy.".to_string(),
                    ..LanTradeState::default()
                };
            }
            LanWireMessage::StateSync {
                x,
                facing,
                anim_state,
                hp,
                max_hp,
                rage,
                damage_dealt,
                is_crit,
                skill_vfx,
                skill_label,
                is_ultimate,
            } => {
                if let Some(ref mut opp) = g.state.opponent {
                    opp.x = x;
                    opp.facing = facing;
                    opp.anim_state = anim_state;
                    opp.hp = hp.max(0);
                    opp.max_hp = max_hp.max(1);
                    opp.rage = rage;
                }
                if g.state.phase == LanPvpPhase::InMatch && damage_dealt > 0 {
                    let opp_x = g.state.opponent.as_ref().map(|o| o.x).unwrap_or(500.0);
                    let has_thorns = g
                        .local_profile
                        .as_ref()
                        .map(|p| p.has_pvp_thorns)
                        .unwrap_or(false);
                    let mut local_dead = false;
                    let mut local_x = 300.0;
                    if let Some(ref mut lf) = g.state.local_fighter {
                        lf.hp = (lf.hp - damage_dealt).max(0);
                        local_x = lf.x;
                        if lf.hp == 0 {
                            local_dead = true;
                        }
                    }
                    g.pending_events.push(CombatEvent::Damage {
                        target_uid: None,
                        x: local_x,
                        amount: damage_dealt,
                        is_crit,
                        is_player_hit: true,
                        from_click: false,
                    });
                    if has_thorns && !local_dead {
                        let thorns_dmg = ((damage_dealt as f32) * 0.30).round().max(2.0) as i32;
                        g.pending_damage_to_send += thorns_dmg;
                        if let Some(ref mut opp) = g.state.opponent {
                            opp.hp = (opp.hp - thorns_dmg).max(0);
                        }
                        g.pending_events.push(CombatEvent::Damage {
                            target_uid: None,
                            x: opp_x,
                            amount: thorns_dmg,
                            is_crit: false,
                            is_player_hit: false,
                            from_click: false,
                        });
                    }
                    if let Some(vfx) = skill_vfx {
                        g.pending_events.push(CombatEvent::SkillCast {
                            skill_id: "pvp_remote".to_string(),
                            vfx_type: vfx,
                            caster_x: opp_x,
                            target_x: local_x,
                            is_ultimate,
                            label: skill_label.unwrap_or_default(),
                        });
                    }
                    if local_dead {
                        let winner_is_host = !g.state.is_host;
                        if let Some(ref tx) = g.tx_out {
                            let _ = tx.send(LanWireMessage::MatchEnd { winner_is_host });
                        }
                        Self::finish_match_locked(&mut g, false);
                    }
                }
            }
            LanWireMessage::MatchEnd { winner_is_host } => {
                if g.state.phase == LanPvpPhase::InMatch {
                    let local_won = winner_is_host == g.state.is_host;
                    Self::finish_match_locked(&mut g, local_won);
                }
            }
            LanWireMessage::Leave => {
                g.peers.remove(&peer_id);
                if g.state.mode == LanRoomMode::Coop && g.state.is_host {
                    Self::rebuild_coop_peers_locked(&mut g);
                    g.state.status_message = "1 thành viên đã rời tổ đội.".to_string();
                } else {
                    g.state.phase = LanPvpPhase::Idle;
                    g.state.opponent = None;
                    g.state.coop_peers.clear();
                    g.state.trade = LanTradeState::default();
                    g.state.local_ready = false;
                    g.state.peer_ready = false;
                    g.state.status_message = "Đối thủ đã rời phòng LAN.".to_string();
                    Self::abort_tasks(&mut g);
                }
            }
        }
    }

    fn queue_trade_commit_locked(g: &mut LanInner) {
        let outgoing_ids: Vec<String> = g
            .state
            .trade
            .local_items
            .iter()
            .map(|i| i.instance_id.clone())
            .collect();
        let outgoing_gold = g.state.trade.local_gold;
        let incoming_items = std::mem::take(&mut g.state.trade.peer_items);
        let incoming_gold = g.state.trade.peer_gold;
        g.pending_trade_commit = Some(PendingTradeCommit {
            outgoing_ids,
            outgoing_gold,
            incoming_items,
            incoming_gold,
        });
        g.state.trade = LanTradeState {
            active: false,
            status: "🤝 Đang hoàn tất & lưu giao dịch...".to_string(),
            ..LanTradeState::default()
        };
    }

    // ========================================================================
    // V7.0 Co-op Dungeon Control & Tick Sync
    // ========================================================================

    pub fn start_coop_dungeon(&self) -> Result<(LanPvpState, DungeonKind, u8, usize), String> {
        let mut g = self.inner.lock().map_err(|_| "LAN lock poisoned")?;
        if g.state.mode != LanRoomMode::Coop || !g.state.is_host {
            return Err("Chỉ Chủ phòng Co-op mới có thể bắt đầu Hầm Ngục Tổ Đội!".to_string());
        }
        let kind = g.state.coop_kind.unwrap_or(DungeonKind::BossRush);
        let tier = g.state.coop_tier.clamp(1, 5);
        let party_size = (1 + g.peers.len()).clamp(1, 4);
        g.state.phase = LanPvpPhase::InMatch;
        g.state.coop_boss_hp_scale = 1.0 + 0.70 * ((party_size.saturating_sub(1)) as f32);
        g.state.status_message = format!(
            "⚔ TỔ ĐỘI CO-OP ({party_size} người) ĐANG ĐÁNH HẦM NGỤC T{tier}!"
        );
        let msg = LanWireMessage::CoopStart {
            kind,
            tier,
            party_size: party_size as u8,
        };
        Self::broadcast_all(&g, &msg, None);
        Ok((g.state.clone(), kind, tier, party_size))
    }

    pub fn tick_coop_sync(
        &self,
        dt_ms: u32,
        sender_name: &str,
        x: f32,
        facing: Facing,
        anim_state: HeroAnimState,
        hp: i32,
        max_hp: i32,
        boss_damage: i32,
        skill_vfx: Option<String>,
    ) {
        let Ok(mut g) = self.inner.lock() else {
            return;
        };
        if g.state.mode != LanRoomMode::Coop || g.state.phase != LanPvpPhase::InMatch {
            return;
        }
        g.coop_sync_accum_ms = g.coop_sync_accum_ms.saturating_add(dt_ms);
        if g.coop_sync_accum_ms < PVP_SYNC_INTERVAL_MS && boss_damage == 0 {
            return;
        }
        g.coop_sync_accum_ms = 0;
        let msg = LanWireMessage::CoopPeerTick {
            sender_name: sender_name.to_string(),
            x,
            facing,
            anim_state,
            hp,
            max_hp,
            boss_damage,
            skill_vfx,
        };
        Self::broadcast_all(&g, &msg, None);
    }

    // ========================================================================
    // V7.0 Safe 2-Player LAN Trade Controls
    // ========================================================================

    pub fn trade_open(&self) -> Result<LanPvpState, String> {
        let mut g = self.inner.lock().map_err(|_| "LAN lock poisoned")?;
        if g.tx_out.is_none() && g.peers.is_empty() {
            return Err("Cần kết nối phòng LAN với người chơi khác để mở Giao Dịch!".to_string());
        }
        let sender_name = g
            .local_profile
            .as_ref()
            .map(|p| p.name.clone())
            .unwrap_or_else(|| "Người chơi".to_string());
        let peer_name = g
            .state
            .opponent
            .as_ref()
            .map(|o| o.name.clone())
            .or_else(|| g.state.coop_peers.first().map(|p| p.name.clone()))
            .unwrap_or_else(|| "Đối tác LAN".to_string());
        g.state.trade = LanTradeState {
            active: true,
            peer_name,
            status: "🤝 Đã mở khung Giao Dịch! Thêm đồ/Vàng rồi bấm [Khóa].".to_string(),
            ..LanTradeState::default()
        };
        Self::broadcast_all(&g, &LanWireMessage::TradeOpen { sender_name }, None);
        Ok(g.state.clone())
    }

    pub fn trade_set_offer(
        &self,
        items: Vec<InventoryItem>,
        gold: u64,
    ) -> Result<LanPvpState, String> {
        let mut g = self.inner.lock().map_err(|_| "LAN lock poisoned")?;
        if !g.state.trade.active {
            return Err("Khung Giao Dịch chưa được mở!".to_string());
        }
        g.state.trade.local_items = items.clone();
        g.state.trade.local_gold = gold;
        g.state.trade.local_locked = false;
        g.state.trade.local_confirmed = false;
        g.state.trade.peer_locked = false;
        g.state.trade.peer_confirmed = false;
        g.state.trade.status = "Đã cập nhật đề nghị giao dịch. Bấm [Khóa] khi sẵn sàng.".to_string();
        Self::broadcast_all(&g, &LanWireMessage::TradeOffer { items, gold }, None);
        Ok(g.state.clone())
    }

    pub fn trade_set_lock(&self, locked: bool) -> Result<LanPvpState, String> {
        let mut g = self.inner.lock().map_err(|_| "LAN lock poisoned")?;
        if !g.state.trade.active {
            return Err("Khung Giao Dịch chưa được mở!".to_string());
        }
        g.state.trade.local_locked = locked;
        if !locked {
            g.state.trade.local_confirmed = false;
            g.state.trade.peer_confirmed = false;
        }
        g.state.trade.status = if locked {
            "🔒 Bạn đã Khóa giao dịch. Chờ cả 2 khóa để bấm [Xác nhận].".to_string()
        } else {
            "🔓 Bạn đã mở khóa để chỉnh sửa.".to_string()
        };
        Self::broadcast_all(&g, &LanWireMessage::TradeLock { locked }, None);
        Ok(g.state.clone())
    }

    pub fn trade_confirm(&self) -> Result<LanPvpState, String> {
        let mut g = self.inner.lock().map_err(|_| "LAN lock poisoned")?;
        if !g.state.trade.active {
            return Err("Khung Giao Dịch chưa được mở!".to_string());
        }
        if !g.state.trade.local_locked || !g.state.trade.peer_locked {
            return Err("Cả 2 người chơi phải bấm [Khóa] trước khi [Xác nhận]!".to_string());
        }
        g.state.trade.local_confirmed = true;
        Self::broadcast_all(&g, &LanWireMessage::TradeConfirm { confirmed: true }, None);
        if g.state.trade.peer_confirmed {
            Self::queue_trade_commit_locked(&mut g);
        } else {
            g.state.trade.status = "✅ Bạn đã Xác nhận! Đang chờ đối tác xác nhận...".to_string();
        }
        Ok(g.state.clone())
    }

    pub fn trade_cancel(&self) -> LanPvpState {
        if let Ok(mut g) = self.inner.lock() {
            Self::broadcast_all(&g, &LanWireMessage::TradeCancel, None);
            g.state.trade = LanTradeState {
                status: "❌ Đã hủy giao dịch.".to_string(),
                ..LanTradeState::default()
            };
            g.state.clone()
        } else {
            LanPvpState::default()
        }
    }

    // ========================================================================
    // V7.0 Offline Ghost PvP (1v1 AI Duel via Base64 Code)
    // ========================================================================

    pub fn start_ghost_duel(
        &self,
        local_profile: FighterProfile,
        ghost_code: &str,
        playfield_width: f32,
    ) -> Result<LanPvpState, String> {
        let ghost_profile = decode_ghost_code(ghost_code)?;
        let mut g = self.inner.lock().map_err(|_| "LAN lock poisoned")?;
        Self::abort_tasks(&mut g);
        g.local_profile = Some(local_profile);
        g.remote_profile = Some(ghost_profile.clone());
        g.state.mode = LanRoomMode::Pvp;
        g.state.is_host = true;
        g.state.is_ghost_match = true;
        g.state.local_ready = true;
        g.state.peer_ready = true;
        g.ghost_attack_cd_ms = 550;
        g.ghost_anim_ms = 0;
        g.ghost_skill_cd_ms = 1900;
        Self::begin_match_locked(&mut g, playfield_width);
        g.state.status_message = format!(
            "👻 ĐẤU BÓNG MA 1v1: {} (Lv.{} • R{})!",
            ghost_profile.name, ghost_profile.level, ghost_profile.rebirth_count
        );
        Ok(g.state.clone())
    }

    fn begin_match_locked(g: &mut LanInner, playfield_width: f32) {
        let w = playfield_width.max(640.0);
        let left_x = (w * 0.28).clamp(90.0, w - 260.0);
        let right_x = (w * 0.72).clamp(260.0, w - 90.0);
        let (local_x, local_face, opp_x, opp_face) = if g.state.is_host {
            (left_x, Facing::Right, right_x, Facing::Left)
        } else {
            (right_x, Facing::Left, left_x, Facing::Right)
        };

        if let Some(ref lp) = g.local_profile {
            g.state.local_fighter = Some(lp.to_snapshot(local_x, local_face, true));
        }
        if let Some(ref rp) = g.remote_profile {
            g.state.opponent = Some(rp.to_snapshot(opp_x, opp_face, true));
        }

        g.state.phase = LanPvpPhase::InMatch;
        g.state.winner_is_local = None;
        g.state.match_elapsed_ms = 0;
        g.state.return_countdown_ms = 0;
        g.state.status_message = "⚔ TRẬN ĐẤU 1v1 ĐANG DIỄN RA!".to_string();
        g.attack_cd_ms = 400;
        g.skill_cd_ms = 1400;
        g.sync_accum_ms = 0;
        g.pending_damage_to_send = 0;
        g.pending_vfx_to_send = None;
        let label = if g.state.is_ghost_match {
            "👻 ĐẤU BÓNG MA 1v1 BẮT ĐẦU! (2.5x HP • 35% DMG)".to_string()
        } else {
            "⚔ PVP LAN 1v1 BẮT ĐẦU! (2.5x HP • 35% DMG)".to_string()
        };
        g.pending_events.push(CombatEvent::QuestBanner {
            x: w * 0.5,
            label,
            color: if g.state.is_ghost_match {
                "#e879f9".to_string()
            } else {
                "#f43f5e".to_string()
            },
        });
    }

    fn finish_match_locked(g: &mut LanInner, local_won: bool) {
        g.state.phase = LanPvpPhase::Finished;
        g.state.winner_is_local = Some(local_won);
        g.state.local_ready = false;
        g.state.peer_ready = false;
        g.state.return_countdown_ms = PVP_RETURN_DELAY_MS;
        if g.state.is_ghost_match {
            g.pending_ghost_reward = Some(local_won);
        } else {
            g.pending_match_reward = Some(local_won);
        }
        let lx = g.state.local_fighter.as_ref().map(|f| f.x).unwrap_or(320.0);
        if local_won {
            g.state.status_message = if g.state.is_ghost_match {
                "👻 CHIẾN THẮNG BÓNG MA! (+Vàng & +12 Điểm Vinh Quang)".to_string()
            } else {
                "🏆 CHIẾN THẮNG! (+Vàng & +1 Chìa Khóa Hầm Ngục)".to_string()
            };
            g.pending_events.push(CombatEvent::QuestBanner {
                x: lx,
                label: if g.state.is_ghost_match {
                    "👻 CHIẾN THẮNG BÓNG MA!".to_string()
                } else {
                    "🏆 CHIẾN THẮNG PVP LAN!".to_string()
                },
                color: "#facc15".to_string(),
            });
        } else {
            g.state.status_message = "💀 THẤT BẠI! Tự động quay về PvE...".to_string();
            g.pending_events.push(CombatEvent::QuestBanner {
                x: lx,
                label: "💀 THẤT BẠI!".to_string(),
                color: "#f43f5e".to_string(),
            });
        }
    }

    pub fn set_ready(&self, ready: bool, playfield_width: f32) -> Result<LanPvpState, String> {
        let mut g = self.inner.lock().map_err(|_| "LAN lock poisoned")?;
        if g.state.phase != LanPvpPhase::Connected && g.state.phase != LanPvpPhase::Finished {
            return Err("Cần kết nối đủ 2 người chơi trước khi bấm Sẵn sàng".to_string());
        }
        g.state.phase = LanPvpPhase::Connected;
        g.state.local_ready = ready;
        if let Some(ref mut lf) = g.state.local_fighter {
            lf.ready = ready;
        }
        if let Some(ref tx) = g.tx_out {
            let _ = tx.send(LanWireMessage::Ready { ready });
        }
        if g.state.is_host && g.state.local_ready && g.state.peer_ready {
            let seed: u64 = rand::thread_rng().gen();
            if let Some(ref tx) = g.tx_out {
                let _ = tx.send(LanWireMessage::MatchStart { seed });
            }
            Self::begin_match_locked(&mut g, playfield_width);
        }
        Ok(g.state.clone())
    }

    pub fn leave_room(&self) -> LanPvpState {
        if let Ok(mut g) = self.inner.lock() {
            Self::broadcast_all(&g, &LanWireMessage::Leave, None);
            Self::abort_tasks(&mut g);
            g.state.phase = LanPvpPhase::Idle;
            g.state.mode = LanRoomMode::Pvp;
            g.state.is_host = false;
            g.state.is_ghost_match = false;
            g.state.local_ready = false;
            g.state.peer_ready = false;
            g.state.local_fighter = None;
            g.state.opponent = None;
            g.state.coop_peers.clear();
            g.state.trade = LanTradeState::default();
            g.state.winner_is_local = None;
            g.state.match_elapsed_ms = 0;
            g.state.return_countdown_ms = 0;
            g.state.status_message = "Đã rời phòng LAN, quay về chế độ PvE.".to_string();
            g.state.clone()
        } else {
            LanPvpState::default()
        }
    }

    /// Simulates the local fighter (and Ghost AI opponent if in Ghost PvP) during 1v1 on the Taskbar.
    pub fn tick_duel(
        &self,
        dt_ms: u32,
        playfield_width: f32,
        active_skills: &[SkillDef],
        ultimate_skill: Option<&SkillDef>,
    ) {
        let Ok(mut g) = self.inner.lock() else {
            return;
        };

        if g.state.phase == LanPvpPhase::Finished {
            if g.state.return_countdown_ms > dt_ms {
                g.state.return_countdown_ms -= dt_ms;
            } else {
                g.state.return_countdown_ms = 0;
                if g.state.is_ghost_match {
                    g.state.phase = LanPvpPhase::Idle;
                    g.state.is_ghost_match = false;
                    g.state.opponent = None;
                    g.state.status_message = "Đã kết thúc Đấu Bóng Ma, quay về PvE.".to_string();
                } else if g.tx_out.is_some() {
                    g.state.phase = LanPvpPhase::Connected;
                    g.state.status_message =
                        "Đã quay lại PvE! Bấm Sẵn sàng để tái đấu LAN.".to_string();
                } else {
                    g.state.phase = LanPvpPhase::Idle;
                }
            }
            return;
        }

        if g.state.phase != LanPvpPhase::InMatch || g.state.mode != LanRoomMode::Pvp {
            return;
        }

        g.state.match_elapsed_ms = g.state.match_elapsed_ms.saturating_add(dt_ms);
        g.attack_cd_ms = g.attack_cd_ms.saturating_sub(dt_ms);
        g.anim_ms = g.anim_ms.saturating_sub(dt_ms);
        g.skill_cd_ms = g.skill_cd_ms.saturating_sub(dt_ms);
        g.sync_accum_ms = g.sync_accum_ms.saturating_add(dt_ms);

        let (Some(local_prof), Some(remote_prof)) = (g.local_profile.clone(), g.remote_profile.clone())
        else {
            return;
        };
        let opp_x = g.state.opponent.as_ref().map(|o| o.x).unwrap_or(playfield_width * 0.7);
        let opp_elem = remote_prof.element;

        let mut dealt_now = 0;
        let mut crit_now = false;
        let mut vfx_now: Option<(String, String, bool)> = None;

        let inner = &mut *g;
        if let Some(ref mut lf) = inner.state.local_fighter {
            let dx = opp_x - lf.x;
            lf.facing = if dx >= 0.0 { Facing::Right } else { Facing::Left };
            let dist = dx.abs();
            let dt_sec = dt_ms as f32 / 1000.0;
            let max_x = (playfield_width - 56.0).max(200.0);

            if dist > local_prof.attack_range {
                lf.x = (lf.x + dx.signum() * 84.0 * local_prof.speed * dt_sec).clamp(56.0, max_x);
                lf.anim_state = HeroAnimState::Run;
            } else if inner.skill_cd_ms == 0
                && (!active_skills.is_empty() || (lf.rage >= 100.0 && ultimate_skill.is_some()))
            {
                let mut rng = rand::thread_rng();
                let (chosen_skill, is_ult) = if lf.rage >= 100.0 && ultimate_skill.is_some() {
                    lf.rage = 0.0;
                    (ultimate_skill.unwrap(), true)
                } else {
                    let idx = rng.gen_range(0..active_skills.len());
                    (&active_skills[idx], false)
                };
                let opp_hp_ratio = inner
                    .state
                    .opponent
                    .as_ref()
                    .map(|o| (o.hp.max(0) as f32) / (o.max_hp.max(1) as f32))
                    .unwrap_or(1.0);
                crit_now = chosen_skill.guaranteed_crit || rng.gen::<f32>() < local_prof.crit_rate;
                dealt_now = compute_pvp_damage_v6(
                    &local_prof,
                    remote_prof.def,
                    opp_elem,
                    remote_prof.pvp_crit_resist,
                    opp_hp_ratio,
                    chosen_skill.damage_mult.max(0.8),
                    chosen_skill.element,
                    crit_now,
                );
                lf.rage = (lf.rage + if is_ult { 0.0 } else { 18.0 }).min(100.0);
                lf.anim_state = HeroAnimState::Attack;
                inner.anim_ms = 320;
                inner.skill_cd_ms = 2300;
                inner.attack_cd_ms = 700;
                vfx_now = Some((
                    chosen_skill.vfx_type.clone(),
                    chosen_skill.name.clone(),
                    is_ult,
                ));
            } else if inner.attack_cd_ms == 0 {
                let opp_hp_ratio = inner
                    .state
                    .opponent
                    .as_ref()
                    .map(|o| (o.hp.max(0) as f32) / (o.max_hp.max(1) as f32))
                    .unwrap_or(1.0);
                let mut rng = rand::thread_rng();
                crit_now = rng.gen::<f32>() < local_prof.crit_rate;
                dealt_now = compute_pvp_damage_v6(
                    &local_prof,
                    remote_prof.def,
                    opp_elem,
                    remote_prof.pvp_crit_resist,
                    opp_hp_ratio,
                    1.0,
                    local_prof.element,
                    crit_now,
                );
                lf.rage = (lf.rage + 10.0).min(100.0);
                lf.anim_state = HeroAnimState::Attack;
                inner.anim_ms = 280;
                inner.attack_cd_ms = (800.0 / local_prof.speed).round().clamp(360.0, 1200.0) as u32;
            } else if inner.anim_ms == 0 {
                lf.anim_state = HeroAnimState::Idle;
            }
        }

        if dealt_now > 0 {
            let local_x = g.state.local_fighter.as_ref().map(|f| f.x).unwrap_or(280.0);
            let is_ghost = g.state.is_ghost_match;
            g.pending_damage_to_send += dealt_now;
            g.pending_crit_to_send |= crit_now;
            let mut ghost_dead = false;
            if let Some(ref mut opp) = g.state.opponent {
                opp.hp = (opp.hp - dealt_now).max(0);
                if is_ghost && opp.hp == 0 {
                    ghost_dead = true;
                }
            }
            g.pending_events.push(CombatEvent::Damage {
                target_uid: None,
                x: opp_x,
                amount: dealt_now,
                is_crit: crit_now,
                is_player_hit: false,
                from_click: false,
            });
            if let Some((ref vfx, ref label, is_ult)) = vfx_now {
                g.pending_vfx_to_send = vfx_now.clone();
                g.pending_events.push(CombatEvent::SkillCast {
                    skill_id: "pvp_local".to_string(),
                    vfx_type: vfx.clone(),
                    caster_x: local_x,
                    target_x: opp_x,
                    is_ultimate: is_ult,
                    label: label.clone(),
                });
            }
            if ghost_dead {
                Self::finish_match_locked(&mut g, true);
                return;
            }
        }

        // V7.0 Offline Ghost AI Simulation (mirrors opponent movement, skills & ultimates)
        if g.state.is_ghost_match {
            let inner = &mut *g;
            inner.ghost_attack_cd_ms = inner.ghost_attack_cd_ms.saturating_sub(dt_ms);
            inner.ghost_anim_ms = inner.ghost_anim_ms.saturating_sub(dt_ms);
            inner.ghost_skill_cd_ms = inner.ghost_skill_cd_ms.saturating_sub(dt_ms);

            let local_x = inner.state.local_fighter.as_ref().map(|f| f.x).unwrap_or(280.0);
            let local_hp_ratio = inner
                .state
                .local_fighter
                .as_ref()
                .map(|f| (f.hp.max(0) as f32) / (f.max_hp.max(1) as f32))
                .unwrap_or(1.0);
            let max_x = (playfield_width - 56.0).max(200.0);
            let dt_sec = dt_ms as f32 / 1000.0;

            let mut ghost_dmg = 0;
            let mut ghost_crit = false;
            let mut ghost_vfx: Option<(String, String, bool)> = None;
            let mut ghost_x_now = opp_x;

            if let Some(ref mut opp) = inner.state.opponent {
                let dx = local_x - opp.x;
                opp.facing = if dx >= 0.0 { Facing::Right } else { Facing::Left };
                let dist = dx.abs();
                if dist > remote_prof.attack_range {
                    opp.x = (opp.x + dx.signum() * 82.0 * remote_prof.speed * dt_sec)
                        .clamp(56.0, max_x);
                    opp.anim_state = HeroAnimState::Run;
                } else if inner.ghost_skill_cd_ms == 0 {
                    let mut rng = rand::thread_rng();
                    let is_ult = opp.rage >= 100.0;
                    if is_ult {
                        opp.rage = 0.0;
                    } else {
                        opp.rage = (opp.rage + 18.0).min(100.0);
                    }
                    let mult = if is_ult { 2.1 } else { 1.35 };
                    ghost_crit = rng.gen::<f32>() < remote_prof.crit_rate;
                    ghost_dmg = compute_pvp_damage_v6(
                        &remote_prof,
                        local_prof.def,
                        local_prof.element,
                        local_prof.pvp_crit_resist,
                        local_hp_ratio,
                        mult,
                        remote_prof.element,
                        ghost_crit,
                    );
                    opp.anim_state = HeroAnimState::Attack;
                    inner.ghost_anim_ms = 320;
                    inner.ghost_skill_cd_ms = 2500;
                    inner.ghost_attack_cd_ms = 750;
                    let vfx = match remote_prof.class_id.as_str() {
                        "archer" => if is_ult { "arrow_rain" } else { "arrow" },
                        "mage" => if is_ult { "meteor" } else { "fireball" },
                        "assassin" => if is_ult { "shadow_dance" } else { "shadow_step" },
                        "summoner" => if is_ult { "golem_ritual" } else { "lightning" },
                        _ => if is_ult { "holy_blade" } else { "slash" },
                    };
                    ghost_vfx = Some((
                        vfx.to_string(),
                        if is_ult {
                            "👻 Tuyệt Kỹ Bóng Ma".to_string()
                        } else {
                            "👻 Chiêu Bóng Ma".to_string()
                        },
                        is_ult,
                    ));
                } else if inner.ghost_attack_cd_ms == 0 {
                    let mut rng = rand::thread_rng();
                    ghost_crit = rng.gen::<f32>() < remote_prof.crit_rate;
                    ghost_dmg = compute_pvp_damage_v6(
                        &remote_prof,
                        local_prof.def,
                        local_prof.element,
                        local_prof.pvp_crit_resist,
                        local_hp_ratio,
                        1.0,
                        remote_prof.element,
                        ghost_crit,
                    );
                    opp.rage = (opp.rage + 10.0).min(100.0);
                    opp.anim_state = HeroAnimState::Attack;
                    inner.ghost_anim_ms = 280;
                    inner.ghost_attack_cd_ms =
                        (820.0 / remote_prof.speed).round().clamp(380.0, 1200.0) as u32;
                } else if inner.ghost_anim_ms == 0 {
                    opp.anim_state = HeroAnimState::Idle;
                }
                ghost_x_now = opp.x;
            }

            if ghost_dmg > 0 {
                let mut local_dead = false;
                if let Some(ref mut lf) = g.state.local_fighter {
                    lf.hp = (lf.hp - ghost_dmg).max(0);
                    if lf.hp == 0 {
                        local_dead = true;
                    }
                }
                g.pending_events.push(CombatEvent::Damage {
                    target_uid: None,
                    x: local_x,
                    amount: ghost_dmg,
                    is_crit: ghost_crit,
                    is_player_hit: true,
                    from_click: false,
                });
                if let Some((vfx, label, is_ult)) = ghost_vfx {
                    g.pending_events.push(CombatEvent::SkillCast {
                        skill_id: "ghost_skill".to_string(),
                        vfx_type: vfx,
                        caster_x: ghost_x_now,
                        target_x: local_x,
                        is_ultimate: is_ult,
                        label,
                    });
                }
                if local_dead {
                    Self::finish_match_locked(&mut g, false);
                }
            }
            return;
        }

        // Send 20Hz StateSync over TCP (every 50ms)
        if g.sync_accum_ms >= PVP_SYNC_INTERVAL_MS {
            g.sync_accum_ms = 0;
            if let (Some(tx), Some(lf)) = (g.tx_out.clone(), g.state.local_fighter.clone()) {
                let dmg = g.pending_damage_to_send;
                let crit = g.pending_crit_to_send;
                let vfx_pack = g.pending_vfx_to_send.take();
                g.pending_damage_to_send = 0;
                g.pending_crit_to_send = false;
                let (skill_vfx, skill_label, is_ultimate) = match vfx_pack {
                    Some((v, l, u)) => (Some(v), Some(l), u),
                    None => (None, None, false),
                };
                let _ = tx.send(LanWireMessage::StateSync {
                    x: lf.x,
                    facing: lf.facing,
                    anim_state: lf.anim_state,
                    hp: lf.hp,
                    max_hp: lf.max_hp,
                    rage: lf.rage,
                    damage_dealt: dmg,
                    is_crit: crit,
                    skill_vfx,
                    skill_label,
                    is_ultimate,
                });
            }
        }
    }
}
