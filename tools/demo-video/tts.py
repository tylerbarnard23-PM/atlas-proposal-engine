import json, sys, soundfile as sf, numpy as np
from kokoro_onnx import Kokoro
V = sys.argv[1]; voice = sys.argv[2] if len(sys.argv) > 2 else "af_heart"
k = Kokoro(f"{V}/models/kokoro-v1.0.onnx", f"{V}/models/voices-v1.0.bin")
segs = json.load(open(f"{V}/narration.json"))
out = {}
import os; os.makedirs(f"{V}/audio", exist_ok=True)
for s in segs:
    a, sr = k.create(s["text"], voice=voice, speed=1.0, lang="en-gb" if voice[0] == "b" else "en-us")
    a = np.concatenate([np.zeros(int(0.05*sr)), a])
    sf.write(f"{V}/audio/{s['id']}.wav", a, sr)
    out[s["id"]] = round(len(a)/sr, 3)
json.dump(out, open(f"{V}/audio/durations.json", "w"), indent=1)
print(out, "total", round(sum(out.values()), 1))
