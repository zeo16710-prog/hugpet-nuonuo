import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');

assert.match(html, /hugpet-v77-mobile-detail-polish/, 'mobile detail pass is present');
assert.match(html, /position:relative!important;[\s\S]*?pet-profile-card/, 'profile card participates in the mobile layout');
assert.match(html, /已和家长确认，可以开麦/, 'microphone consent has a clear action label');
assert.match(html, /voice-consent-copy/, 'microphone consent keeps its explanation grouped');
assert.match(html, /selected\.offsetLeft-\(scroller\.clientWidth-selected\.offsetWidth\)\/2/, 'selected studio choices calculate a centered scroll position');
assert.match(html, /scroller\.scrollTo\(\{left,behavior:'smooth'\}\)/, 'selected studio choices animate to the centered position');
assert.match(html, /padding-bottom:calc\(164px \+ env\(safe-area-inset-bottom,0px\)\)/, 'memories reserve space above phone navigation');

console.log('MOBILE_DETAIL_POLISH_OK=7');
