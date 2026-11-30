# python3 kbvo.py kb-X.json  — «Kutilgan / Bo'lgan» uchun bitta ovozli yozuv (vo.py tts), jumlalarga bo'linadi: e0,r0,e1,r1...
import json, pathlib, sys, wave, numpy as np
import vo as V
cp = pathlib.Path(sys.argv[1]); c = json.loads(cp.read_text())
keys, texts = [], []
for i, R in enumerate(c["rounds"]):
    keys += [f"e{i}", f"r{i}"]; texts += [R.get("sayExp", R["exp"]), R.get("sayReal", R["real"])]
texts = [t if t.endswith((".", "!", "?")) else t + "." for t in texts]
take = V.tts("\n\n".join(texts))
segs, lens = V.split_take(take, texts); print("  bo'laklar:", [float(x) for x in lens])
vo = {}
for k, seg in zip(keys, segs):
    f = V.VO / f"{c['topic']}-{k}.wav"
    w = wave.open(str(f), "wb"); w.setnchannels(1); w.setsampwidth(2); w.setframerate(V.SR)
    w.writeframes((np.clip(seg, -1, 1) * 32767).astype(np.int16).tobytes()); w.close()
    vo[k] = {"file": f.name, "dur": round(len(seg) / V.SR, 3)}
c["vo"] = vo; cp.write_text(json.dumps(c, ensure_ascii=False, indent=1)); print("OK", {k: v["dur"] for k, v in vo.items()})
