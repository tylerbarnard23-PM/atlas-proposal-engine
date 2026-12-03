"""Assemble the first cut: cards, the two recorded parts, the PDF close-up, narration, captions and the fictional-data badge.
Usage: python3 assemble.py <video dir> <output.mp4> [claude_recording.mp4]
With a Claude-side recording, it replaces the placeholder card (its audio is dropped; the s06 line plays over it)."""
import json, os, subprocess, sys, textwrap

V, OUTFILE = sys.argv[1], sys.argv[2]
CLAUDE = sys.argv[3] if len(sys.argv) > 3 else None
FPS = 30
W = f"{V}/build"
os.makedirs(W, exist_ok=True)
DUR = json.load(open(f"{V}/audio/durations.json"))
TEXT = {s["id"]: s["text"] for s in json.load(open(f"{V}/narration.json"))}


def run(*a):
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", *a], check=True)


def probe(f):
    return float(subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f]).decode())


VENC = ["-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p", "-r", str(FPS)]
AENC = ["-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-ac", "2"]


def with_audio(video, lines, length, out):
    """Lay each narration line (id, offset seconds) over a silent video of `length` seconds."""
    ins, parts = [], []
    for i, (sid, off) in enumerate(lines):
        ins += ["-i", f"{V}/audio/{sid}.wav"]
        parts.append(f"[{i + 1}:a]aresample=48000,adelay={int(off * 1000)}:all=1[a{i}]")
    mix = "".join(f"[a{i}]" for i in range(len(lines)))
    fc = ";".join(parts) + f";{mix}amix=inputs={len(lines)}:normalize=0,apad,atrim=0:{length:.3f}[aout]"
    run("-i", video, *ins, "-filter_complex", fc, "-map", "0:v", "-map", "[aout]", "-c:v", "copy", *AENC, "-t", f"{length:.3f}", out)


def card(png, length, out, zoom=False):
    vf = "scale=1920:1080,format=yuv420p"
    if zoom:  # a slow push toward the cover's sample notice and issue line, near the bottom of the page
        n = int(length * FPS)
        vf = (f"scale=3840:2160,zoompan=z='1+1.3*on/{n}':x='iw/2-(iw/zoom/2)':y='(ih-ih/zoom)*0.93':d={n}:s=1920x1080:fps={FPS},format=yuv420p")
    run("-loop", "1", "-i", png, "-vf", vf, "-t", f"{length:.3f}", *VENC, "-an", out)


def frames(part, start_key, end_key, out):
    """A constant-rate video from the screencast frames between two markers."""
    t = json.load(open(f"{V}/{part}/timeline.json"))
    m, fr = t["marks"], t["frames"]
    a, b = m[start_key], m[end_key]
    before = [f for f in fr if f["t"] <= a]
    seq = ([{"file": before[-1]["file"], "t": a}] if before else []) + [f for f in fr if a < f["t"] < b]
    lst = f"{W}/{part}-{start_key}.txt"
    with open(lst, "w") as fh:
        for i, f in enumerate(seq):
            nxt = seq[i + 1]["t"] if i + 1 < len(seq) else b
            fh.write(f"file '{V}/{part}/frames/{f['file']}'\nduration {max(nxt - f['t'], 0.001):.4f}\n")
        fh.write(f"file '{V}/{part}/frames/{seq[-1]['file']}'\n")
    run("-f", "concat", "-safe", "0", "-i", lst, "-vf", f"fps={FPS},scale=1920:1080,format=yuv420p", *VENC, "-an", "-t", f"{b - a:.3f}", out)
    return m, a, b - a


segments = []  # (file, length, [(line id, offset)], label)

# 1. Title card
L = DUR["s01"] + 2.2
card(f"{V}/cards/intro.png", L, f"{W}/v01.mp4")
segments.append(("01", L, [("s01", 1.0)], "card"))

# 2. The live site, a fresh visitor up to Connect Claude
m, a, L = frames("live", "begin", "end", f"{W}/v02.mp4")
segments.append(("02", L, [(k, m[k] - a) for k in ["s02", "s03", "s04", "s05"]], "live"))

# 3. Claude's side: the owner's recording, or the placeholder card
if CLAUDE:  # already edited by claude_edit.py, which also wrote its narration offsets
    L = probe(CLAUDE)
    run("-i", CLAUDE, "-vf", "format=yuv420p", *VENC, "-an", f"{W}/v03.mp4")
    segments.append(("03", L, [tuple(x) for x in json.load(open(f"{V}/claude_lines.json"))], "claude"))
else:
    L = DUR["s06"] + 2.0
    card(f"{V}/cards/claude.png", L, f"{W}/v03.mp4")
    segments.append(("03", L, [("s06", 0.8)], "card"))

