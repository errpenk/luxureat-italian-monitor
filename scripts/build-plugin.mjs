import { cp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import countries from 'i18n-iso-countries';
const require = createRequire(import.meta.url);
countries.registerLocale(require('i18n-iso-countries/langs/en.json'));
const root = new URL('../', import.meta.url);
const plugin = new URL('wordpress-plugin/luxureat-monitor/',root);
const dest = new URL('dist/luxureat-monitor/',root);
await rm(new URL('assets/',plugin),{recursive:true,force:true});
await mkdir(new URL('assets/',plugin),{recursive:true});
await mkdir(new URL('data/',plugin),{recursive:true});
await cp(new URL('check.js',plugin),new URL('assets/check.js',plugin));
const entries = Object.keys(countries.getAlpha2Codes()).sort().map(cc =>
  `${JSON.stringify(cc)} => ['region' => ${JSON.stringify(countries.getName(cc,'en')).replaceAll('$','\\$')}, 'iso3' => ${JSON.stringify(countries.alpha2ToAlpha3(cc))}]`);
await writeFile(new URL('includes/countries.php',plugin),`<?php\n// ISO 3166 country labels from i18n-iso-countries; see its MIT license.\nreturn [\n${entries.join(',\n')}\n];\n`);
const now = new Date();
let downloaded;
for (let back = 0; back < 2; back++) {
  const month = new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth()-back,1)).toISOString().slice(0,7);
  const url = `https://download.db-ip.com/free/dbip-country-lite-${month}.mmdb.gz`;
  const response = await fetch(url,{signal:AbortSignal.timeout(60000)});
  if (!response.ok) continue;
  const data = gunzipSync(Buffer.from(await response.arrayBuffer()),{maxOutputLength:32*1024*1024});
  await writeFile(new URL('data/country.mmdb',plugin),data);
  downloaded = month;
  break;
}
if (!downloaded) throw new Error('The country database is unavailable; plugin was not built.');
const base = 'https://github.com/sapics/ip-location-db/releases/download/';
for (const name of ['user-country', 'iptoasn-country']) {
  const request = async path => {
    const response = await fetch(base + path, {signal:AbortSignal.timeout(60000)});
    if (!response.ok) throw new Error('Failed to download ' + path);
    return response;
  };
  const expected = (await (await request('checksum/' + name + '.mmdb.sha256')).text()).trim().split(/\s+/)[0];
  const bytes = Buffer.from(await (await request('latest/' + name + '.mmdb')).arrayBuffer());
  if (createHash('sha256').update(bytes).digest('hex') !== expected) throw new Error('Invalid checksum for ' + name);
  await writeFile(new URL('data/' + name + '.mmdb', plugin),bytes);
}
await writeFile(new URL('data/NOTICE.txt',plugin),`IP Geolocation by DB-IP (https://db-ip.com).\nDB-IP Country Lite ${downloaded}, licensed under CC BY 4.0: https://creativecommons.org/licenses/by/4.0/\nUser Country and IPtoASN Country, PDDL: https://github.com/sapics/ip-location-db\nCountry names and codes from i18n-iso-countries (MIT).\n`);
await cp(new URL('node_modules/i18n-iso-countries/LICENSE',root),new URL('data/COUNTRIES-LICENSE.txt',plugin));
await readFile(new URL('vendor/autoload.php',plugin));
for (const name of ['country','user-country','iptoasn-country']) execFileSync('php',['-r',`require $argv[1].'/vendor/autoload.php'; $r=new MaxMind\\Db\\Reader($argv[1].'/data/'.$argv[2].'.mmdb'); echo $r->metadata()->databaseType, PHP_EOL; $r->close();`,fileURLToPath(plugin),name],{stdio:'inherit'});
await rm(dest,{recursive:true,force:true});
await mkdir(dest,{recursive:true});
await cp(plugin,dest,{recursive:true,filter:src=>!src.endsWith('/check.js') || src.includes('/assets/')});
await rm(new URL('dist/luxureat-monitor.zip',root),{force:true});
execFileSync('zip',['-qr','luxureat-monitor.zip','luxureat-monitor'],{cwd:new URL('dist/',root)});
console.log(`Built dist/luxureat-monitor.zip with DB-IP Lite ${downloaded}`);
