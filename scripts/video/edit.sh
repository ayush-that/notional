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

# Sound: the game's own sound with the score under it. The recon plane is held down so it does not swamp the
# cut, then the whole mix is normalised to -16 LUFS and faded at the end.
duck="$(node -e "const i=require('$src/info.json'); const s=i.starts||{}; const f=(s.flight??-1e9)/i.fps*(i.every||1), a=(s.analysis??-1e9)/i.fps*(i.every||1); console.log(\`1-0.45*clip(min((t-\${f})/1.5,(\${a}+0.5-t)/1.0),0,1)\`)")"
inputs=(-i "$src/audio.wav")
mix="[0:a]volume='$duck':eval=frame[game]"
if [ -f "$src/music.wav" ]; then
  inputs+=(-i "$src/music.wav")
  mix="$mix;[1:a]volume=0.75[music];[game][music]amix=inputs=2:normalize=0:duration=first[mixed]"
else
  mix="$mix;[game]anull[mixed]"
fi
# Two passes: measure the mix, then normalise it linearly so the file lands on -16 LUFS.
"$FF" -v error -y "${inputs[@]}" -filter_complex "$mix;[mixed]atrim=0:$dur,afade=t=in:d=0.6,afade=t=out:st=$fadeout:d=1.2[m]" -map "[m]" -c:a pcm_s24le "$src/mix.wav"
m="$("$FF" -hide_banner -nostats -i "$src/mix.wav" -af loudnorm=I=-16:TP=-1.5:LRA=11:print_format=json -f null - 2>&1 | sed -n '/^{/,/^}/p')"
v() { node -e "console.log(JSON.parse(process.argv[1])['$1'])" "$m"; }
norm="loudnorm=I=-16:TP=-1.5:LRA=11:measured_I=$(v input_i):measured_TP=$(v input_tp):measured_LRA=$(v input_lra):measured_thresh=$(v input_thresh):offset=$(v target_offset):linear=true"
inputs=(-i "$src/mix.wav")
mix="[1:a]anull[mixed]"
afilter="[mixed]$norm,aresample=48000[a]"

"$FF" -v error -y -framerate "$fps" -i "$src/frames/%05d.jpg" "${inputs[@]}" \
  -filter_complex "[0:v]format=yuv420p[v];$mix;$afilter" -map "[v]" -map "[a]" \
  -c:v libx264 -preset medium -crf 20 -maxrate 6M -bufsize 12M -profile:v high -pix_fmt yuv420p -movflags +faststart \
  -c:a aac -b:a 192k -shortest "$out/notional-trailer-1080p.mp4"

# Square cut: reframed per shot. Each shot may name the x centre to keep (info.json focus, e.g. the light
# table); the rest keep the centre, where the cards, captions and the zoomed verdict sit.
cropx="$(node -e "
const i=require('$src/info.json'); const s=i.starts||{}, f=i.focus||{}, k=(i.every||1)/i.fps;
const names=Object.keys(s).sort((a,b)=>s[a]-s[b]);
let e='420';
for (const n of names.reverse()) { if (f[n]===undefined) continue; const x=Math.max(0,Math.min(840,Math.round(f[n]-540)));
  const a=s[n]*k, nx=names[names.indexOf(n)-1], b=nx!==undefined?s[nx]*k:1e9; e=\`if(between(t,\${a.toFixed(3)},\${b.toFixed(3)}),\${x},\${e})\`; }
console.log(e)")"
"$FF" -v error -y -framerate "$fps" -i "$src/frames/%05d.jpg" "${inputs[@]}" \
  -filter_complex "[0:v]crop=1080:1080:'$cropx':0,format=yuv420p[v];$mix;$afilter" -map "[v]" -map "[a]" \
  -c:v libx264 -preset medium -crf 20 -maxrate 4M -bufsize 8M -profile:v high -pix_fmt yuv420p -movflags +faststart \
  -c:a aac -b:a 192k -shortest "$out/notional-trailer-square.mp4"

# Poster: the frame named in info.json (posterFrame), else the circled recon print.
poster="$(node -e "const i=require('$src/info.json'); const s=i.starts||{}; const f=i.posterFrame ?? (s.analysis!==undefined ? s.analysis+Math.round(8*i.fps) : Math.floor($frames/2)); console.log(String(Math.min($frames-1, Math.floor(f/(i.every||1)))).padStart(5,'0'))")"
"$FF" -v error -y -i "$src/frames/$poster.jpg" -q:v 2 "$out/poster.jpg"

for f in notional-trailer-1080p.mp4 notional-trailer-square.mp4; do
  printf '%s  %s  %ss\n' "$f" "$(du -h "$out/$f" | cut -f1)" "$("${FF%ffmpeg}ffprobe" -v error -show_entries format=duration -of csv=p=0 "$out/$f" 2>/dev/null || echo '?')"
done
