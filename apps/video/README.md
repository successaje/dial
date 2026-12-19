# Dial launch video

A 75-second product video built with [Remotion](https://remotion.dev), using real footage of Dial.

```bash
pnpm --filter @dial/video footage   # re-record the stills from a running Dial (pnpm build && pnpm start)
pnpm --filter @dial/video studio    # preview and scrub in the browser
pnpm --filter @dial/video render    # writes out/dial-demo.mp4
```

- **Timing:** each scene's length is in `src/theme.ts` (`SCENES`). Retime it to the voiceover there.
- **Voiceover:** the script is [`docs/demo/voiceover.md`](../../docs/demo/voiceover.md). Save your recording as `public/audio/voiceover.wav`, then set `VOICEOVER = true` in `src/Launch.tsx`.
- **Sound:** the music pad, keypad tone, ticks and the phone-line voices in `public/audio` were generated locally with ffmpeg and macOS `say`.
