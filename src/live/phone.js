// An Android phone in a container. Each session gets a new one, so the app meets
// a stranger every time. A second container reads the app's web traffic.

import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { connect } from 'node:net';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { buildRequest } from '../capture.js';
import { UserError } from '../netguard.js';
import { redactText } from '../redact.js';
import { FRAME } from './web.js';
import * as scrcpy from './scrcpy.js';

const PHONE = 'genie-phone';
const RECORDER = 'genie-recorder';
const PHONE_IMAGE = 'redroid/redroid:13.0.0_64only-240527';
// The tag follows the files, so a new version of Genie builds a new recorder.
const RECORDER_FILES = new URL('../../phone/', import.meta.url);
const RECORDER_IMAGE = `genie-recorder:${createHash('sha256').update(['Dockerfile', 'fence.sh', 'record.py'].map((f) => readFileSync(new URL(f, RECORDER_FILES))).join('\n')).digest('hex').slice(0, 12)}`;
const PORT = Number(process.env.GENIE_PHONE_PORT || 27183);
const CACHE = process.env.GENIE_CACHE || join(homedir(), '.cache', 'genie');
const SIZE = { width: 720, height: 1440, dpi: 320 };
const LOOK_EVERY = 5000;
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));

/** Run a command and return what it printed. */
function run(command, args, { timeout = 60_000, input } = {}) {
  return new Promise((ok, no) => {
    const p = spawn(command, args, { stdio: [input ? 'pipe' : 'ignore', 'pipe', 'pipe'], timeout });
    let out = '', err = '';
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { err += d; });
    p.on('error', no);
    p.on('close', (code) => (code === 0 ? ok(out) : no(Object.assign(new Error(`${command} ${args.slice(0, 3).join(' ')}: ${(err || out).trim().slice(0, 600)}`), { out: out + err }))));
    if (input) p.stdin.end(input);
  });
}
const docker = (...args) => run('docker', args, { timeout: 180_000 });
// Android tools need the settings Android gives its own processes. Docker leaves them out.
const ENV = 'export $(tr "\\0" "\\n" < /proc/$(pidof zygote64)/environ 2>/dev/null | grep -v SOCKET); ';
const phone = (command) => docker('exec', PHONE, 'sh', '-c', ENV + command);
const quote = (s) => `'${String(s).replaceAll("'", "'\\''")}'`;

/** Why a phone cannot run here, or null when it can. */
export async function phoneProblem() {
  if (process.env.VERCEL) return 'Android apps need a machine of their own. This copy of Genie runs on Vercel, so it can only open websites.';
  const kinds = await readFile('/proc/filesystems', 'utf8').catch(() => '');
  if (!/\bbinder\b/.test(kinds)) return 'This machine cannot run Android. Its Linux kernel needs binder support.';
  const devices = await readFile('/proc/devices', 'utf8').catch(() => '');
  if (!/\bdma_heap\b/.test(devices)) return 'This machine cannot show an Android screen. Its Linux kernel needs a DMA-BUF heap.';
  try { await run('docker', ['info'], { timeout: 10_000 }); } catch { return 'Genie needs Docker to run Android apps, and could not reach it.'; }
  return null;
}

/** Get everything that has to be downloaded or built once. */
export async function preparePhone(say = () => {}) {
  await mkdir(CACHE, { recursive: true });
  const jar = join(CACHE, `scrcpy-server-${scrcpy.VERSION}`);
  if (!existsSync(jar)) {
    say('Downloading the screen tool');
    const bytes = Buffer.from(await (await fetch(scrcpy.DOWNLOAD)).arrayBuffer());
    if (createHash('sha256').update(bytes).digest('hex') !== scrcpy.SHA256) throw new Error('The scrcpy download does not match its checksum.');
    await writeFile(`${jar}.part`, bytes);
    await rename(`${jar}.part`, jar);
  }
  const have = (image) => docker('image', 'inspect', image).then(() => true, () => false);
  if (!(await have(RECORDER_IMAGE))) {
    say('Building the traffic recorder. This happens once');
    await run('docker', ['build', '-t', RECORDER_IMAGE, fileURLToPath(RECORDER_FILES)], { timeout: 600_000 });
  }
  if (!(await have(PHONE_IMAGE))) {
    say('Downloading Android. This happens once');
    await run('docker', ['pull', '-q', PHONE_IMAGE], { timeout: 900_000 });
  }
  // The recorder signs traffic with its own certificate, made on this machine.
  const cert = join(CACHE, 'mitmproxy-ca-cert.pem');
  if (!existsSync(cert)) {
    await docker('rm', '-f', 'genie-keys').catch(() => {});
    await docker('run', '--name', 'genie-keys', RECORDER_IMAGE, 'sh', '-c', 'mkdir /keys && (timeout 6 mitmdump --set confdir=/keys -p 0 > /dev/null 2>&1; test -s /keys/mitmproxy-ca.pem) && openssl x509 -noout -subject_hash_old -in /keys/mitmproxy-ca-cert.pem > /keys/name');
    await docker('cp', 'genie-keys:/keys/.', CACHE);
    await docker('rm', '-f', 'genie-keys');
  }
  return { jar, cert, certName: (await readFile(join(CACHE, 'name'), 'utf8')).trim() };
}