# 4. Back in Stratovell (the local build; a labelled test client stands in for Claude's draft) up to Issue final PDF
m, a, L = frames("local", "begin", "s14b_cut", f"{W}/v04.mp4")
segments.append(("04", L, [(k, m[k] - a) for k in ["s07", "s08", "s09", "s10", "s11", "s11b", "s12", "s13", "s14"]], "local"))

# 5. The issued PDF's cover
L = DUR["s14b"] + 1.6
card(f"{V}/cards/pdfpage1.png", L, f"{W}/v05.mp4", zoom=True)
segments.append(("05", L, [("s14b", 0.5)], "pdf"))

# 6. Stop sharing
m, a, L = frames("local", "s14b_cut", "end", f"{W}/v06.mp4")
segments.append(("06", L, [("s15", m["s15"] - a)], "local"))

# 7. Closing card
L = DUR["s16"] + 3.0
card(f"{V}/cards/outro.png", L, f"{W}/v07.mp4")
segments.append(("07", L, [("s16", 1.0)], "card"))

for sid, length, lines, _ in segments:
    with_audio(f"{W}/v{sid}.mp4", lines, length, f"{W}/a{sid}.mp4")

with open(f"{W}/concat.txt", "w") as fh:
    for sid, *_ in segments:
        fh.write(f"file '{W}/a{sid}.mp4'\n")
run("-f", "concat", "-safe", "0", "-i", f"{W}/concat.txt", "-c", "copy", f"{W}/joined.mp4")

# Captions: each line split into short chunks, timed by characters across its spoken length.
def ts(x):
    h, r = divmod(x, 3600); mnt, s = divmod(r, 60)
    return f"{int(h)}:{int(mnt):02d}:{s:05.2f}"

events, srt, start, badge_on = [], [], 0.0, []
for sid, length, lines, label in segments:
    if label in ("live", "local", "pdf", "claude"):
        badge_on.append((start, start + length, label))
    for lid, off in lines:
        pairs = textwrap.wrap(TEXT[lid], 72)
        total = sum(len(p) for p in pairs)
        t = start + off + 0.05
        speech = DUR[lid] - 0.05
        for p in pairs:
            d = speech * len(p) / total
            events.append((t, t + d, p))
            t += d
    start += length

def srt_ts(x):
    ms = int(round(x * 1000)); h, ms = divmod(ms, 3600000); mnt, ms = divmod(ms, 60000); s, ms = divmod(ms, 1000)
    return f"{h:02d}:{mnt:02d}:{s:02d},{ms:03d}"

with open(OUTFILE.rsplit(".", 1)[0] + ".srt", "w") as fh:
    for i, (a, b, p) in enumerate(events, 1):
        fh.write(f"{i}\n{srt_ts(a)} --> {srt_ts(b)}\n{p.replace(chr(92) + 'N', chr(10))}\n\n")

with open(f"{W}/captions.ass", "w") as fh:
    fh.write("""[Script Info]
ScriptType: v4.00+
PlayResX: 1920
PlayResY: 1080

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Cap,Inter,40,&H00FFFFFF,&H00FFFFFF,&H00000000,&H9A101828,0,0,0,0,100,100,0,0,3,14,0,2,200,200,46,1
Style: Badge,Inter,24,&H00FFFFFF,&H00FFFFFF,&H00000000,&H50101828,1,0,0,0,100,100,1,0,3,9,0,7,22,22,20,1
Style: Note,Inter,24,&H0073C8E7,&H0073C8E7,&H00000000,&H50101828,0,0,0,0,100,100,0,0,3,9,0,7,22,22,64,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
""")
    for a, b, p in events:
        fh.write(f"Dialogue: 0,{ts(a)},{ts(b)},Cap,,0,0,0,,{p}\n")
    for a, b, label in badge_on:
        fh.write(f"Dialogue: 1,{ts(a)},{ts(b)},Badge,,0,0,0,,FICTIONAL DATA · DEMONSTRATION\n")
        if label in ("local", "pdf"):
            fh.write(f"Dialogue: 1,{ts(a)},{ts(b)},Note,,0,0,0,,First cut: a labelled test client stands in for Claude's draft\n")

run("-i", f"{W}/joined.mp4", "-vf", f"ass={W}/captions.ass", *VENC, "-af", "loudnorm=I=-16:TP=-1.5:LRA=11", *AENC, "-movflags", "+faststart", OUTFILE)
print(OUTFILE, f"{probe(OUTFILE):.1f} s", [(s[0], round(s[1], 1), s[3]) for s in segments])
