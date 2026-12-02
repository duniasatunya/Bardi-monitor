// Performa PC (seperti tab "Performa" di Task Manager Windows): CPU, memori, disk, jaringan (Ethernet), GPU.
// Pengumpulan data HANYA berjalan selama ada yang membuka halaman /performa (berhenti sendiri 30 detik setelah halaman ditutup),
// jadi tidak menambah beban PC saat tidak dilihat.
// Windows: CPU/memori dari Node, sisanya dari satu proses PowerShell kecil (CIM) + nvidia-smi bila ada.
// Linux/Mac (hanya untuk uji): CPU/memori, dan di Linux juga disk + jaringan dari /proc.
'use strict';
const os = require('os');
const fs = require('fs');
const path = require('path');
const { spawn, execFile } = require('child_process');

const HIST = 60;          // 60 titik x 1 detik = 60 detik, sama seperti Task Manager
const IDLE_MS = 30000;
const IS_WIN = process.platform === 'win32';

const PS_SCRIPT = `
param([int]$ParentPid = 0)
$ErrorActionPreference = 'SilentlyContinue'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
function N($v) { if ($v -eq $null) { return 0 }; try { return [double]$v } catch { return 0 } }
function Emit($o) { [Console]::Out.WriteLine((ConvertTo-Json $o -Compress -Depth 6)); [Console]::Out.Flush() }

$st = @{ t = 'static' }
try { $c = Get-CimInstance Win32_Processor | Select-Object -First 1; $st.cpuName = ([string]$c.Name).Trim(); $st.cores = N $c.NumberOfCores; $st.threads = N $c.NumberOfLogicalProcessors; $st.baseMhz = N $c.MaxClockSpeed; $st.socket = [string]$c.SocketDesignation; $st.l2 = N $c.L2CacheSize; $st.l3 = N $c.L3CacheSize } catch {}
try { $pm = @(Get-CimInstance Win32_PhysicalMemory); $st.memUsedSlots = $pm.Count; $st.memSpeed = N ($pm | Select-Object -First 1).ConfiguredClockSpeed; if ($st.memSpeed -eq 0) { $st.memSpeed = N ($pm | Select-Object -First 1).Speed }; $st.memType = N ($pm | Select-Object -First 1).SMBIOSMemoryType; $st.memForm = N ($pm | Select-Object -First 1).FormFactor } catch {}
try { $st.memSlots = N (Get-CimInstance Win32_PhysicalMemoryArray | Select-Object -First 1).MemoryDevices } catch {}
try { $st.gpuNames = @(Get-CimInstance Win32_VideoController | ForEach-Object { [string]$_.Name }) } catch {}
try { $st.disks = @(Get-CimInstance Win32_DiskDrive | ForEach-Object { @{ index = [int]$_.Index; model = [string]$_.Model; size = N $_.Size; media = [string]$_.MediaType } }) } catch {}
try { $st.os = [string](Get-CimInstance Win32_OperatingSystem).Caption } catch {}
Emit $st

$nicInfo = @(); $tick = 0
while ($true) {
  if ($ParentPid -gt 0 -and -not (Get-Process -Id $ParentPid -ErrorAction SilentlyContinue)) { break }
  $o = @{ t = 'tick' }
  $errs = @()
  try { $p = Get-CimInstance Win32_PerfFormattedData_Counters_ProcessorInformation -Filter "Name='_Total'"; if ($p) { $o.mhz = N $p.ProcessorFrequency; $o.perf = N $p.PercentProcessorPerformance } } catch { $errs += 'cpu' }
  try { $s = Get-CimInstance Win32_PerfFormattedData_PerfOS_System; if ($s) { $o.procs = N $s.Processes; $o.threads = N $s.Threads } } catch { $errs += 'sistem' }
  try { $m = Get-CimInstance Win32_PerfFormattedData_PerfOS_Memory; if ($m) { $o.commit = N $m.CommittedBytes; $o.commitLimit = N $m.CommitLimit; $o.cached = (N $m.ModifiedPageListBytes) + (N $m.StandbyCacheCoreBytes) + (N $m.StandbyCacheNormalPriorityBytes) + (N $m.StandbyCacheReserveBytes); $o.paged = N $m.PoolPagedBytes; $o.nonpaged = N $m.PoolNonpagedBytes } } catch { $errs += 'memori' }
  try { $o.disks = @(Get-CimInstance Win32_PerfFormattedData_PerfDisk_PhysicalDisk | Where-Object { $_.Name -ne '_Total' } | ForEach-Object { @{ name = [string]$_.Name; idle = N $_.PercentIdleTime; read = N $_.DiskReadBytesPersec; write = N $_.DiskWriteBytesPersec; q = N $_.CurrentDiskQueueLength; iops = N $_.DiskTransfersPersec } }) } catch { $errs += 'disk' }
  if ($tick % 5 -eq 0) {
    try { $o.vols = @(Get-CimInstance Win32_LogicalDisk -Filter "DriveType=3" | ForEach-Object { @{ id = [string]$_.DeviceID; label = [string]$_.VolumeName; size = N $_.Size; free = N $_.FreeSpace } }) } catch { $errs += 'volume' }
    try { $nicInfo = @(Get-NetAdapter -Physical | ForEach-Object { @{ name = [string]$_.Name; desc = [string]$_.InterfaceDescription; up = ([string]$_.Status -eq 'Up'); speed = N $_.Speed } }) } catch { $errs += 'adaptor' }
  }
  try {
    $stats = @{}
    Get-NetAdapterStatistics | ForEach-Object { $stats[[string]$_.Name] = @{ rx = N $_.ReceivedBytes; tx = N $_.SentBytes } }
    $o.nics = @($nicInfo | ForEach-Object { $a = $_; $x = $stats[[string]$a.Name]; @{ name = $a.name; desc = $a.desc; up = $a.up; speed = $a.speed; rx = N $x.rx; tx = N $x.tx } })
  } catch { $errs += 'jaringan' }
  try {
    $eng = @{}
    Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUEngine | ForEach-Object { if ($_.Name -match 'engtype_(\\w+)$') { $k = $matches[1]; $eng[$k] = (N $eng[$k]) + (N $_.UtilizationPercentage) } }
    $o.gpuEng = $eng
    $ded = 0; $sh = 0
    Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUAdapterMemory | ForEach-Object { $ded += N $_.DedicatedUsage; $sh += N $_.SharedUsage }
    $o.gpuDed = $ded; $o.gpuShared = $sh
  } catch { $errs += 'gpu' }
  try { $o.ffmpeg = @(Get-Process -Name ffmpeg).Count } catch {}
  $o.errs = $errs
  Emit $o
  $tick++
  Start-Sleep -Milliseconds 700
}
`;

