// The logo carved into an Oregon trail sign. Another shop name is carved as text.
const fs = require('fs');
const path = require('path');
const { Safe, html } = require('./html');
const logo = fs.readFileSync(path.join(__dirname, '../public/logo-green.svg'), 'utf8');
const box = logo.match(/viewBox="([^"]+)"/)[1];
const carved = (color, dy) => `<svg x="70" y="${52 + dy}" width="420" height="150" viewBox="${box}">${logo.replace(/^<svg[^>]*>|<\/svg>$/g, '').replace(/stroke="#[^"]+"/, `stroke="${color}"`)}</svg>`;
const fern = (x, y, k) => { let d = ''; for (let a = -70; a <= 70; a += 20) { const r = a * Math.PI / 180; d += `M${x} ${y}Q${(x + Math.sin(r) * 34 * k).toFixed(0)} ${(y - 58 * k * Math.cos(r)).toFixed(0)} ${(x + Math.sin(r) * 74 * k).toFixed(0)} ${(y - 52 * k * Math.cos(r)).toFixed(0)}`; } return d; };
module.exports = (name) => new Safe(`<svg class="sign" viewBox="0 0 560 390" role="img" aria-label="${html`${name}`}">
<path d="M84 14h40v376H84ZM436 14h40v376h-40Z" fill="#5a3820"/><path d="M84 14h12v376H84ZM436 14h12v376h-12Z" fill="#74492a"/><path d="M78 14 104 0 130 14ZM430 14 456 0 482 14Z" fill="#3f2614"/>
<path d="M22 38 536 32 544 124 538 222 26 228 16 130Z" fill="#4a2c17"/><path d="M18 32 532 26 540 118 534 214 22 220 12 124Z" fill="#8a5530"/>
<path d="M14 94Q150 86 280 93T538 90M13 156Q160 164 300 155T537 158" stroke="#5f3819" stroke-width="4" fill="none"/>
<path d="M40 56q120-9 220 0t250-5M36 122q90 9 190 0t290 4M34 190q140-10 250 0t230-6M60 74q60 5 120 0M380 176q60 6 130 0" stroke="#7a4826" stroke-width="3" fill="none"/>
<g fill="#33200f"><circle cx="104" cy="50" r="5"/><circle cx="456" cy="46" r="5"/><circle cx="104" cy="202" r="5"/><circle cx="456" cy="198" r="5"/></g>
${name === 'Silverton Finds' ? carved('#3f2412', -5) + carved('#fff3d6', -9)
    : `<text x="280" y="142" text-anchor="middle" font-family="Rokkitt,serif" font-weight="800" font-size="${Math.min(60, Math.floor(820 / name.length))}" fill="#fff3d6">${html`${name}`}</text>`}
<g fill="none" stroke-linecap="round"><path d="${fern(66, 392, 1)}${fern(494, 392, 1.1)}" stroke="#2f7a4d" stroke-width="7"/><path d="${fern(140, 394, .75)}${fern(420, 394, .7)}" stroke="#58a05e" stroke-width="6"/></g></svg>`);
