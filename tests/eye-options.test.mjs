import assert from 'node:assert/strict';
import fs from 'node:fs';

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');

assert.match(html, /age=\(e-Number\(trial\[1\]\)\)%1800/, 'eye-option previews repeat while the tray stays open');
assert.match(html, /w\*\.062\*phase\*sideScale/, 'side gaze is visible without leaving the original iris');
assert.match(html, /dy=-h\*\.058\*phase/, 'the upward gaze is visibly distinct');
assert.match(html, /r=i%2\?4\.5:12/, 'the star signal is slightly larger');
assert.match(html, /if\(kind==='heart'\)\{/, 'the accepted heart rendering is unchanged');

console.log('EYE_OPTIONS_TESTS_OK=5');
