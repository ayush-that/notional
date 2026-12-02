#!/usr/bin/env bash
# Cuts the recorded frames and the game's offline-rendered sound into the trailer files.
#   bash scripts/video/edit.sh [/tmp/notional-trailer]
# Writes video/notional-trailer-1080p.mp4 (1920x1080), video/notional-trailer-square.mp4 (1080x1080)
# and video/poster.jpg.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
repo="$(cd "$here/../.." && pwd)"
src="${1:-/tmp/notional-trailer}"
FF="${FFMPEG:-$(command -v /opt/homebrew/opt/ffmpeg-full/bin/ffmpeg || command -v ffmpeg)}"
out="$repo/video"
mkdir -p "$out"
fps="$(node -e "console.log(require('$src/info.json').fps)")"
frames="$(find "$src/frames" -name "*.jpg" | wc -l | tr -d ' ')"
dur="$(node -e "console.log(($frames / $fps).toFixed(3))")"
fadeout="$(node -e "console.log(Math.max(0, $frames / $fps - 1.2).toFixed(3))")"

# Sound: a touch of loudness normalisation and a fade at the end, cut to the picture.
audio=(-i "$src/audio.wav")
afilter="atrim=0:$dur,afade=t=in:d=0.6,afade=t=out:st=$fadeout:d=1.2,loudnorm=I=-16:TP=-1.5:LRA=11,aresample=48000"

"$FF" -v error -y -framerate "$fps" -i "$src/frames/%05d.jpg" "${audio[@]}" \
  -filter_complex "[0:v]format=yuv420p[v];[1:a]$afilter[a]" -map "[v]" -map "[a]" \
  -c:v libx264 -preset medium -crf 21 -maxrate 4.5M -bufsize 9M -profile:v high -pix_fmt yuv420p -movflags +faststart \
  -c:a aac -b:a 192k -shortest "$out/notional-trailer-1080p.mp4"

# Square cut: the centre of the frame, where every card, caption and the recon print sit.
"$FF" -v error -y -framerate "$fps" -i "$src/frames/%05d.jpg" "${audio[@]}" \
  -filter_complex "[0:v]crop=1080:1080:420:0,format=yuv420p[v];[1:a]$afilter[a]" -map "[v]" -map "[a]" \
  -c:v libx264 -preset medium -crf 21 -maxrate 3M -bufsize 6M -profile:v high -pix_fmt yuv420p -movflags +faststart \
  -c:a aac -b:a 192k -shortest "$out/notional-trailer-square.mp4"

# Poster: the frame named in info.json (posterFrame), else the circled recon print.
poster="$(node -e "const i=require('$src/info.json'); const s=i.starts||{}; const f=i.posterFrame ?? (s.analysis!==undefined ? s.analysis+Math.round(8*i.fps) : Math.floor($frames/2)); console.log(String(Math.min($frames-1, Math.floor(f/(i.every||1)))).padStart(5,'0'))")"
"$FF" -v error -y -i "$src/frames/$poster.jpg" -q:v 2 "$out/poster.jpg"

for f in notional-trailer-1080p.mp4 notional-trailer-square.mp4; do
  printf '%s  %s  %ss\n' "$f" "$(du -h "$out/$f" | cut -f1)" "$("${FF%ffmpeg}ffprobe" -v error -show_entries format=duration -of csv=p=0 "$out/$f" 2>/dev/null || echo '?')"
done
