# Design QA — full iris edge coverage v74

- Source visual truth: `C:\Users\Lenovo\AppData\Local\Temp\codex-clipboard-34d0c2a0-0c88-4b1d-acdd-142883dc00f3.png` (126 × 85 px)
- Implementation: `http://127.0.0.1:43189/?release=v74-check`
- Browser evidence: in-app Browser; full iPhone preview plus focused eye-region capture
- Viewport: 1280 × 720 browser canvas; app rendered in the existing iPhone preview frame
- State: pure front, eye tab, 丁香 iris, 抬眼 response
- Density normalization: focused comparison used the source crop at native density and the browser eye crop at native capture density; judged by iris-to-eye proportions rather than page scale

## Findings

- No P0/P1/P2 mismatch in the requested scope. The implementation now keeps the dark pupil/core and the large white photographic catchlights, while making the pale lilac outer iris ring visibly comparable to the reference.
- The colour remains restricted to naturally warm iris fibres; it does not cover the pupil, socket, sclera, face, or body.

## Required fidelity surfaces

- Fonts and typography: unchanged from the preserved v58 baseline; out of scope for the eye crop.
- Spacing and layout rhythm: unchanged; eye centres, size, and socket alignment remain on the v58 baseline.
- Colors and visual tokens: selected 丁香 maps to a pale lilac outer ring with a dark centre, matching the source intent.
- Image quality and asset fidelity: original photographic front asset and catchlights are preserved; no generated or approximate eye asset was introduced.
- Copy and content: unchanged.

## Interaction verification

- Selecting a tint updates the front state immediately.
- Rotation snaps to the pure-front anchor without changing scale or lighting.
- Console checked after render; no page errors or warnings from the app.

## Comparison history

- Earlier v73 finding: material mapping covered the amber fibres, but the safety boundary was only 91% of the measured iris box, leaving an extremely thin original-colour rim around the top and sides.
- Fix: expand to 99% of the measured iris boundary, include low-luminance rim pixels, and continue excluding bright socket, catchlight, and offset pupil pixels.
- Post-fix evidence: v74 focused night-blue crop shows selected colour reaching the full iris edge with no original-colour rim.

## Follow-up polish

- P3: user may choose a slightly lighter or darker ring after viewing on their own display; no structural change is needed.

final result: passed