export async function stopPhone() {
  await docker('rm', '-f', RECORDER).catch(() => {});
  await docker('rm', '-f', '-v', PHONE).catch(() => {});
}

async function until(check, { tries, every, error }) {
  for (let i = 0; i < tries; i++) {
    if (await check().catch(() => false)) return;
    await wait(every);
  }
  throw new UserError(error);
}

/** Bundles (.xapk, .apks, .apkm) are zip files with one app split over several APKs. */
async function unpack(file) {
  const dir = await mkdtemp(join(tmpdir(), 'genie-app-'));
  const names = (await docker('exec', RECORDER, 'unzip', '-Z1', '/tmp/app')).split('\n').filter((n) => /^[^/]+\.apk$/i.test(n));
  if (!names.length) return { dir, files: [file] };
  await docker('exec', RECORDER, 'sh', '-c', 'mkdir -p /tmp/parts && unzip -qo /tmp/app "*.apk" -d /tmp/parts');
  await docker('cp', `${RECORDER}:/tmp/parts/.`, dir);
  // Leave out code for other processors. The phone refuses a mix it cannot run.
  const mine = process.arch === 'arm64' ? 'arm64_v8a' : 'x86_64';
  const files = (await readdir(dir)).filter((n) => { const cpu = n.match(/(arm64_v8a|armeabi_v7a|armeabi|x86_64|x86)\.apk$/); return /\.apk$/i.test(n) && (!cpu || cpu[1] === mine); });
  return { dir, files: files.map((n) => join(dir, n)) };
}

const INSTALL_ERRORS = [
  [/NO_MATCHING_ABIS/, 'This app has no version for this phone\'s processor.'],
  [/OLDER_SDK/, 'This app needs a newer Android than version 13.'],
  [/MISSING_SPLIT/, 'This is only one part of the app. Upload the full bundle (.xapk, .apks or .apkm).'],
  [/NOT_APK|PARSE_FAILED|INVALID_APK/, 'That file is not a working Android app.'],
];

