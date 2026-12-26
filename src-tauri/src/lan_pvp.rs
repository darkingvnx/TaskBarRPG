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
    CombatEvent, DerivedStats, Element, Facing, HeroAnimState, ItemRarity, LanPvpPhase,
    LanPvpState, LanRoomInfo, MythicPassive, PvpFighterSnapshot, SkillDef, WeaponType,
};

pub const DEFAULT_LAN_TCP_PORT: u16 = 24680;
pub const LAN_DISCOVERY_UDP_PORT: u16 = 24681;

/// PvP Balance Scaling: prevents 1-shots and makes 1v1 Taskbar duels tactical & exciting.
pub const PVP_HP_MULTIPLIER: f32 = 2.5;
pub const PVP_DAMAGE_MULTIPLIER: f32 = 0.35;
pub const PVP_SYNC_INTERVAL_MS: u32 = 50; // 20 ticks/sec over TCP
pub const PVP_RETURN_DELAY_MS: u32 = 4500;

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
            element: self.element,
            ready,
        }
    }
}

/// Newline-delimited JSON wire protocol for TCP 1v1 LAN PvP.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "msg", rename_all = "snake_case")]
pub enum LanWireMessage {
    Hello {
        profile: FighterProfile,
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

struct LanInner {
    state: LanPvpState,
    local_profile: Option<FighterProfile>,
    remote_profile: Option<FighterProfile>,
    tx_out: Option<mpsc::UnboundedSender<LanWireMessage>>,
    discovered: HashMap<String, (LanRoomInfo, Instant)>,
    pending_events: Vec<CombatEvent>,
    /// Set once when a match ends so `main.rs` can record win/loss + grant rewards once.
    pending_match_reward: Option<bool>,
    // Local duel timers
    attack_cd_ms: u32,
    anim_ms: u32,
    skill_cd_ms: u32,
    sync_accum_ms: u32,
    pending_damage_to_send: i32,
    pending_crit_to_send: bool,
    pending_vfx_to_send: Option<(String, String, bool)>,
    tasks: Vec<JoinHandle<()>>,
}

impl Default for LanInner {
    fn default() -> Self {
        Self {
            state: LanPvpState {
                phase: LanPvpPhase::Idle,
                is_host: false,
                local_ip: detect_local_lan_ip(),
                port: DEFAULT_LAN_TCP_PORT,
                local_ready: false,
                peer_ready: false,
                local_fighter: None,
                opponent: None,
                discovered_rooms: Vec::new(),
                winner_is_local: None,
                status_message: "Chưa kết nối phòng LAN.".to_string(),
                match_elapsed_ms: 0,
                return_countdown_ms: 0,
            },
            local_profile: None,
            remote_profile: None,
            tx_out: None,
            discovered: HashMap::new(),
            pending_events: Vec::new(),
            pending_match_reward: None,
            attack_cd_ms: 0,
            anim_ms: 0,
            skill_cd_ms: 1400,
            sync_accum_ms: 0,
            pending_damage_to_send: 0,
            pending_crit_to_send: false,
            pending_vfx_to_send: None,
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
            .map(|g| matches!(g.state.phase, LanPvpPhase::InMatch | LanPvpPhase::Finished))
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

    fn abort_tasks(inner: &mut LanInner) {
        for handle in inner.tasks.drain(..) {
            handle.abort();
        }
        inner.tx_out = None;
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
                                // Ignore our own host beacon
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
            g.state.is_host = true;
            g.state.local_ip = local_ip.clone();
            g.state.port = listen_port;
            g.state.local_ready = false;
            g.state.peer_ready = false;
            g.state.local_fighter = Some(profile.to_snapshot(260.0, Facing::Right, false));
            g.state.opponent = None;
            g.state.winner_is_local = None;
            g.state.match_elapsed_ms = 0;
            g.state.return_countdown_ms = 0;
            g.state.status_message =
                format!("Đang mở phòng tại {local_ip}:{listen_port} — Chờ đối thủ...");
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
            let payload = serde_json::to_vec(&RoomBeacon {
                room_name: format!("Phòng của {}", beacon_profile.name),
                host_name: beacon_profile.name.clone(),
                class_id: beacon_profile.class_id.clone(),
                level: beacon_profile.level,
                ip: beacon_ip,
                port: listen_port,
            })
            .unwrap_or_default();
            let target: SocketAddr = ([255, 255, 255, 255], LAN_DISCOVERY_UDP_PORT).into();
            loop {
                let keep_broadcasting = beacon_inner
                    .lock()
                    .map(|g| g.state.phase == LanPvpPhase::Hosting)
                    .unwrap_or(false);
                if !keep_broadcasting {
                    break;
                }
                let _ = sock.send_to(&payload, target).await;
                tokio::time::sleep(Duration::from_millis(1200)).await;
            }
        });

        // Spawn TCP Accept task
        let accept_inner = Arc::clone(&self.inner);
        let accept_handle = tokio::spawn(async move {
            if let Ok((stream, peer_addr)) = listener.accept().await {
                Self::attach_stream(accept_inner, stream, peer_addr.to_string());
            }
        });

        if let Ok(mut g) = self.inner.lock() {
            g.tasks.push(beacon_handle);
            g.tasks.push(accept_handle);
        }

        Ok(self.snapshot_state())
    }

    /// Join a remote LAN Host at `addr` (e.g. `"192.168.1.5:24680"` or `"192.168.1.5"`).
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
            g.state.is_host = false;
            g.state.local_ready = false;
            g.state.peer_ready = false;
            g.state.local_fighter = Some(profile.to_snapshot(760.0, Facing::Left, false));
            g.state.opponent = None;
            g.state.winner_is_local = None;
            g.state.match_elapsed_ms = 0;
            g.state.return_countdown_ms = 0;
            g.state.status_message = format!("Đã kết nối tới {target}! Bấm Sẵn sàng để đấu.");
        }

        Self::attach_stream(Arc::clone(&self.inner), stream, target);
        Ok(self.snapshot_state())
    }

