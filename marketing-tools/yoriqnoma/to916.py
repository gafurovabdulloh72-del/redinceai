"""to916.py — 16:9 yo'riqnoma videosidan Instagram Reels / TikTok uchun 9:16 nusxa.

Foydalanish:
    python3 to916.py final-portfolio.mp4 "Portfolioga ish qo'shish" v916-portfolio.mp4

Natija 1080x1920: fon — shu videoning o'zi xiralashtirilgan va qoraytirilgan holda,
o'rtada asl 16:9 video (1080 kenglikda), tepada sarlavha (Space Grotesk, oq),
pastda kichik «kasbegalari.vercel.app» yozuvi. Ovoz o'zgarishsiz qoladi.
"""
import subprocess, sys, textwrap, tempfile, os

src, title, out = sys.argv[1:4]
FONT = "/home/user/redinceai/src/fonts/SpaceGrotesk-Bold.ttf"

lines = textwrap.wrap(title, 20)
tf = tempfile.NamedTemporaryFile("w", suffix=".txt", delete=False, encoding="utf-8")
tf.write("\n".join(lines)); tf.close()
ty = 560 - len(lines) * 70          # sarlavha video ustida, markazga yaqin turadi

vf = (
    "[0:v]split[a][b];"
    "[a]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,"
    "boxblur=40:2,eq=brightness=-0.25[bg];"
    "[b]scale=1080:-2[fg];"
    "[bg][fg]overlay=(W-w)/2:(H-h)/2,"
    f"drawtext=fontfile={FONT}:textfile={tf.name}:fontsize=76:fontcolor=white:"
    f"line_spacing=14:x=(w-text_w)/2:y={ty},"
    f"drawtext=fontfile={FONT}:text='kasbegalari.vercel.app':fontsize=38:"
    "fontcolor=white@0.75:x=(w-text_w)/2:y=1480[v]"
)
subprocess.run([
    "ffmpeg", "-nostdin", "-y", "-loglevel", "error", "-i", src,
    "-filter_complex", vf, "-map", "[v]", "-map", "0:a?",
    "-c:v", "libx264", "-preset", "medium", "-crf", "19", "-pix_fmt", "yuv420p",
    "-c:a", "aac", "-b:a", "128k", "-ar", "48000", "-movflags", "+faststart", out,
], check=True)
os.unlink(tf.name)
print("tayyor", out)