async function install(file) {
  await docker('cp', file, `${RECORDER}:/tmp/app`);
  const { dir, files } = await unpack(file);
  try {
    const before = await phone('pm list packages -3');
    await phone('rm -rf /data/local/tmp/app && mkdir -p /data/local/tmp/app');
    for (const [i, f] of files.entries()) await docker('cp', f, `${PHONE}:/data/local/tmp/app/${i}.apk`);
    await phone('chmod -R a+rX /data/local/tmp/app');
    const session = (await phone('pm install-create -r -g -t')).match(/\[(\d+)\]/)?.[1];
    for (const i of files.keys()) await phone(`pm install-write ${session} ${i} /data/local/tmp/app/${i}.apk`);
    const done = await phone(`pm install-commit ${session}`).catch((err) => err.out || err.message);
    if (!/Success/.test(done)) throw new UserError(INSTALL_ERRORS.find(([test]) => test.test(done))?.[1] || `Android refused this app: ${done.trim().slice(0, 160)}`);
    const old = new Set(before.split('\n'));
    const id = (await phone('pm list packages -3')).split('\n').find((l) => l && !old.has(l))?.replace('package:', '').trim();
    if (!id) throw new UserError('The app installed, but Genie could not find it.');
    const uid = (await phone(`pm list packages -U ${quote(id)}`)).match(new RegExp(`${id.replaceAll('.', '\\.')} uid:(\\d+)`))?.[1];
    return { id, uid };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export async function openApp({ file, name, say, onFrame, onRequest, onLocked, onScreen, onPlace, onEnd }) {
  const { jar, cert, certName } = await preparePhone(say);
  let closed = false, looking, recorder, server;
  const sockets = [];
  const close = async () => {
    if (closed) return;
    closed = true;
    clearInterval(looking);
    for (const s of sockets) s.destroy();
    recorder?.kill();
    server?.kill();
    await stopPhone();
  };

  try {
    say('Turning on a new phone');
    await stopPhone();
    await docker('create', '--name', PHONE, '--privileged', '--memory', '6g', '-p', `127.0.0.1:${PORT}:${PORT}`, PHONE_IMAGE,
      `androidboot.redroid_width=${SIZE.width}`, `androidboot.redroid_height=${SIZE.height}`, `androidboot.redroid_dpi=${SIZE.dpi}`, 'androidboot.redroid_fps=30',
      'androidboot.redroid_gpu_mode=guest', 'androidboot.redroid_net_ndns=2', 'androidboot.redroid_net_dns1=1.1.1.1', 'androidboot.redroid_net_dns2=8.8.8.8', 'androidboot.use_memfd=1');
    await docker('cp', cert, `${PHONE}:/system/etc/security/cacerts/${certName}.0`);
    await docker('start', PHONE);
    await run('docker', ['run', '-d', '--name', RECORDER, '--network', `container:${PHONE}`, '--cap-add', 'NET_ADMIN', RECORDER_IMAGE, 'sleep', 'infinity']);
    await docker('exec', RECORDER, 'sh', '/genie/fence.sh', 'up');
    await docker('cp', `${CACHE}/.`, `${RECORDER}:/keys`);
    await until(async () => (await phone('getprop sys.boot_completed')).trim() === '1', { tries: 90, every: 1000, error: 'The phone did not finish starting. Try again.' });
    await phone(`chmod 644 /system/etc/security/cacerts/${certName}.0; settings put global window_animation_scale 0.5; settings put system screen_off_timeout 1800000; settings put secure immersive_mode_confirmations confirmed; pm disable com.android.bluetooth > /dev/null`);

    say(`Installing ${name}`);
    const app = await install(file);

    say('Starting the recorder');
    await new Promise((ok, no) => {
      recorder = spawn('docker', ['exec', '-i', RECORDER, 'mitmdump', '-q', '--mode', 'transparent', '-p', '8899', '--set', 'confdir=/keys', '--set', 'connection_strategy=lazy', '--set', 'stream_large_bodies=5m', '-s', '/genie/record.py'], { stdio: ['ignore', 'pipe', 'pipe'] });
      recorder.stderr.on('data', (d) => console.error(`recorder: ${d}`));
      recorder.on('close', () => { no(new Error('The recorder stopped.')); if (!closed) onEnd('The traffic recorder stopped.'); });
      createInterface({ input: recorder.stdout }).on('line', (line) => {
        let m;
        try { m = JSON.parse(line); } catch { return; }
        if (m.type === 'ready') ok();
        else if (m.type === 'locked') onLocked(m.host);
        else if (m.type === 'request') {
          try { onRequest({ ...buildRequest({ url: m.url, method: m.method, type: 'fetch', status: m.status, sent: m.sent, body: m.body, site: '' }), size: m.size }); } catch { /* not a web address */ }
        }
      });
      setTimeout(() => no(new Error('The recorder did not start.')), 30_000).unref();
    });
    await docker('exec', RECORDER, 'sh', '/genie/fence.sh', 'app', app.uid);

    say('Connecting to the screen');
    await docker('cp', jar, `${PHONE}:/data/local/tmp/scrcpy.jar`);
    await phone('chmod 644 /data/local/tmp/scrcpy.jar');
    const link = `scrcpy_${Math.floor(Math.random() * 0x7fffffff).toString(16).padStart(8, '0')}`;
    server = spawn('docker', ['exec', PHONE, 'sh', '-c', `${ENV}CLASSPATH=/data/local/tmp/scrcpy.jar exec app_process / com.genymobile.scrcpy.Server "$@"`, 'sh', scrcpy.VERSION, `scid=${link.slice(7)}`, 'log_level=warn', 'tunnel_forward=true', 'audio=false', 'control=true', 'send_device_meta=false', 'max_fps=30', 'video_bit_rate=6000000', 'video_codec_options=i-frame-interval=2', 'clipboard_autosync=false', 'stay_awake=false'], { stdio: ['ignore', 'pipe', 'pipe'] });
    for (const s of [server.stdout, server.stderr]) s.on('data', (d) => console.error(`screen: ${String(d).trim()}`));
    server.on('close', () => { if (!closed) onEnd('The phone stopped.'); });
    await until(async () => (await phone('cat /proc/net/unix')).includes(link), { tries: 40, every: 300, error: 'The phone screen did not start. Try again.' });
    // The phone's screen socket is only reachable from inside, so pass it on.
    await docker('exec', '-d', RECORDER, 'socat', `TCP-LISTEN:${PORT},fork,reuseaddr,nodelay`, `ABSTRACT-CONNECT:${link}`);
    await wait(400);

    let size = SIZE, sized;
    const ready = new Promise((ok) => { sized = ok; });
    const read = scrcpy.videoReader({
      onSize: (s) => { size = s; sized(); },
      onPacket: (p) => onFrame(p.config ? FRAME.config : p.key ? FRAME.key : FRAME.delta, p.data),
    });
    const plug = () => new Promise((ok, no) => { const s = connect(PORT, '127.0.0.1', () => ok(s)); s.once('error', no); s.setNoDelay(true); sockets.push(s); });
    const video = await plug();
    video.on('data', read);
    await wait(200);
    const control = await plug();
    control.on('error', () => {});
    control.resume();
    video.on('close', () => { if (!closed) onEnd('The phone screen stopped.'); });
    await Promise.race([ready, wait(15_000).then(() => { throw new Error('No picture from the phone.'); })]);

    const main = (await phone(`cmd package resolve-activity --brief -c android.intent.category.LAUNCHER ${quote(app.id)}`)).trim().split('\n').pop();
    if (!main.includes('/')) throw new UserError('This app has no screen to open.');
    const launch = () => phone(`am start -n ${quote(main)}`);
    await launch();
    const label = name;
    onPlace({ url: app.id });

    // Read the words on the screen, to spot streaks, deadlines and the like.
    let busy = false;
    looking = setInterval(async () => {
      if (busy) return;
      busy = true;
      try {
        const xml = await phone('uiautomator dump --compressed /data/local/tmp/ui.xml > /dev/null 2>&1; cat /data/local/tmp/ui.xml');
        const words = [...xml.matchAll(/(?:text|content-desc)="([^"]+)"/g)].map((m) => m[1].replace(/&#10;/g, ' ').replace(/&amp;/g, '&').replace(/&(quot|apos|lt|gt);/g, ' '));
        if (words.length && xml.includes(`package="${app.id}"`)) onScreen({ text: redactText(words.join('\n')) });
      } catch { /* the screen was moving */ } finally { busy = false; }
    }, LOOK_EVERY);

    const send = (bytes) => { if (!control.destroyed) control.write(bytes); };
    // Turning the phone changes its size. The page knows the size it is showing.
    const pixels = (n, or) => (Number.isInteger(n) && n > 0 && n <= 4096 ? n : or);
    const shown = (m) => ({ width: pixels(m.w, size.width), height: pixels(m.h, size.height) });
    const at = (m) => ({ x: Math.min(1, Math.max(0, Number(m.x) || 0)), y: Math.min(1, Math.max(0, Number(m.y) || 0)) });
    return {
      width: size.width, height: size.height, id: app.id,
      input: (m) => {
        if (m.t === 'down' || m.t === 'move' || m.t === 'up') send(scrcpy.touch(m.t, at(m), shown(m)));
        else if (m.t === 'wheel') send(scrcpy.scroll(at(m), -(Number(m.dx) || 0) / 60, -(Number(m.dy) || 0) / 60, shown(m)));
        else if (m.t === 'text') send(scrcpy.text(String(m.text).slice(0, 300)));
        else if (m.t === 'key' && m.key in scrcpy.KEYCODES) send(scrcpy.key(m.key));
        else if (m.t === 'back' || m.t === 'home') send(scrcpy.key(m.t));
        else if (m.t === 'reload') phone(`am force-stop ${quote(app.id)}`).then(launch).catch(() => {});
        else if (m.t === 'frame') send(Buffer.from([17])); // Ask for a full picture.
      },
      picture: () => new Promise((ok, no) => {
        const p = spawn('docker', ['exec', PHONE, 'screencap', '-p'], { stdio: ['ignore', 'pipe', 'ignore'], timeout: 10_000 });
        const parts = [];
        p.stdout.on('data', (d) => parts.push(d));
        p.on('error', no);
        p.on('close', () => ok(Buffer.concat(parts)));
      }),
      place: () => app.id, title: async () => label,
      close,
    };
  } catch (err) {
    await close();
    throw err;
  }
}



