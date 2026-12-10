"""Edit the owner's Claude-side recording: cut the moment the sidebar (personal chat titles) shows, blur the
recent-artifacts row, speed up Claude's working time, hold on the reply, and write the narration offsets.
Usage: python3 claude_edit.py <video dir> <raw.mp4>"""
import json, subprocess, sys
V, RAW = sys.argv[1], sys.argv[2]
FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
fc = (
    "[0:v]fps=30,split=6[s1][s2][s3][s4][s5][s6];"
    "[s1]trim=0:22.6,setpts=PTS-STARTPTS[a];"
    "[s2]trim=26:29.6,setpts=PTS-STARTPTS[c];"
    "[s3]trim=31.8:36,setpts=PTS-STARTPTS,split[d0][d1];[d1]crop=900:270:500:730,boxblur=28:4[db];[d0][db]overlay=500:730[d];"
    f"[s4]trim=36:90.4,setpts=(PTS-STARTPTS)/5,fps=30,drawtext=fontfile={FONT}:text='5x speed':x=w-tw-36:y=150:fontsize=30:fontcolor=white:box=1:boxcolor=0x101828@0.75:boxborderw=12[e];"
    "[s5]trim=90.4:98.5,setpts=PTS-STARTPTS,tpad=stop_mode=clone:stop_duration=3[f1];"
    "[s6]trim=98.5:104.1,setpts=PTS-STARTPTS,tpad=stop_mode=clone:stop_duration=6[f2];"
    "[a][c][d][e][f1][f2]concat=n=6:v=1:a=0,scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2:color=0xffffff,format=yuv420p[v]"
)
out = f"{V}/build/claude-edited.mp4"
subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", RAW, "-filter_complex", fc, "-map", "[v]", "-c:v", "libx264", "-crf", "18", "-preset", "medium", "-r", "30", "-an", out], check=True)
json.dump([["c1", 0.6], ["c2", 10.0], ["c3", 22.9], ["c4", 30.6], ["c5", 41.5], ["c6", 56.3]], open(f"{V}/claude_lines.json", "w"))
print(out, subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", out]).decode().strip())
