# HANDCANNON

A hand-tracked arena shooter for your phone's browser. Hold the phone up with one hand, keep the other hand in view of the back camera, and your real hand becomes a fully articulated gauntlet in the game.

| Gesture | Action |
| --- | --- |
| 👉 Finger gun (index out, other fingers curled, thumb up) | Aim along your finger; drop your thumb to fire, hold it down for rapid fire. Tapping the screen also fires. |
| ✋ Open palm | Shield: cover an incoming shot to bounce it back, or bash a swarmer. |
| ✊ Fist | Hold to charge, then open your hand to blast everything in front of you. |

Lowering your hand out of view pauses the fight. Turn your body to look around (uses the phone's motion sensor). The `AR` button shows the camera feed instead of the arena.

## Running

It is a static site with no build step. Camera access needs HTTPS (or `localhost`):

```
npx serve .
```

- `?debug` shows tracking numbers (pose, thumb trigger range, frame times).
- `?nocam` or "Play without camera" uses touch / mouse with a stand-in hand (hold `S` for shield, `Space` for blast).

Hand tracking is MediaPipe Hand Landmarker, loaded from a CDN on first start (about 15 MB). Rendering is Three.js (vendored in `vendor/`).
