# python3 listvo.py X.json  — bitta hikoyachi ovozi (vo.py tts), cfg.lines[i].say|text -> l0,l1... (narx/kasb/fn rubrikalari)
import json, pathlib, sys, wave, numpy as np
import vo as V
cp = pathlib.Path(sys.argv[1]); c = json.loads(cp.read_text())
idx = [i for i, L in enumerate(c["lines"]) if L.get("say", L.get("text"))]
texts = [c["lines"][i].get("say", c["lines"][i].get("text")) for i in idx]
texts = [t if t.endswith((".", "!", "?")) else t + "." for t in texts]
take = V.tts("\n\n".join(texts))
segs, lens = V.split_take(take, texts); print("  bo'laklar:", [float(x) for x in lens])
vo = {}
for i, seg in zip(idx, segs):
    f = V.VO / f"{c['topic']}-l{i}.wav"
    w = wave.open(str(f), "wb"); w.setnchannels(1); w.setsampwidth(2); w.setframerate(V.SR)
    w.writeframes((np.clip(seg, -1, 1) * 32767).astype(np.int16).tobytes()); w.close()
    vo[f"l{i}"] = {"file": f.name, "dur": round(len(seg) / V.SR, 3)}
c["vo"] = vo; cp.write_text(json.dumps(c, ensure_ascii=False, indent=1)); print("OK", {k: v["dur"] for k, v in vo.items()})