    fn attach_stream(inner_arc: Arc<Mutex<LanInner>>, stream: TcpStream, peer_label: String) {
        let _ = stream.set_nodelay(true);
        let (read_half, mut write_half) = stream.into_split();
        let (tx, mut rx) = mpsc::unbounded_channel::<LanWireMessage>();

        let local_hello = if let Ok(mut g) = inner_arc.lock() {
            g.tx_out = Some(tx.clone());
            if g.state.phase == LanPvpPhase::Hosting {
                g.state.phase = LanPvpPhase::Connected;
                g.state.status_message =
                    format!("Đối thủ ({peer_label}) đã vào phòng! Bấm Sẵn sàng.");
            }
            g.local_profile.clone()
        } else {
            None
        };

        if let Some(prof) = local_hello {
            let _ = tx.send(LanWireMessage::Hello { profile: prof });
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
                            if g.state.phase != LanPvpPhase::Idle {
                                g.state.phase = LanPvpPhase::Idle;
                                g.state.opponent = None;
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
                            Self::handle_incoming(&read_inner, msg);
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

    fn handle_incoming(inner_arc: &Arc<Mutex<LanInner>>, msg: LanWireMessage) {
        let Ok(mut g) = inner_arc.lock() else {
            return;
        };
        match msg {
            LanWireMessage::Hello { profile } => {
                let opp_x = if g.state.is_host { 760.0 } else { 260.0 };
                let opp_face = if g.state.is_host {
                    Facing::Left
                } else {
                    Facing::Right
                };
                g.state.opponent = Some(profile.to_snapshot(opp_x, opp_face, g.state.peer_ready));
                g.state.status_message =
                    format!("Đã kết nối với {} (Lv.{})! Bấm Sẵn sàng.", profile.name, profile.level);
                g.remote_profile = Some(profile);
            }
            LanWireMessage::Ready { ready } => {
                g.state.peer_ready = ready;
                if let Some(ref mut opp) = g.state.opponent {
                    opp.ready = ready;
                }
                if g.state.is_host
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
                    // Mythic PvpThorns: reflect 30% incoming PvP damage right back at the opponent!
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
                g.state.phase = LanPvpPhase::Idle;
                g.state.opponent = None;
                g.state.local_ready = false;
                g.state.peer_ready = false;
                g.state.status_message = "Đối thủ đã rời phòng LAN.".to_string();
                Self::abort_tasks(&mut g);
            }
        }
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
        g.state.status_message = "⚔ TRẬN ĐẤU 1v1 LAN ĐANG DIỄN RA!".to_string();
        g.attack_cd_ms = 400;
        g.skill_cd_ms = 1400;
        g.sync_accum_ms = 0;
        g.pending_damage_to_send = 0;
        g.pending_vfx_to_send = None;
        g.pending_events.push(CombatEvent::QuestBanner {
            x: w * 0.5,
            label: "⚔ PVP LAN 1v1 BẮT ĐẦU! (2.5x HP • 35% DMG)".to_string(),
            color: "#f43f5e".to_string(),
        });
    }

    fn finish_match_locked(g: &mut LanInner, local_won: bool) {
        g.state.phase = LanPvpPhase::Finished;
        g.state.winner_is_local = Some(local_won);
        g.state.local_ready = false;
        g.state.peer_ready = false;
        g.state.return_countdown_ms = PVP_RETURN_DELAY_MS;
        g.pending_match_reward = Some(local_won);
        let lx = g.state.local_fighter.as_ref().map(|f| f.x).unwrap_or(320.0);
        if local_won {
            g.state.status_message = "🏆 CHIẾN THẮNG! (+Vàng & +1 Chìa Khóa Hầm Ngục)".to_string();
            g.pending_events.push(CombatEvent::QuestBanner {
                x: lx,
                label: "🏆 CHIẾN THẮNG PVP LAN!".to_string(),
                color: "#facc15".to_string(),
            });
        } else {
            g.state.status_message = "💀 THẤT BẠI! Tự động quay về PvE...".to_string();
            g.pending_events.push(CombatEvent::QuestBanner {
                x: lx,
                label: "💀 THẤT BẠI PVP LAN!".to_string(),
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
            if let Some(ref tx) = g.tx_out {
                let _ = tx.send(LanWireMessage::Leave);
            }
            Self::abort_tasks(&mut g);
            g.state.phase = LanPvpPhase::Idle;
            g.state.is_host = false;
            g.state.local_ready = false;
            g.state.peer_ready = false;
            g.state.local_fighter = None;
            g.state.opponent = None;
            g.state.winner_is_local = None;
            g.state.match_elapsed_ms = 0;
            g.state.return_countdown_ms = 0;
            g.state.status_message = "Đã rời phòng LAN, quay về chế độ PvE.".to_string();
            g.state.clone()
        } else {
            LanPvpState::default()
        }
    }

    /// Simulates the local fighter during a 1v1 LAN PvP match on the Taskbar and syncs at 20Hz.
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
                // Automatically transition back to Connected lobby (or Idle if peer left) so PvE resumes!
                if g.tx_out.is_some() {
                    g.state.phase = LanPvpPhase::Connected;
                    g.state.status_message =
                        "Đã quay lại PvE! Bấm Sẵn sàng để tái đấu LAN.".to_string();
                } else {
                    g.state.phase = LanPvpPhase::Idle;
                }
            }
            return;
        }

        if g.state.phase != LanPvpPhase::InMatch {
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
                // Cast Ultimate at 100 Rage, otherwise rotate through equipped active skills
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
            g.pending_damage_to_send += dealt_now;
            g.pending_crit_to_send |= crit_now;
            if let Some(ref mut opp) = g.state.opponent {
                opp.hp = (opp.hp - dealt_now).max(0);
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
