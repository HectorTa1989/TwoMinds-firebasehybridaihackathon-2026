"""Render the verified live Firebase cloud walkthrough in English."""
import asyncio
import subprocess
from pathlib import Path

import edge_tts
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[2]
HERE = ROOT / "demo" / "video"
CAPTURE = HERE / "capture-live"
OUT = HERE / "render-live"
OUT.mkdir(parents=True, exist_ok=True)
FONT = "C:/Windows/Fonts/arial.ttf"
BOLD = "C:/Windows/Fonts/arialbd.ttf"
VOICE = "en-US-AndrewNeural"
STORY = [
    ("01-home", "TwoMinds", "A real Firebase AI Logic walkthrough.", "This is TwoMinds, a privacy-aware reader for difficult documents. Every model result in this walkthrough comes from a live Firebase cloud request using a clearly labelled synthetic bill."),
    ("02-judge", "Preflight", "The device model is unavailable.", "Judge Mode checks the browser, Firebase wiring, App Check, and Remote Config before any reading starts. This Chrome session cannot run the on-device model, so the app does not pretend that it can."),
    ("03-cloud-only", "Clear status", "Cloud only means unverified.", "The app offers a cloud-only route and labels the result unverified by a second model. That distinction is explicit before any data leaves the device."),
    ("04-consent", "Explicit consent", "Review the exact payload first.", "Before sending, the user sees the rendered page, its estimated size, and the selected Firebase model. The image can be covered before the request is approved."),
    ("05-result", "Live response", "Firebase reads the synthetic bill.", "The real cloud response identifies the patient responsibility as one thousand one hundred and fifty dollars, due December first, and extracts the supporting amounts and dates."),
    ("06-details", "Useful review", "Surface what deserves attention.", "The live result highlights a possible duplicate laboratory charge and marks hard-to-read values, giving the user concrete details to check with the biller."),
    ("07-hud", "Audit trail", "One live cloud call. 773 KB sent.", "The inference HUD records where the call ran, its duration, and the estimated bytes sent. This capture shows zero device calls and one verified cloud call, so it makes no hybrid claim."),
]
CLICKS = {
    # Coordinates refer to the 1920 x 1080 rendered frame. They identify controls
    # that were clicked in the real capture flow.
    "01-home": (870, 694, "1  Click Medical bill"),
    "03-cloud-only": (1138, 616, "2  Send to cloud"),
    "04-consent": (1076, 893, "3  Approve 773 KB"),
    "07-hud": (210, 925, "4  Open audit trail"),
}

def wrap(draw, value, font, width):
    lines, line = [], ""
    for word in value.split():
        candidate = f"{line} {word}".strip()
        if line and draw.textbbox((0, 0), candidate, font=font)[2] > width:
            lines.append(line); line = word
        else: line = candidate
    if line: lines.append(line)
    return lines

def slide(index, frame, title, subtitle):
    canvas = Image.new("RGB", (1920, 1080), "#0d1423")
    draw = ImageDraw.Draw(canvas)
    draw.rounded_rectangle((25, 70, 1547, 991), radius=22, fill="#222d40")
    screen = Image.open(CAPTURE / f"{frame}.png").convert("RGB").resize((1500, 844), Image.Resampling.LANCZOS)
    canvas.paste(screen, (36, 108))
    if frame in CLICKS:
        cx, cy, label = CLICKS[frame]
        # A restrained pointer plus a pulse ring makes the real interaction easy
        # to follow without covering meaningful UI content.
        draw.ellipse((cx - 35, cy - 35, cx + 35, cy + 35), outline="#f2bd42", width=7)
        draw.ellipse((cx - 12, cy - 12, cx + 12, cy + 12), fill="#f2bd42")
        draw.polygon([(cx + 11, cy + 8), (cx + 40, cy + 62), (cx + 26, cy + 65), (cx + 11, cy + 85), (cx - 9, cy + 15)], fill="#0d1423", outline="#f2bd42")
        lx = min(cx + 55, 1320)
        ly = max(cy - 66, 125)
        label_font = ImageFont.truetype(BOLD, 24)
        width = draw.textbbox((0, 0), label, font=label_font)[2] + 32
        draw.rounded_rectangle((lx, ly, lx + width, ly + 46), radius=12, fill="#0d1423", outline="#f2bd42", width=3)
        draw.text((lx + 16, ly + 10), label, font=label_font, fill="#fff3c4")
    draw.text((39, 26), "TwoMinds / LIVE FIREBASE DEMO", font=ImageFont.truetype(BOLD, 31), fill="#f9fafb")
    draw.text((1590, 112), f"{index + 1:02d} / {len(STORY):02d}", font=ImageFont.truetype(BOLD, 26), fill="#90a9d8")
    y = 210
    for line in wrap(draw, title, ImageFont.truetype(BOLD, 48), 290):
        draw.text((1590, y), line, font=ImageFont.truetype(BOLD, 48), fill="white"); y += 63
    y += 30
    for line in wrap(draw, subtitle, ImageFont.truetype(FONT, 31), 290):
        draw.text((1590, y), line, font=ImageFont.truetype(FONT, 31), fill="#dae1ef"); y += 43
    draw.rounded_rectangle((1590, 870, 1860, 920), radius=14, fill="#b7e4d7")
    draw.text((1606, 879), "LIVE CLOUD RUN", font=ImageFont.truetype(BOLD, 25), fill="#063d35")
    draw.text((39, 1010), "Synthetic document · Real Firebase AI Logic response", font=ImageFont.truetype(FONT, 25), fill="#c4cbd9")
    canvas.save(OUT / f"slide-{index:02d}.png")

async def voice_files():
    for i, (_, _, _, narration) in enumerate(STORY):
        path = OUT / f"voice-{i:02d}.mp3"
        if not path.exists(): await edge_tts.Communicate(narration, VOICE, rate="-4%").save(str(path))

def run(*args): subprocess.run(args, check=True, stdout=subprocess.DEVNULL)
def duration(path):
    return float(subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", str(path)], text=True).strip())

def main():
    for i, (frame, title, subtitle, _) in enumerate(STORY): slide(i, frame, title, subtitle)
    asyncio.run(voice_files())
    clips = []
    for i in range(len(STORY)):
        image, voice, clip = OUT / f"slide-{i:02d}.png", OUT / f"voice-{i:02d}.mp3", OUT / f"clip-{i:02d}.mp4"
        run("ffmpeg", "-y", "-loglevel", "error", "-loop", "1", "-framerate", "30", "-i", str(image), "-i", str(voice), "-filter_complex", "[0:v]zoompan=z='min(zoom+0.00010,1.025)':d=1:s=1920x1080:fps=30,format=yuv420p[v];[1:a]apad=pad_dur=1[a]", "-map", "[v]", "-map", "[a]", "-t", str(duration(voice) + .8), "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-c:a", "aac", "-b:a", "160k", str(clip))
        clips.append(clip)
    inputs = [value for clip in clips for value in ("-i", str(clip))]
    streams = "".join(f"[{i}:v][{i}:a]" for i in range(len(clips)))
    run("ffmpeg", "-y", "-loglevel", "error", *inputs, "-filter_complex", f"{streams}concat=n={len(clips)}:v=1:a=1[v][a]", "-map", "[v]", "-map", "[a]", "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-c:a", "aac", "-b:a", "160k", str(ROOT / "demo" / "twominds-live-firebase-demo.mp4"))

if __name__ == "__main__": main()
