"""使用 edge-tts 重新生成启动动画语音文件（需先 pip install edge-tts）。"""
import asyncio
import os
import edge_tts

ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ASSETS_DIR = os.path.join(ROOT_DIR, "assets")
VOICE = "en-US-AnaNeural"

LINES = [
    ("voice_1.mp3", "Beyond the stars, gravity lets go.", "+2%", "-10Hz"),
    ("voice_2.mp3", "Hi, I'm Gemini! Where to today?", "+4%", "-8Hz"),
]


async def main():
    os.makedirs(ASSETS_DIR, exist_ok=True)
    for fname, text, rate, pitch in LINES:
        out_path = os.path.join(ASSETS_DIR, fname)
        tmp_path = out_path + ".tmp.mp3"
        comm = edge_tts.Communicate(text=text, voice=VOICE, rate=rate, pitch=pitch)
        await comm.save(tmp_path)
        os.replace(tmp_path, out_path)
        print(f"已生成 {fname} ({os.path.getsize(out_path)} bytes)")


if __name__ == "__main__":
    asyncio.run(main())