const num = (v) => { const n = Number(v); return isFinite(n) ? n : 0; };
const arr = (v) => (Array.isArray(v) ? v : (v && typeof v === 'object' ? [v] : []));

function createSysStats({ log, tmpDir } = {}) {
  const say = (lvl, m) => { try { if (log) log(lvl, m); } catch (_) {} };
  const S = {
    running: false, idleTimer: null, tickTimer: null, ps: null, psBuf: '', psErr: '', psStarts: 0, psLastLine: 0, psStatic: null, psTick: null, psWarn: '',
    cpuPrev: null, cpuPct: 0, coreNow: [], hist: new Map(), snap: null, started: 0,
    nicPrev: new Map(), nicRate: new Map(), diskPrev: null, linDisk: [], linNic: [], nv: null, nvBusy: false, nvMode: 0, nvPath: undefined,
  };

  const push = (key, v) => {
    let a = S.hist.get(key);
    if (!a) { a = new Array(HIST).fill(null); S.hist.set(key, a); }
    a.push(v); a.shift();
    return a;
  };
  const histOf = (key) => (S.hist.get(key) || new Array(HIST).fill(null)).slice();

  // ---------- Windows: proses PowerShell ----------
  function psStart() {
    if (!IS_WIN || S.ps) return;
    const dir = path.join(tmpDir || os.tmpdir(), 'bardi-sys');
    const file = path.join(dir, 'performa.ps1');
    try { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(file, '\ufeff' + PS_SCRIPT, 'utf8'); } catch (e) { S.psWarn = 'Tidak bisa menulis skrip pembaca performa: ' + e.message; say('WARN', 'Performa PC: ' + S.psWarn); return; }
    S.psStarts++;
    let p;
    try { p = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', file, '-ParentPid', String(process.pid)], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }); }
    catch (e) { S.psWarn = 'PowerShell tidak bisa dijalankan: ' + e.message; say('WARN', 'Performa PC: ' + S.psWarn); return; }
    S.ps = p; S.psBuf = ''; S.psErr = '';
    p.stdout.setEncoding('utf8');
    p.stdout.on('data', (d) => {
      S.psBuf += d;
      let i;
      while ((i = S.psBuf.indexOf('\n')) >= 0) {
        const line = S.psBuf.slice(0, i).trim(); S.psBuf = S.psBuf.slice(i + 1);
        if (!line) continue;
        try { psLine(JSON.parse(line)); } catch (_) { /* baris bukan JSON: abaikan */ }
      }
      if (S.psBuf.length > 200000) S.psBuf = '';
    });
    p.stderr.on('data', (d) => { S.psErr = (S.psErr + d).slice(-400); });
    p.on('error', (e) => { S.psWarn = 'PowerShell galat: ' + e.message; say('WARN', 'Performa PC: ' + S.psWarn); S.ps = null; });
    p.on('exit', (code) => {
      S.ps = null;
      if (S.running) {
        say('WARN', `Performa PC: pembaca PowerShell berhenti (kode ${code}) ${S.psErr.trim().slice(0, 200)}`);
        if (S.psStarts < 6) setTimeout(() => { if (S.running) psStart(); }, 3000 * S.psStarts).unref();
        else S.psWarn = 'Pembaca PowerShell berulang kali berhenti: ' + S.psErr.trim().slice(0, 160);
      }
    });
  }
  function psStop() { const p = S.ps; S.ps = null; if (p) { try { p.kill(); } catch (_) {} } }

  function psLine(o) {
    if (o.t === 'static') { S.psStatic = o; return; }
    if (o.t !== 'tick') return;
    const now = Date.now(); const dt = S.psLastLine ? Math.max(0.2, (now - S.psLastLine) / 1000) : 1; S.psLastLine = now;
    S.psTick = o; S.psWarn = '';
    if (o.vols) S.vols = arr(o.vols);
    for (const n of arr(o.nics)) {
      const prev = S.nicPrev.get(n.name);
      if (prev && n.rx >= prev.rx && n.tx >= prev.tx) S.nicRate.set(n.name, { rx: (n.rx - prev.rx) / dt, tx: (n.tx - prev.tx) / dt });
      else if (!S.nicRate.has(n.name)) S.nicRate.set(n.name, { rx: 0, tx: 0 });
      S.nicPrev.set(n.name, { rx: n.rx, tx: n.tx });
    }
  }

  // ---------- Linux (uji) ----------
  function linuxExtra() {
    const now = Date.now();
    try {
      const L = fs.readFileSync('/proc/net/dev', 'utf8').split('\n').slice(2);
      const nics = [];
      for (const l of L) {
        const m = /^\s*([^:\s]+):\s*(\d+)(?:\s+\d+){7}\s+(\d+)/.exec(l);
        if (!m || m[1] === 'lo') continue;
        const name = m[1]; const rx = Number(m[2]); const tx = Number(m[3]);
        const prev = S.nicPrev.get(name); const dt = prev ? Math.max(0.2, (now - prev.t) / 1000) : 1;
        if (prev && rx >= prev.rx) S.nicRate.set(name, { rx: (rx - prev.rx) / dt, tx: (tx - prev.tx) / dt }); else if (!S.nicRate.has(name)) S.nicRate.set(name, { rx: 0, tx: 0 });
        S.nicPrev.set(name, { rx, tx, t: now });
        nics.push({ name, desc: name, up: true, speed: 0, rx, tx });
      }
      S.linNic = nics;
    } catch (_) {}
    try {
      const L = fs.readFileSync('/proc/diskstats', 'utf8').split('\n');
      const out = [];
      for (const l of L) {
        const f = l.trim().split(/\s+/); if (f.length < 14) continue;
        const name = f[2]; if (!/^(sd[a-z]+|vd[a-z]+|xvd[a-z]+|nvme\d+n\d+|mmcblk\d+)$/.test(name)) continue;
        const rd = Number(f[5]) * 512, wr = Number(f[9]) * 512, ticks = Number(f[12]), io = Number(f[3]) + Number(f[7]);
        const prev = S.diskPrev && S.diskPrev.get(name);
        const dt = prev ? Math.max(0.2, (now - prev.t) / 1000) : 1;
        const d = { name, idle: 100, read: 0, write: 0, q: 0, iops: 0 };
        if (prev) { d.read = Math.max(0, (rd - prev.rd) / dt); d.write = Math.max(0, (wr - prev.wr) / dt); d.idle = Math.max(0, 100 - Math.min(100, (ticks - prev.ticks) / (dt * 10))); d.iops = Math.max(0, (io - prev.io) / dt); }
        out.push(d);
        if (!S.diskNext) S.diskNext = new Map();
        S.diskNext.set(name, { rd, wr, ticks, io, t: now });
      }
      S.diskPrev = S.diskNext || new Map(); S.diskNext = null;
      S.linDisk = out;
    } catch (_) {}
  }

  // ---------- nvidia-smi ----------
  function nvFind() {
    if (S.nvPath !== undefined) return S.nvPath;
    const c = [];
    if (IS_WIN) c.push('C:\\Windows\\System32\\nvidia-smi.exe', 'C:\\Program Files\\NVIDIA Corporation\\NVSMI\\nvidia-smi.exe');
    for (const p of c) { try { if (fs.existsSync(p)) { S.nvPath = p; return p; } } catch (_) {} }
    S.nvPath = 'nvidia-smi'; // lewat PATH
    return S.nvPath;
  }
  const NV_FULL = 'name,utilization.gpu,utilization.encoder,utilization.decoder,memory.used,memory.total,temperature.gpu,power.draw,power.limit,clocks.gr,clocks.mem,fan.speed';
  const NV_BASIC = 'name,utilization.gpu,memory.used,memory.total,temperature.gpu,power.draw';
  function nvPoll() {
    if (S.nvBusy || S.nvMode === 2) return;
    S.nvBusy = true;
    const fields = S.nvMode === 0 ? NV_FULL : NV_BASIC;
    execFile(nvFind(), ['--query-gpu=' + fields, '--format=csv,noheader,nounits'], { windowsHide: true, timeout: 4000 }, (err, out) => {
      S.nvBusy = false;
      if (err) { if (err.code === 'ENOENT') { S.nvMode = 2; S.nv = null; return; } if (S.nvMode === 0) { S.nvMode = 1; return; } S.nv = null; S.nvFails = (S.nvFails || 0) + 1; if (S.nvFails > 5) S.nvMode = 2; return; }
      S.nvFails = 0;
      const gpus = String(out).split('\n').map((l) => l.trim()).filter(Boolean).map((l) => l.split(',').map((x) => x.trim()));
      const val = (x) => { const n = Number(x); return isFinite(n) ? n : null; };
      S.nv = gpus.map((f) => (S.nvMode === 0
        ? { name: f[0], util: val(f[1]), enc: val(f[2]), dec: val(f[3]), memUsed: val(f[4]), memTotal: val(f[5]), temp: val(f[6]), power: val(f[7]), powerLimit: val(f[8]), clock: val(f[9]), memClock: val(f[10]), fan: val(f[11]) }
        : { name: f[0], util: val(f[1]), enc: null, dec: null, memUsed: val(f[2]), memTotal: val(f[3]), temp: val(f[4]), power: val(f[5]), powerLimit: null, clock: null, memClock: null, fan: null }));
    });
  }

  // ---------- tiap detik ----------
  function cpuSample() {
    const cs = os.cpus(); const cur = cs.map((c) => { const t = c.times; return { idle: t.idle, total: t.user + t.nice + t.sys + t.idle + t.irq }; });
    const prev = S.cpuPrev; S.cpuPrev = cur;
    if (!prev || prev.length !== cur.length) return;
    let bi = 0, bt = 0; const per = [];
    for (let i = 0; i < cur.length; i++) {
      const di = cur[i].idle - prev[i].idle, dt = cur[i].total - prev[i].total;
      per.push(dt > 0 ? Math.max(0, Math.min(100, 100 * (1 - di / dt))) : 0);
      bi += di; bt += dt;
    }
    S.cpuPct = bt > 0 ? Math.max(0, Math.min(100, 100 * (1 - bi / bt))) : 0;
    S.coreNow = per;
  }

  function nicIps() {
    const m = new Map(); const ni = os.networkInterfaces();
    for (const k of Object.keys(ni)) { const a = (ni[k] || []).find((x) => x.family === 'IPv4' || x.family === 4); if (a) m.set(k, { ip: a.address, mac: a.mac }); }
    return m;
  }

  function tick() {
    cpuSample();
    if (!IS_WIN) linuxExtra();
    nvPoll();
    const T = S.psTick || {}; const ST = S.psStatic || {};
    const cpus = os.cpus(); const nCore = cpus.length;
    const total = os.totalmem(), avail = os.freemem(), used = Math.max(0, total - avail);

    // CPU
    const cpuH = push('cpu', S.cpuPct);
    const coreH = []; for (let i = 0; i < nCore; i++) coreH.push(push('core' + i, S.coreNow[i] != null ? S.coreNow[i] : 0).slice());
    const baseMhz = ST.baseMhz || (cpus[0] && cpus[0].speed) || 0;
    const curMhz = T.mhz > 0 ? T.mhz : baseMhz;
    const cpu = {
      name: ST.cpuName || (cpus[0] && cpus[0].model ? String(cpus[0].model).replace(/\s+/g, ' ').trim() : 'CPU'),
      cores: ST.cores || 0, threads: ST.threads || nCore, baseMhz, mhz: curMhz, util: S.cpuPct, perCore: S.coreNow.slice(), coreHist: coreH,
      procs: T.procs || 0, threadsNow: T.threads || 0, ffmpeg: T.ffmpeg != null ? T.ffmpeg : null, socket: ST.socket || '', l2: ST.l2 || 0, l3: ST.l3 || 0, hist: cpuH.slice(),
    };

    // Memori
    const memH = push('mem', total ? (used / total) * 100 : 0);
    const mem = {
      total, used, avail, pct: total ? (used / total) * 100 : 0, commit: T.commit || 0, commitLimit: T.commitLimit || 0, cached: T.cached || 0, paged: T.paged || 0, nonpaged: T.nonpaged || 0,
      slots: ST.memSlots || 0, usedSlots: ST.memUsedSlots || 0, speed: ST.memSpeed || 0, type: ST.memType || 0, form: ST.memForm || 0, hist: memH.slice(),
    };

    // Disk
    const dRows = IS_WIN ? arr(T.disks) : S.linDisk;
    const vols = S.vols || [];
    const disks = dRows.map((d) => {
      const idx = parseInt(d.name, 10); const info = IS_WIN ? arr(ST.disks).find((x) => x.index === idx) : null;
      const letters = (String(d.name).match(/[A-Z]:/g) || []);
      const active = Math.max(0, Math.min(100, 100 - num(d.idle)));
      const key = 'd:' + d.name;
      return {
        name: String(d.name), model: info ? info.model : '', size: info ? info.size : 0, media: info ? info.media : '',
        vols: vols.filter((v) => letters.indexOf(v.id) >= 0).map((v) => ({ id: v.id, label: v.label, size: v.size, free: v.free })),
        active, read: num(d.read), write: num(d.write), q: num(d.q), iops: num(d.iops),
        hist: push(key + ':a', active).slice(), hr: push(key + ':r', num(d.read)).slice(), hw: push(key + ':w', num(d.write)).slice(),
      };
    });

    // Jaringan
    const ips = nicIps();
    let nRows = IS_WIN ? arr(T.nics).filter((n) => !/bluetooth/i.test(n.desc || n.name)) : S.linNic;
    if (nRows.some((n) => n.up)) nRows = nRows.filter((n) => n.up); // adaptor yang tidak tersambung disembunyikan kalau ada yang aktif
    const nics = nRows.map((n) => {
      const r = S.nicRate.get(n.name) || { rx: 0, tx: 0 }; const ip = ips.get(n.name);
      return {
        name: n.name, desc: n.desc || n.name, up: !!n.up, speed: num(n.speed), rx: r.rx, tx: r.tx, ip: ip ? ip.ip : '', mac: ip ? ip.mac : '',
        hr: push('n:' + n.name + ':r', r.rx).slice(), ht: push('n:' + n.name + ':t', r.tx).slice(),
      };
    });

    // GPU
    const eng = T.gpuEng && typeof T.gpuEng === 'object' ? T.gpuEng : {};
    const engCap = (k) => Math.max(0, Math.min(100, num(eng[k])));
    const winUtil = Math.max(engCap('3D'), engCap('Compute_0'), engCap('Compute'), engCap('Graphics_1'));
    let gpu;
    const nv = S.nv && S.nv[0];
    if (nv) {
      gpu = {
        present: true, src: 'nvidia-smi', name: nv.name, util: nv.util == null ? 0 : nv.util, enc: nv.enc, dec: nv.dec,
        memUsed: nv.memUsed != null ? nv.memUsed * 1048576 : 0, memTotal: nv.memTotal != null ? nv.memTotal * 1048576 : 0, shared: num(T.gpuShared),
        temp: nv.temp, power: nv.power, powerLimit: nv.powerLimit, clock: nv.clock, memClock: nv.memClock, fan: nv.fan, count: S.nv.length,
      };
    } else if (IS_WIN && T.gpuEng) {
      gpu = {
        present: true, src: 'windows', name: (arr(ST.gpuNames).filter(Boolean).join(' / ')) || 'GPU', util: winUtil, enc: engCap('VideoEncode'), dec: engCap('VideoDecode'),
        memUsed: num(T.gpuDed), memTotal: 0, shared: num(T.gpuShared), temp: null, power: null, powerLimit: null, clock: null, memClock: null, fan: null, count: 1,
      };
    } else gpu = { present: false, name: arr(ST.gpuNames).filter(Boolean).join(' / ') || '', util: 0 };
    if (gpu.present) {
      gpu.engines = { d3: engCap('3D'), copy: engCap('Copy'), dec: engCap('VideoDecode'), enc: engCap('VideoEncode'), proc: engCap('VideoProcessing') };
      gpu.hist = push('g:u', gpu.util).slice();
      gpu.histMem = push('g:m', gpu.memTotal ? (gpu.memUsed / gpu.memTotal) * 100 : 0).slice();
      gpu.histEnc = push('g:e', gpu.enc == null ? 0 : gpu.enc).slice();
      gpu.histDec = push('g:d', gpu.dec == null ? 0 : gpu.dec).slice();
    }

    const warn = [];
    if (S.psWarn) warn.push(S.psWarn);
    if (IS_WIN && T.errs && arr(T.errs).length) warn.push('Sebagian data Windows tidak terbaca: ' + arr(T.errs).join(', '));
    if (IS_WIN && !S.psTick && Date.now() - S.started > 8000) warn.push('Data dari Windows belum masuk (PowerShell masih memulai atau diblokir).');

    S.snap = {
      ok: true, win: IS_WIN, t: Date.now(), host: os.hostname(), os: ST.os || (os.type() + ' ' + os.release()), up: os.uptime(), hist: HIST,
      cpu, mem, disks, nics, gpu, warn,
    };
  }

  function start() {
    if (S.running) return;
    S.running = true; S.started = Date.now(); S.psStarts = 0;
    cpuSample();
    if (IS_WIN) psStart();
    S.tickTimer = setInterval(() => { try { tick(); } catch (e) { say('WARN', 'Performa PC: galat hitung: ' + e.message); } }, 1000);
    S.tickTimer.unref();
    setTimeout(() => { try { tick(); } catch (_) {} }, 400).unref();
    say('INFO', 'Performa PC: pengumpulan data dimulai (ada yang membuka halaman)');
  }
  function stop() {
    if (!S.running) return;
    S.running = false; clearInterval(S.tickTimer); S.tickTimer = null; psStop(); S.snap = null; S.psTick = null; S.psLastLine = 0; S.nicPrev.clear(); S.nicRate.clear(); S.hist.clear(); S.diskPrev = null; S.vols = null;
    say('INFO', 'Performa PC: pengumpulan data dihentikan (halaman sudah lama tidak dibuka)');
  }
  function touch() {
    if (!S.running) start();
    clearTimeout(S.idleTimer); S.idleTimer = setTimeout(stop, IDLE_MS); S.idleTimer.unref();
  }
  function snapshot() {
    touch();
    return S.snap || { ok: true, wait: true, win: IS_WIN, t: Date.now(), hist: HIST };
  }
  process.on('exit', () => { try { psStop(); } catch (_) {} });
  return { snapshot, touch, stop, _tick: tick, _state: S };
}

module.exports = { createSysStats, PS_SCRIPT };
