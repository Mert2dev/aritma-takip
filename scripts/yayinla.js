// Yeni sürüm yayınlar: sürüm numarasını artırır, kurulum dosyasını derler,
// kodu GitHub'a gönderir ve kurulum dosyasını yeni bir sürüm (release) olarak yükler.
// Kurulu uygulamalar güncellemeyi buradan alır.
//
//   npm run yayinla
const { execFileSync, execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const GH_DEFAULT = path.join(process.env.ProgramFiles || '', 'GitHub CLI', 'gh.exe');
const GH = fs.existsSync(GH_DEFAULT) ? GH_DEFAULT : 'gh';

function fail(msg) {
  console.error(`\n✖ ${msg}\n`);
  process.exit(1);
}

const run = (cmd) => execSync(cmd, { cwd: ROOT, stdio: 'inherit' });
const exec = (file, args) => execFileSync(file, args, { cwd: ROOT, stdio: 'inherit' });

try { exec(GH, ['auth', 'status']); } catch { fail('GitHub girişi yok. Önce "gh auth login" ile giriş yap.'); }

// Aynı anda iki yayınlama çalışırsa derleme dosyaları birbirini bozar
const LOCK = path.join(ROOT, '.yayinla.lock');
try {
  if (fs.existsSync(LOCK) && Date.now() - fs.statSync(LOCK).mtimeMs > 30 * 60 * 1000) fs.unlinkSync(LOCK);
  fs.writeFileSync(LOCK, String(process.pid), { flag: 'wx' });
} catch {
  fail('Şu an başka bir yayınlama çalışıyor. Onun bitmesini bekle, sonra tekrar dene.');
}
process.on('exit', () => { try { fs.unlinkSync(LOCK); } catch { /* zaten silinmiş */ } });

console.log('\n▸ Sürüm numarası artırılıyor…');
run('npm version patch --no-git-tag-version');
const { version, githubRepo } = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));

console.log(`\n▸ ${version} sürümü derleniyor…`);
run('npx electron-builder --win --publish never');

const name = `AritmaTakip-Kurulum-${version}.exe`;
const built = path.join(ROOT, 'dist', name);
if (!fs.existsSync(built)) fail(`Derlenen dosya bulunamadı: ${built}`);

console.log('\n▸ Kod GitHub\'a gönderiliyor…');
exec('git', ['add', '-A']);
exec('git', ['commit', '-m', `Sürüm ${version}`]);
exec('git', ['push', 'origin', 'HEAD']);

console.log('\n▸ Kurulum dosyası yükleniyor…');
exec(GH, ['release', 'create', `v${version}`, built, '--repo', githubRepo, '--title', `Sürüm ${version}`, '--notes', `Arıtma Takip ${version}`, '--latest']);

console.log(`\n✔ Arıtma Takip ${version} yayınlandı.`);
console.log('  Uygulamalar bir sonraki açılışta yeni sürümü görecek.\n');
