"""Render a narrated TwoMinds walkthrough from real development-mock captures."""
import asyncio
import json
import subprocess
from pathlib import Path

import edge_tts
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[2]
HERE = ROOT / "demo" / "video"
OUT = HERE / "render"
OUT.mkdir(parents=True, exist_ok=True)
MANIFEST = json.loads((HERE / "capture" / "manifest.json").read_text(encoding="utf-8"))
STORY = [
    ("The problem", "One hard-to-read number can change the whole bill.", "Important documents hide details in fine print, blurry numbers, and ambiguous dates. TwoMinds helps you see what deserves a second look."),
    ("Private first read", "The first pass runs on your device.", "Choose the synthetic medical bill. The first reading runs on your device, and the inference dashboard confirms that zero bytes were sent."),
    ("Visible inference", "See where every model call ran.", "The inference dashboard records each model call, its duration, where it ran, and how much data left your device."),
    ("Your decision", "Review the exact payload before sending.", "Before the second reading, you can inspect the page image and the estimated payload. Cover sensitive areas before you choose to send."),
    ("Two readings", "67 percent of compared fields agree.", "After you approve, the cloud model reads the same page. TwoMinds compares fields and shows what agrees and what needs another look."),
    ("Clear differences", "$1,245 or $1,215?", "For patient responsibility, the two readings disagree. Both values and their supporting quotes appear side by side."),
    ("Separate consent", "The questions step needs its own approval.", "Writing questions is a separate request. Review what would be sent, or choose to write them on your device."),
    ("Next steps", "Three concrete questions for the biller.", "This demo writes questions on the device, sending nothing more. They help verify the amount, the repeated lab charge, and the service date."),
    ("Plain summary", "A short explanation you can copy.", "TwoMinds also creates a plain-language summary. Copy the questions and summary when you contact the biller or insurer."),
    ("Audit trail", "Every reading remains visible in the dashboard.", "At the end, the dashboard shows two on-device calls and one cloud call. This walkthrough uses scripted mock data, not real model results."),
]
VOICE = "en-US-AndrewNeural"
FONT = "C:/Windows/Fonts/arial.ttf"
BOLD = "C:/Windows/Fonts/arialbd.ttf"

def wrap(draw, value, font, width):
    words = value.split()
    lines, line = [], ""
    for word in words:
        attempt = f"{line} {word}".strip()
        if draw.textbbox((0, 0), attempt, font=font)[2] > width and line:
            lines.append(line)
            line = word
        else:
            line = attempt
    if line: lines.append(line)
    return lines

def slide(index, shot, title, subtitle):
    canvas = Image.new("RGB", (1920, 1080), "#0d1423")
    draw = ImageDraw.Draw(canvas)
    draw.rounded_rectangle((25, 70, 1547, 991), radius=22, fill="#222d40")
    frame = Image.open(HERE / "capture" / f"{shot}.png").convert("RGB").resize((1500, 844), Image.Resampling.LANCZOS)
    canvas.paste(frame, (36, 108))
    if index == 7:
        draw.rounded_rectangle((268, 375, 1255, 655), radius=15, outline="#f0bd42", width=8)
    if index == 8:
        draw.rounded_rectangle((268, 703, 1255, 902), radius=15, outline="#f0bd42", width=8)
    draw.text((39, 26), "TwoMinds  /  DEMO", font=ImageFont.truetype(BOLD, 31), fill="#f9fafb")
    draw.text((1590, 112), f"{index + 1:02d} / 10", font=ImageFont.truetype(BOLD, 26), fill="#90a9d8")
    y = 210
    for line in wrap(draw, title, ImageFont.truetype(BOLD, 48), 290):
        draw.text((1590, y), line, font=ImageFont.truetype(BOLD, 48), fill="#ffffff")
        y += 63
    y += 30
    for line in wrap(draw, subtitle, ImageFont.truetype(FONT, 31), 290):
        draw.text((1590, y), line, font=ImageFont.truetype(FONT, 31), fill="#dae1ef")
        y += 43
    draw.rounded_rectangle((1590, 870, 1848, 920), radius=14, fill="#f8e9b2")
    draw.text((1606, 879), "MOCK MODE", font=ImageFont.truetype(BOLD, 27), fill="#4a3500")
    draw.text((39, 1010), "Synthetic sample · Model results in this video are scripted", font=ImageFont.truetype(FONT, 25), fill="#c4cbd9")
    canvas.save(OUT / f"slide-{index:02d}.png")

async def voices():
    for i, (_, _, line) in enumerate(STORY):
        dest = OUT / f"voice-en-{i:02d}.mp3"
        if not dest.exists():
            await edge_tts.Communicate(line, VOICE, rate="-4%").save(str(dest))
        print("voice", i + 1, flush=True)

def run(*args):
    subprocess.run(args, check=True, stdout=subprocess.DEVNULL)

def duration(path):
    return float(subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", str(path)], text=True).strip())

def main():
    for i, frame in enumerate(MANIFEST):
        title, subtitle, _ = STORY[i]
        slide(i, frame["name"], title, subtitle)
    asyncio.run(voices())
    clips = []
    for i in range(len(STORY)):
        image = OUT / f"slide-{i:02d}.png"
        voice = OUT / f"voice-en-{i:02d}.mp3"
        clip = OUT / f"clip-en-{i:02d}.mp4"
        length = duration(voice) + 0.8
        if not clip.exists():
            run("ffmpeg", "-y", "-loglevel", "error", "-loop", "1", "-framerate", "30", "-i", str(image), "-i", str(voice), "-filter_complex", "[0:v]zoompan=z='min(zoom+0.00008,1.025)':d=1:s=1920x1080:fps=30,format=yuv420p[v];[1:a]apad=pad_dur=1[a]", "-map", "[v]", "-map", "[a]", "-t", str(length), "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-c:a", "aac", "-b:a", "160k", str(clip))
        clips.append(clip)
        print("clip", i + 1, flush=True)
    end = OUT / "end.mp4"
    end_slide = Image.new("RGB", (1920, 1080), "#0d1423")
    d = ImageDraw.Draw(end_slide)
    d.text((520, 360), "TwoMinds", font=ImageFont.truetype(BOLD, 140), fill="white")
    d.text((430, 550), "Two readings. Know where to look twice.", font=ImageFont.truetype(FONT, 56), fill="#d9e4f5")
    d.text((620, 900), "DEMO · SYNTHETIC DATA", font=ImageFont.truetype(BOLD, 35), fill="#f2d77e")
    end_path = OUT / "end.png"
    end_slide.save(end_path)
    run("ffmpeg", "-y", "-loglevel", "error", "-loop", "1", "-framerate", "30", "-i", str(end_path), "-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo", "-t", "4", "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p", "-c:a", "aac", str(end))
    clips.append(end)
    inputs = [arg for clip in clips for arg in ("-i", str(clip))]
    streams = "".join(f"[{i}:v][{i}:a]" for i in range(len(clips)))
    run("ffmpeg", "-y", "-loglevel", "error", *inputs, "-filter_complex", f"{streams}concat=n={len(clips)}:v=1:a=1[v][a]", "-map", "[v]", "-map", "[a]", "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-c:a", "aac", "-b:a", "160k", str(ROOT / "demo" / "twominds-demo.mp4"))
    print(ROOT / "demo" / "twominds-demo.mp4")

if __name__ == "__main__": main()
